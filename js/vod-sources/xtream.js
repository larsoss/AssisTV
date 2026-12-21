/**
 * Built-in Ultimate IPTV source plugin: movies and series of an Xtream Codes provider (player_api.php).
 * The add-on creates it by itself for a playlist of type "xtream" in the add-on options (server, user name,
 * password); it can also be set up by hand on the "Plugins" page.
 *
 * API used (all GET, answers in JSON):
 *   player_api.php?username=&password=&action=get_vod_categories | get_series_categories
 *   …&action=get_vod_streams                 — all movies (cached, see LIST_TTL)
 *   …&action=get_series                      — all series
 *   …&action=get_vod_info&vod_id=<id>        — description, duration, file extension
 *   …&action=get_series_info&series_id=<id>  — seasons and episodes
 * Playing: <server>/movie/<user>/<pass>/<id>.<ext>, <server>/series/<user>/<pass>/<id>.<ext>.
 *
 * User name and password arrive URL-encoded (the add-on encodes them: ";" and "]" would break the source
 * address), so they are decoded here.
 * No ?. and no ?? here: the same file may also run on older TVs (Chromium 79).
 */
VodSources.register('xtream', {
    meta: {
        name: 'Xtream Codes (movies and series)', version: '1.2.0', author: 'Ultimate IPTV', api: 1,
        settings: [
            { key: 'url', label: 'Server, e.g. http://provider.example:8080', required: true },
            { key: 'username', label: 'User name', required: true },
            { key: 'password', label: 'Password', type: 'password', required: true },
            { key: 'groups', label: 'Only categories with (e.g. NL, F1) — optional' }
        ]
    },
    create(url, params) {
        const dec = s => { try { return decodeURIComponent(String(s || '')); } catch (e) { return String(s || ''); } };
        const base = String(url || '').trim().replace(/\/+$/, '').replace(/\/(player_api|get)\.php.*$/i, '');
        const user = dec(params.username);
        const pass = dec(params.password);
        // Only groups/categories containing one of these whole words ("NL, F1"): "NL" matches "NL | NETFLIX",
        // not "FINLAND". Empty — everything.
        function groupFilter(groups) {
            const words = String(groups || '').split(',').map(w => w.trim()).filter(Boolean);
            if (!words.length) return null;
            const word = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            let res;
            try {
                res = words.map(w => new RegExp('(^|[^\\p{L}\\p{N}])' + word(w) + '($|[^\\p{L}\\p{N}])', 'iu'));
            } catch (e) {
                res = words.map(w => new RegExp('(^|[^a-z0-9\\u00c0-\\u024f\\u0400-\\u04ff])' + word(w) + '($|[^a-z0-9\\u00c0-\\u024f\\u0400-\\u04ff])', 'i'));
            }
            return g => res.some(r => r.test(String(g || '')));
        }
        const keepGroup = groupFilter(dec(params.groups));
        const ROWS = 40;
        const LIST_TTL = 6 * 3600 * 1000;
        const WAIT_MS = 25000;

        const cache = {};   // key -> {at, data, loading}

        // Big lists (get_vod_streams / get_series: 100 000+ entries, tens of MB) are read as a stream and kept
        // as compact entries — never as one JSON text: a TV (and the add-on sandbox, 128 MB) would choke on it.
        function arrayScanner(onObject) {
            let depth = 0, inStr = false, esc = false, collecting = false, buf = '', topArray = false;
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
                            buf = ''; collecting = false; start = -1;
                            let o = null;
                            try { o = JSON.parse(text); } catch (e) { /* broken element: skip */ }
                            if (o) onObject(o);
                        }
                    }
                }
                if (collecting) buf += chunk.slice(start);
            };
        }

        async function apiList(action, map) {
            const q = 'username=' + encodeURIComponent(user) + '&password=' + encodeURIComponent(pass) + '&action=' + action;
            const res = await fetch(base + '/player_api.php?' + q);
            if (!res.ok) throw new Error('Xtream: HTTP ' + res.status);
            const out = [];
            let head = '';
            const scanArray = arrayScanner(o => { const x = map(o); if (x) out.push(x); });
            const scan = chunk => { if (head.length < 4096) head += chunk.slice(0, 4096 - head.length); scanArray(chunk); };
            if (res.body && typeof res.body.getReader === 'function' && typeof TextDecoder !== 'undefined') {
                const reader = res.body.getReader();
                const dec = new TextDecoder('utf-8');
                for (;;) {
                    const r = await reader.read();
                    if (r.done) break;
                    scan(dec.decode(r.value, { stream: true }));
                }
                scan(dec.decode());
            } else {
                scan(await res.text());
            }
            // not an array: refused login ({"user_info":{"auth":0}}) or an error object
            if (!out.length && /^\s*\{/.test(head)) {
                let o = null;
                try { o = JSON.parse(head); } catch (e) { /* longer object: not an error answer */ }
                if (o && o.user_info && o.user_info.auth === 0) throw new Error('Xtream: login refused (user name or password)');
            }
            return out;
        }

        async function api(action, extra) {
            const q = 'username=' + encodeURIComponent(user) + '&password=' + encodeURIComponent(pass) +
                (action ? '&action=' + action : '') + (extra || '');
            const res = await fetch(base + '/player_api.php?' + q);
            if (!res.ok) throw new Error('Xtream: HTTP ' + res.status);
            const data = await res.json();
            if (data && data.user_info && data.user_info.auth === 0) throw new Error('Xtream: login refused (user name or password)');
            return data;
        }

        function cached(key, ttl, load) {
            const c = cache[key] || (cache[key] = { at: 0, data: null, loading: null });
            if (c.data && Date.now() - c.at < ttl) return Promise.resolve(c.data);
            if (!c.loading) {
                c.loading = load().then(d => { c.data = d; c.at = Date.now(); c.loading = null; return d; },
                    e => { c.loading = null; throw e; });
            }
            if (c.data) return Promise.resolve(c.data);   // old list while the new one loads
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('Xtream: the list is still loading — try again in a moment')), WAIT_MS);
                c.loading.then(d => { clearTimeout(timer); resolve(d); }, e => { clearTimeout(timer); reject(e); });
            });
        }

        const arr = v => (Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.keys(v).map(k => v[k]) : []));

        // "NL - Dune (2021)" → {title: "Dune", year: 2021}
        function cleanTitle(raw, yearField) {
            let t = String(raw || '').trim();
            t = t.replace(/^\|[A-Z0-9]{2,4}\|\s*/, '').replace(/^\[[A-Z0-9]{2,4}\]\s*/, '').replace(/^[A-Z]{2,4}\s*[|:-]\s+/, '');
            let year = Number(String(yearField || '').slice(0, 4)) || null;
            const y = /[([]\s*((?:19|20)\d\d)\s*[)\]]/.exec(t) || /\s[-–]\s*((?:19|20)\d\d)\s*$/.exec(t);
            if (y) { year = year || Number(y[1]); t = t.replace(y[0], ' '); }
            t = t.replace(/\s+/g, ' ').replace(/[\s\-–|:]+$/, '').trim();
            return { title: t || String(raw || '').trim(), year };
        }

        const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9а-яё]+/g, ' ').trim();
        const rating = v => { const n = Number(v); return n > 0 ? Math.round(n * 10) / 10 : null; };

        /** Category ids allowed by the groups filter (null — all). */
        async function allowed(kind) {
            if (!keepGroup) return null;
            return new Set((await categories(kind)).map(c => c.id));
        }

        function movies() {
            return cached('vod', LIST_TTL, async () => { const ok = await allowed('movie'); return apiList('get_vod_streams', m => {
                if (ok && !ok.has(String(m.category_id || ''))) return null;
                const t = cleanTitle(m.name, m.year || m.releaseDate || m.release_date);
                return { id: 'm' + m.stream_id, sid: String(m.stream_id), t: t.title, y: t.year, p: m.stream_icon || null,
                    c: String(m.category_id || ''), ext: m.container_extension || 'mp4', r: rating(m.rating), add: Number(m.added) || 0,
                    tm: String(m.tmdb || m.tmdb_id || '').replace(/\D/g, '') || undefined };
            }); });
        }
        function series() {
            return cached('series', LIST_TTL, async () => { const ok = await allowed('series'); return apiList('get_series', s => {
                if (ok && !ok.has(String(s.category_id || ''))) return null;
                const t = cleanTitle(s.name, s.year || s.releaseDate || s.release_date);
                // plot only in details (get_series_info): kept here for 100 000 series it costs tens of MB
                return { id: 's' + s.series_id, sid: String(s.series_id), t: t.title, y: t.year, p: s.cover || null,
                    c: String(s.category_id || ''), r: rating(s.rating), add: Number(s.last_modified) || 0,
                    tm: String(s.tmdb || s.tmdb_id || '').replace(/\D/g, '') || undefined };
            }); });
        }
        function categories(kind) {
            return cached('cat-' + kind, LIST_TTL, async () =>
                arr(await api(kind === 'movie' ? 'get_vod_categories' : 'get_series_categories'))
                    .map(c => ({ id: String(c.category_id), name: String(c.category_name || '') }))
                    .filter(c => !keepGroup || keepGroup(c.name)));
        }

        // tmdb (when the panel lists it): Trakt marks and «continue watching» match on it before title + year
        const movieItem = m => ({ type: 'stream', fid: m.id, title: m.t, year: m.y || null, poster: m.p, added: m.add || null,
            tmdb: m.tm || undefined, request: { id: m.id } });
        const seriesItem = s => ({ type: 'multistream', fid: s.id, title: s.t, year: s.y || null, poster: s.p,
            added: s.add || null, description: s.d || '', tmdb: s.tm || undefined, request: { id: s.id } });
        const pad = n => (n < 10 ? '0' : '') + n;
        const link = (kind, id, ext) => base + '/' + kind + '/' + encodeURIComponent(user) + '/' + encodeURIComponent(pass) + '/' + id + '.' + (ext || 'mp4');

        async function list(req) {
            const words = req.text != null ? norm(req.text).split(' ').filter(Boolean) : null;
            const fits = x => {
                if (req.cat != null && x.c !== req.cat) return false;
                if (req.year && x.y !== req.year) return false;
                // since — only titles added after this moment (seconds), for "what is new this week"
                if (req.since && !(x.add >= req.since)) return false;
                if (words) { const n = norm(x.t); return words.every(w => n.indexOf(w) >= 0); }
                return true;
            };
            let out = [];
            if (req.kind !== 'series') {
                let m = (await movies()).filter(fits);
                if (req.sort === 'new') m = m.slice().sort((a, b) => b.add - a.add);
                out = out.concat(m.map(movieItem));
            }
            if (req.kind !== 'movie') {
                let s = (await series()).filter(fits);
                if (req.sort === 'new') s = s.slice().sort((a, b) => b.add - a.add);
                out = out.concat(s.map(seriesItem));
            }
            return out;
        }

        return {
            async root() {
                const [mc, sc] = await Promise.all([categories('movie').catch(() => []), categories('series').catch(() => [])]);
                const cats = [
                    { title: 'New movies', request: { kind: 'movie', sort: 'new', page: 1 } },
                    { title: 'New series', request: { kind: 'series', sort: 'new', page: 1 } }
                ].concat(mc.slice(0, 30).map(c => ({ title: c.name, request: { kind: 'movie', cat: c.id, page: 1 } })))
                    .concat(sc.slice(0, 30).map(c => ({ title: c.name, request: { kind: 'series', cat: c.id, page: 1 } })));
                const filters = [{ title: 'Type', items: [
                    { title: 'Movies', request: { kind: 'movie' } }, { title: 'Series', request: { kind: 'series' } }
                ] }];
                if (mc.length) filters.push({ title: 'Movie categories', items: mc.map(c => ({ title: c.name, request: { kind: 'movie', cat: c.id } })) });
                if (sc.length) filters.push({ title: 'Series categories', items: sc.map(c => ({ title: c.name, request: { kind: 'series', cat: c.id } })) });
                return { categories: cats, search: { request: { text: '{USERINPUT}' } }, filters };
            },

            async page(request) {
                const page = request.page || 1;
                if (request.text != null && !norm(request.text)) return { items: [], count: 0, nextRequest: null };
                const all = await list(request);
                return {
                    items: all.slice((page - 1) * ROWS, page * ROWS), count: all.length,
                    nextRequest: page * ROWS < all.length ? Object.assign({}, request, { page: page + 1 }) : null
                };
            },

            async details(item) {
                const id = String((item && item.request && item.request.id) || (item && item.fid) || '');
                const kind = id.charAt(0);
                const raw = id.slice(1);
                if (kind === 'm') {
                    const m = (await movies()).find(x => x.id === id) || { id, sid: raw, t: (item && item.title) || '', ext: 'mp4' };
                    let info = {};
                    let data = {};
                    try { const r = await api('get_vod_info', '&vod_id=' + encodeURIComponent(raw)); info = (r && r.info) || {}; data = (r && r.movie_data) || {}; } catch (e) { /* without details */ }
                    const full = Object.assign(movieItem(m), {
                        description: info.plot || info.description || '',
                        duration: Math.round((Number(info.duration_secs) || 0) / 60),
                        posterHi: info.movie_image || info.cover_big || m.p || null,
                        genres: info.genre ? String(info.genre).split(/\s*[,/]\s*/).filter(Boolean) : null
                    });
                    if (m.r) { full.rating = m.r; full.ratingSrc = 'IPTV'; }
                    // voor ondertitels zoeken (js/subtitles.js): TMDB/IMDb-id als het paneel ze geeft
                    const tmdb = String(info.tmdb_id || info.tmdb || '').replace(/\D/g, '');
                    if (tmdb) full.tmdb = tmdb;
                    const imdb = String(info.imdb_id || '').match(/tt\d+/);
                    if (imdb) full.imdb = imdb[0];
                    if (info.o_name && String(info.o_name).trim() !== full.title) full.origTitle = String(info.o_name).trim();
                    // what the panel knows about the file: audio track(s) and subtitles (ffprobe data, not every panel has it)
                    const tracks = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []);
                    const lang = t => String((t.tags && (t.tags.language || t.tags.LANGUAGE)) || t.language || '').trim().toLowerCase();
                    const audio = tracks(info.audio).map(t => ({ lang: lang(t), codec: String(t.codec_name || '').toUpperCase(),
                        channels: Number(t.channels) || null })).filter(t => t.lang || t.codec);
                    if (audio.length) full.audio = audio;
                    const subs = tracks(info.subtitles || info.subtitle).map(lang).filter(Boolean);
                    if (subs.length) full.subtitles = subs;
                    return { item: full, episodes: [], streams: [{ id: null, name: '', url: link('movie', raw, data.container_extension || m.ext), variants: null }] };
                }
                if (kind === 's') {
                    const s = (await series()).find(x => x.id === id) || { id, sid: raw, t: (item && item.title) || '' };
                    const r = await api('get_series_info', '&series_id=' + encodeURIComponent(raw));
                    const info = (r && r.info) || {};
                    const eps = [];
                    const bySeason = (r && r.episodes) || {};
                    Object.keys(bySeason).sort((a, b) => Number(a) - Number(b)).forEach(season => {
                        arr(bySeason[season]).sort((a, b) => Number(a.episode_num) - Number(b.episode_num)).forEach(e => {
                            const sn = Number(e.season || season) || 0;
                            const en = Number(e.episode_num) || eps.length + 1;
                            let t = String(e.title || '').trim();
                            if (/\bS\d{1,2}\s*E\d{1,3}\b/i.test(t)) t = t.replace(/^.*?\bS\d{1,2}\s*E\d{1,3}\b[\s\-–:.]*/i, '');
                            const etmdb = String((e.info && (e.info.tmdb_id || e.info.tmdb)) || '').replace(/\D/g, '');
                            eps.push({
                                season: sn, episode: en, tmdb: etmdb || undefined,
                                type: 'stream', fid: 'e' + e.id + '.' + (e.container_extension || 'mp4'),
                                title: 'S' + pad(sn) + 'E' + pad(en) + (t ? ' · ' + t : ''),
                                poster: (e.info && e.info.movie_image) || null,
                                duration: Number(e.info && e.info.duration_secs) || null,
                                request: { id: 'e' + e.id + '.' + (e.container_extension || 'mp4') }
                            });
                        });
                    });
                    const full = Object.assign(seriesItem(s), {
                        description: info.plot || s.d || '',
                        posterHi: info.cover || s.p || null,
                        genres: info.genre ? String(info.genre).split(/\s*[,/]\s*/).filter(Boolean) : null
                    });
                    if (s.r) { full.rating = s.r; full.ratingSrc = 'IPTV'; }
                    const stmdb = String(info.tmdb || info.tmdb_id || '').replace(/\D/g, '');
                    if (stmdb) full.tmdb = stmdb;
                    return { item: full, episodes: eps, streams: [] };
                }
                if (kind === 'e') {
                    const dot = raw.lastIndexOf('.');
                    const epId = dot > 0 ? raw.slice(0, dot) : raw;
                    const ext = dot > 0 ? raw.slice(dot + 1) : 'mp4';
                    return {
                        item: { type: 'stream', fid: id, title: (item && item.title) || '', request: { id } },
                        episodes: [], streams: [{ id: null, name: '', url: link('series', epId, ext), variants: null }]
                    };
                }
                throw new Error('Xtream: unknown id ' + id);
            },

            searchRequest(root, text) { return { text, page: 1 }; },

            filterRequest(requests) { return Object.assign.apply(null, [{ page: 1 }].concat(requests)); },

            itemById(localId) {
                const id = String(localId);
                return { type: id.charAt(0) === 's' ? 'multistream' : 'stream', fid: id, request: { id } };
            }
        };
    }
});
