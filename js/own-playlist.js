/**
 * Own playlist, without Home Assistant: entered on the TV in Settings ("Own playlist" section) and read
 * by the TV itself — channels from the M3U, TV guide from XMLTV, movies and series through the built-in
 * sources js/vod-sources/m3u.js and xtream.js. Works with no add-on at all; with an add-on its playlists
 * simply come next to this one.
 *
 *   type m3u    — url = M3U link; guide = "EPG link" or the url-tvg of the M3U itself
 *   type xtream — url = server, user name, password; channels via get.php (m3u_plus, HLS),
 *                 guide via xmltv.php, movies/series via player_api.php
 *
 * The guide is loaded after the channels (it can be big) and only for the channels of the playlist;
 * a .gz guide needs DecompressionStream (Chromium 80+: not on webOS 6) — otherwise it is skipped.
 */
const OwnPlaylist = (() => {
    const CACHE_KEY = 'assistv.own.channels.v1';
    const CACHE_MAX = 3 * 1024 * 1024;
    const enc = s => encodeURIComponent(String(s || ''));

    /** own: {type, name, url, user, pass, epg} from SettingsUI → entries for CONFIG.playlists. */
    function playlists(own) {
        if (!own || (own.type !== 'm3u' && own.type !== 'xtream')) return [];
        const url = String(own.url || '').trim();
        if (!url) return [];
        const name = String(own.name || '').trim() || (own.type === 'xtream' ? 'Xtream' : 'M3U');
        if (own.type === 'xtream') {
            const user = String(own.user || '').trim();
            const pass = String(own.pass || '');
            if (!user || !pass) return [];
            const server = url.replace(/\/+$/, '').replace(/\/(player_api|get|xmltv)\.php.*$/i, '');
            const q = 'username=' + enc(user) + '&password=' + enc(pass);
            return [
                { id: 'own', own: true, kind: 'tv', name, m3u: server + '/get.php?' + q + '&type=m3u_plus&output=m3u8',
                    epg: String(own.epg || '').trim() || server + '/xmltv.php?' + q },
                { id: 'own-vod', own: true, kind: 'vod', name: name + ' · VOD',
                    url: VodSources.makeUrl('xtream', server, { username: enc(user), password: enc(pass) }) }
            ];
        }
        return [
            { id: 'own', own: true, kind: 'tv', name, m3u: url, epg: String(own.epg || '').trim() },
            { id: 'own-vod', own: true, kind: 'vod', name: name + ' · VOD', url: VodSources.makeUrl('m3u', url, {}) }
        ];
    }

    function readCache() {
        try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (e) { return null; }
    }

    function writeCache(pl, channels) {
        try {
            const s = JSON.stringify({ name: pl.name, m3u: pl.m3u, channels, savedAt: Date.now() });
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
     * Channels of the own playlist. → {channels, epg: null, fromCache, error?, epgPromise}
     * epgPromise resolves to the parsed guide (or null) once it is loaded.
     */
    async function load(pl) {
        let text;
        try {
            const res = await fetch(pl.m3u);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            text = await res.text();
        } catch (err) {
            const cached = readCache();
            const message = (err && err.message) || String(err);
            if (cached && cached.m3u === pl.m3u && Array.isArray(cached.channels)) {
                return { channels: cached.channels, epg: null, fromCache: true, error: message, epgPromise: Promise.resolve(null) };
            }
            throw new Error(message);
        }
        const channels = parseM3U(text);
        writeCache(pl, channels);
        const head = text.slice(0, 4000);
        const tvg = (head.match(/(?:url-tvg|x-tvg-url)="([^"]+)"/i) || [])[1] || '';
        const epgUrl = (pl.epg || tvg).split(',')[0].trim();
        text = null;
        const epgPromise = epgUrl && channels.length
            ? loadEpg(epgUrl, channels).catch(e => { console.warn('[OwnPlaylist] EPG', e && e.message); return null; })
            : Promise.resolve(null);
        return { channels, epg: null, fromCache: false, epgPromise };
    }

    return { playlists, load };
})();

if (typeof module !== 'undefined') module.exports = { OwnPlaylist };
