/**
 * Own playlist, without Home Assistant: entered on the TV in Settings ("Own playlist" section, or from a
 * phone via QR on LG) and read by the TV itself — channels, TV guide (XMLTV), movies and series through
 * the built-in sources js/vod-sources/m3u.js and xtream.js. Works with no add-on at all; with an add-on
 * its playlists simply come next to this one.
 *
 *   type m3u    — url = M3U link; guide = "EPG link" or the url-tvg of the M3U itself.
 *                 An Xtream link (…/get.php?username=…&password=…) is recognised and handled as xtream:
 *                 such m3u_plus lists hold every movie and episode too (hundreds of MB), far too much for a TV.
 *   type xtream — url = server, user name, password; channels via player_api.php (get_live_streams: live only),
 *                 guide via xmltv.php, movies/series via player_api.php
 *   groups      — optional filter: comma separated words; only groups (categories) containing one of them
 *
 * Everything is read as a stream, never as one big string: a provider list can hold tens of thousands of
 * channels. The guide is loaded after the channels and only for these channels; a .gz guide needs
 * DecompressionStream (Chromium 80+: not on webOS 6) — otherwise it is skipped.
 */
const OwnPlaylist = (() => {
    const CACHE_KEY = 'ultimateiptv.own.channels.v2';
    const CACHE_MAX = 3 * 1024 * 1024;
    const MANY = 3000;
    const enc = s => encodeURIComponent(String(s || ''));

    /** {server, user, pass} when the link is an Xtream get.php / player_api.php link, else null. */
    function xtreamFromUrl(url) {
        const m = /^(https?:\/\/[^?#]+?)\/(?:get|player_api)\.php\?([^#]*)$/i.exec(String(url || '').trim());
        if (!m) return null;
        const q = {};
        m[2].split('&').forEach(p => {
            const i = p.indexOf('=');
            if (i > 0) { try { q[decodeURIComponent(p.slice(0, i))] = decodeURIComponent(p.slice(i + 1)); } catch (e) { /* bad escape */ } }
        });
        if (!q.username || !q.password) return null;
        return { server: m[1], user: q.username, pass: q.password };
    }

    function groupWords(s) {
        return String(s || '').split(',').map(w => w.trim().toLowerCase()).filter(Boolean);
    }

    /** own: {type, name, url, user, pass, epg, groups} from SettingsUI → entries for CONFIG.playlists. */
    function playlists(own) {
        if (!own || (own.type !== 'm3u' && own.type !== 'xtream')) return [];
        const url = String(own.url || '').trim();
        if (!url) return [];
        const name = String(own.name || '').trim() || (own.type === 'xtream' ? 'Xtream' : 'M3U');
        const groups = String(own.groups || '').trim();
        let epg = String(own.epg || '').trim();
        let xt = null;
        if (own.type === 'xtream') {
            const user = String(own.user || '').trim();
            const pass = String(own.pass || '');
            if (!user || !pass) return [];
            xt = { server: url.replace(/\/+$/, '').replace(/\/(player_api|get|xmltv)\.php.*$/i, ''), user, pass };
        } else {
            xt = xtreamFromUrl(url);
        }
        if (xt) {
            const q = 'username=' + enc(xt.user) + '&password=' + enc(xt.pass);
            // a guide field holding the playlist link itself (or another get.php) is no guide
            if (!epg || epg === url || /\/get\.php\?/i.test(epg)) epg = xt.server + '/xmltv.php?' + q;
            return [
                { id: 'own', own: true, kind: 'tv', name, xtream: xt, groups, epg, key: xt.server + '|' + xt.user + '|' + groups },
                { id: 'own-vod', own: true, kind: 'vod', name: name + ' · VOD',
                    url: VodSources.makeUrl('xtream', xt.server, Object.assign({ username: enc(xt.user), password: enc(xt.pass) },
                        groups ? { groups: enc(groups) } : {})) }
            ];
        }
        if (epg === url) epg = '';
        return [
            { id: 'own', own: true, kind: 'tv', name, m3u: url, groups, epg, key: url + '|' + groups },
            { id: 'own-vod', own: true, kind: 'vod', name: name + ' · VOD', url: VodSources.makeUrl('m3u', url, groups ? { groups: enc(groups) } : {}) }
        ];
    }

    function readCache() {
        try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (e) { return null; }
    }

    function writeCache(pl, channels) {
        try {
            const s = JSON.stringify({ key: pl.key, channels, savedAt: Date.now() });
            if (s.length < CACHE_MAX) localStorage.setItem(CACHE_KEY, s); else localStorage.removeItem(CACHE_KEY);
        } catch (e) { /* storage full: no cache, no problem */ }
    }

    /** Text of a response, chunk by chunk (gz unpacked where the TV can). onChunk(string). */
    async function readText(res, url, onChunk) {
        let body = res.body;
        const gz = /\.gz(\?|#|$)/i.test(url) && !/gzip/i.test(res.headers.get('content-encoding') || '');
        if (gz) {
            if (typeof DecompressionStream === 'undefined' || !body) throw new Error('gz_not_supported');
            body = body.pipeThrough(new DecompressionStream('gzip'));
        }
        if (!body || typeof body.getReader !== 'function') { onChunk(await res.text()); return; }
        const reader = body.getReader();
        const dec = new TextDecoder('utf-8');
        for (;;) {
            const r = await reader.read();
            if (r.done) break;
            onChunk(dec.decode(r.value, { stream: true }));
        }
        onChunk(dec.decode());
    }

    /** Elements of a big JSON array, one object at a time, without holding the whole text. */
    function arrayScanner(onObject) {
        let depth = 0;
        let topArray = false;
        let inStr = false;
        let esc = false;
        let collecting = false;
        let buf = '';
        return chunk => {
            let start = collecting ? 0 : -1;
            for (let i = 0; i < chunk.length; i++) {
                const c = chunk.charCodeAt(i);
                if (inStr) {
                    if (esc) esc = false;
                    else if (c === 92) esc = true;
                    else if (c === 34) inStr = false;
                    continue;
                }
                if (c === 34) { inStr = true; continue; }
                if (c === 123 || c === 91) {
                    depth++;
                    if (depth === 1) topArray = c === 91;   // only elements of a top-level array
                    if (depth === 2 && c === 123 && topArray) { collecting = true; start = i; }
                } else if (c === 125 || c === 93) {
                    depth--;
                    if (depth === 1 && collecting && c === 125) {
                        const text = buf + chunk.slice(start, i + 1);
                        buf = '';
                        collecting = false;
                        start = -1;
                        let o = null;
                        try { o = JSON.parse(text); } catch (e) { /* broken element: skip */ }
                        if (o) onObject(o);
                    }
                }
            }
            if (collecting) buf += chunk.slice(start);
        };
    }

    /** Whole words only: "nl" matches "NL | DELTA", not "FINLAND". */
    function groupFilter(groups) {
        const words = groupWords(groups);
        if (!words.length) return () => true;
        const word = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        let res;
        try {
            res = words.map(w => new RegExp('(^|[^\\p{L}\\p{N}])' + word(w) + '($|[^\\p{L}\\p{N}])', 'iu'));
        } catch (e) {   // old engines (Chromium < 64, Tizen 3–4): no \p{…}
            res = words.map(w => new RegExp('(^|[^a-z0-9\\u00c0-\\u024f\\u0400-\\u04ff])' + word(w) + '($|[^a-z0-9\\u00c0-\\u024f\\u0400-\\u04ff])', 'i'));
        }
        return g => { const s = String(g || ''); return res.some(r => r.test(s)); };
    }

    /** Live channels of an Xtream account (player_api.php: categories + get_live_streams). */
    async function loadXtream(pl, onProgress) {
        const xt = pl.xtream;
        const api = action => xt.server + '/player_api.php?username=' + enc(xt.user) + '&password=' + enc(xt.pass) + '&action=' + action;
        const keep = groupFilter(pl.groups);
        const cats = {};
        const res = await fetch(api('get_live_categories'));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const catList = await res.json();
        if (catList && catList.user_info && catList.user_info.auth === 0) throw new Error('Xtream: login refused');
        (Array.isArray(catList) ? catList : []).forEach(c => { cats[String(c.category_id)] = String(c.category_name || ''); });
        const channels = [];
        const live = await fetch(api('get_live_streams'));
        if (!live.ok) throw new Error('HTTP ' + live.status);
        const scan = arrayScanner(s => {
            const group = cats[String(s.category_id)] || '';
            if (!keep(group)) return;
            channels.push({
                id: s.epg_channel_id || null,
                name: String(s.name || '').trim(),
                logo: s.stream_icon || null,
                group: group || null,
                // HLS: plays everywhere on webOS and Tizen; the m3u_plus "output=ts" variant does not always
                url: xt.server + '/live/' + enc(xt.user) + '/' + enc(xt.pass) + '/' + s.stream_id + '.m3u8',
                catchup: null,
                num: Number(s.num) || 0
            });
            if (onProgress && channels.length % 500 === 0) onProgress(channels.length);
        });
        await readText(live, '', scan);
        channels.sort((a, b) => a.num - b.num);
        channels.forEach(c => { delete c.num; });
        return channels;
    }

    /** Channels of an M3U link, line by line (movies/series skipped, see js/m3u-parser.js isVodUrl). */
    async function loadM3u(pl, onProgress) {
        const res = await fetch(pl.m3u);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const keep = groupFilter(pl.groups);
        const channels = [];
        let tvg = '';
        let head = true;
        let pending = [];
        let rest = '';
        const flush = lines => {
            // parseM3U works on whole entries: hand it #EXTINF…url blocks, a few hundred at a time
            const text = '#EXTM3U\n' + lines.join('\n');
            parseM3U(text).forEach(ch => { if (keep(ch.group)) channels.push(ch); });
            if (onProgress) onProgress(channels.length);
        };
        await readText(res, pl.m3u, chunk => {
            const lines = (rest + chunk).split(/\r?\n/);
            rest = lines.pop();
            for (const line of lines) {
                if (head && /^#EXTM3U/i.test(line)) {
                    tvg = (line.match(/(?:url-tvg|x-tvg-url)="([^"]+)"/i) || [])[1] || '';
                    head = false;
                    continue;
                }
                head = false;
                pending.push(line);
                // cut only after a stream line, so an entry is never split
                if (pending.length >= 600 && line && line.charAt(0) !== '#') { flush(pending); pending = []; }
            }
        });
        if (rest) pending.push(rest);
        if (pending.length) flush(pending);
        return { channels, tvg };
    }

    async function loadEpg(url, channels) {
        const ids = Object.create(null);
        const names = Object.create(null);
        channels.forEach(ch => {
            if (ch.id) ids[ch.id] = true;
            names[normalizeChannelName(ch.name)] = true;
        });
        const parser = createXmltvParser({
            keepChannel: (displayNames, id) => !!ids[id] || (displayNames || []).some(n => names[normalizeChannelName(n)])
        });
        const res = await fetch(url);
        if (!res.ok) throw new Error('EPG HTTP ' + res.status);
        await readText(res, url, chunk => parser.push(chunk));
        return parser.end();
    }

    /**
     * Channels of the own playlist. → {channels, epg: null, fromCache, error?, many, epgPromise}
     * epgPromise resolves to the parsed guide (or null) once it is loaded. onProgress(n) while reading.
     */
    async function load(pl, onProgress) {
        let channels;
        let tvg = '';
        try {
            if (pl.xtream) channels = await loadXtream(pl, onProgress);
            else ({ channels, tvg } = await loadM3u(pl, onProgress));
        } catch (err) {
            const cached = readCache();
            const message = (err && err.message) || String(err);
            if (cached && cached.key === pl.key && Array.isArray(cached.channels)) {
                return { channels: cached.channels, epg: null, fromCache: true, error: message, many: false, epgPromise: Promise.resolve(null) };
            }
            throw new Error(message);
        }
        writeCache(pl, channels);
        const epgUrl = (pl.epg || tvg).split(',')[0].trim();
        const epgPromise = epgUrl && channels.length
            ? loadEpg(epgUrl, channels).catch(e => { console.warn('[OwnPlaylist] EPG', e && e.message); return null; })
            : Promise.resolve(null);
        return { channels, epg: null, fromCache: false, many: channels.length > MANY && !groupWords(pl.groups).length, epgPromise };
    }

    return { playlists, load, xtreamFromUrl, arrayScanner, groupFilter };
})();

if (typeof module !== 'undefined') module.exports = { OwnPlaylist };
