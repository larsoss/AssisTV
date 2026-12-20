/**
 * Built-in Ultimate IPTV source plugin: movies and series from an ordinary M3U playlist (for example a provider's
 * m3u_plus link). The add-on creates it by itself for a playlist of type "m3u" in the add-on options;
 * it can also be set up by hand on the "Plugins" page (address = the M3U link).
 *
 * What counts as a movie or series entry:
 *   - Xtream-style links: …/movie/<user>/<pass>/<id>.<ext> and …/series/<user>/<pass>/<id>.<ext>;
 *   - otherwise a file link (.mkv .mp4 .avi .mov .m4v .wmv); a name with S01E02 / 1x02 makes it an episode.
 * Live channels are skipped (the same rule removes these entries from the channel list, js/m3u-parser.js).
 *
 * The playlist is read as a stream, line by line, and kept as a compact index in memory; it is read again
 * after `refresh` hours (default 12). A big list can take longer than one call: then the call answers
 * "still loading" and loading goes on in the background.
 *
 * No ?. and no ?? here: the same file may also run on older TVs (Chromium 79).
 */
VodSources.register('m3u', {
    meta: {
        name: 'M3U (movies and series)', version: '1.1.0', author: 'Ultimate IPTV', api: 1,
        settings: [
            { key: 'url', label: 'M3U link', required: true },
            { key: 'refresh', label: 'Read again every N hours (default 12)' },
            { key: 'groups', label: 'Only groups with (e.g. NL, F1) — optional' }
        ]
    },
    create(url, params) {
        const src = String(url || '').trim();
        const refreshMs = (Number(params.refresh) > 0 ? Number(params.refresh) : 12) * 3600 * 1000;
        const ROWS = 40;
        const WAIT_MS = 20000;   // a call to the plugin may last 30 s at most (sandbox.js)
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
        const keepGroup = groupFilter((() => { try { return decodeURIComponent(String(params.groups || '')); } catch (e) { return String(params.groups || ''); } })());

        let index = null;        // {movies, series, seriesById, byId, groups, at}
        let loading = null;      // Promise of the current read
        let loadedLines = 0;

        // ───────── helpers ─────────

        function hash(s) {
            let h = 2166136261;
            for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
            return (h >>> 0).toString(36);
        }

        // "NL - Dune (2021) [4K]" → {title: "Dune", year: 2021}
        function cleanTitle(raw) {
            let t = String(raw || '').trim();
            t = t.replace(/^\|[A-Z0-9]{2,4}\|\s*/, '').replace(/^\[[A-Z0-9]{2,4}\]\s*/, '').replace(/^[A-Z]{2,4}\s*[|:-]\s+/, '');
            let year = null;
            const y = /[([]\s*((?:19|20)\d\d)\s*[)\]]/.exec(t) || /\s[-–]\s*((?:19|20)\d\d)\s*$/.exec(t) || /\s((?:19|20)\d\d)\s*$/.exec(t);
            if (y) { year = Number(y[1]); t = t.replace(y[0], ' '); }
            t = t.replace(/\s+/g, ' ').replace(/[\s\-–|:]+$/, '').trim();
            return { title: t || String(raw || '').trim(), year };
        }

        function episodeOf(name) {
            const m = /^(.*?)[\s._\-–]*\bS(\d{1,2})\s*[._ ]?\s*E(\d{1,3})\b(.*)$/i.exec(name) ||
                /^(.*?)[\s._\-–]+(\d{1,2})x(\d{2,3})\b(.*)$/i.exec(name);
            if (!m) return null;
            return { show: m[1], season: Number(m[2]), episode: Number(m[3]), rest: String(m[4] || '').replace(/^[\s\-–:.]+/, '').trim() };
        }

        function kindOf(link, name) {
            if (/\/series\/[^?#]*\/[^/?#]+$/i.test(link)) return 'series';
            if (/\/movies?\/[^?#]*\/[^/?#]+$/i.test(link)) return episodeOf(name) ? 'series' : 'movie';
            if (/\.(mkv|mp4|avi|mov|m4v|wmv)(\?|#|$)/i.test(link)) return episodeOf(name) ? 'series' : 'movie';
            return null;
        }

        const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9а-яё]+/g, ' ').trim();

        // ───────── reading the playlist ─────────

        function emptyIndex() {
            return { movies: [], series: [], seriesById: {}, byId: {}, groups: { movie: [], series: [] }, at: Date.now() };
        }

        function addEntry(ix, attrs, name, link, groupIds) {
            const kind = kindOf(link, name);
            if (!kind) return;
            const group = attrs['group-title'] || '';
            if (keepGroup && !keepGroup(group)) return;
            const gkey = kind + '\u0000' + group;
            if (group && groupIds[gkey] == null) { groupIds[gkey] = ix.groups[kind].length; ix.groups[kind].push(group); }
            const g = group ? groupIds[gkey] : -1;
            const logo = attrs['tvg-logo'] || null;
            if (kind === 'movie') {
                const t = cleanTitle(name);
                const id = 'm' + hash(link);
                const item = { id, t: t.title, y: t.year, p: logo, u: link, g };
                ix.movies.push(item);
                ix.byId[id] = item;
                return;
            }
            const ep = episodeOf(name);
            const show = cleanTitle(ep ? ep.show : name);
            const sid = 's' + hash(norm(show.title));
            let s = ix.seriesById[sid];
            if (!s) {
                s = { id: sid, t: show.title, y: show.year, p: logo, g, eps: [] };
                ix.seriesById[sid] = s;
                ix.series.push(s);
            }
            if (!s.p && logo) s.p = logo;
            const eid = 'e' + hash(link);
            const e = { id: eid, s: ep ? ep.season : 0, n: ep ? ep.episode : s.eps.length + 1, t: ep ? ep.rest : '', u: link, p: logo, sid };
            s.eps.push(e);
            ix.byId[eid] = e;
        }

        async function read() {
            const res = await fetch(src);
            if (!res.ok) throw new Error('M3U: HTTP ' + res.status);
            const ix = emptyIndex();
            const groupIds = {};
            const attrRe = /([a-zA-Z0-9-]+)="([^"]*)"/g;
            let pending = null;
            loadedLines = 0;
            const onLine = raw => {
                const line = raw.trim();
                if (!line) return;
                loadedLines++;
                if (line.charAt(0) === '#') {
                    if (line.indexOf('#EXTINF') === 0) {
                        const attrs = {};
                        let m;
                        attrRe.lastIndex = 0;
                        while ((m = attrRe.exec(line)) !== null) attrs[m[1].toLowerCase()] = m[2];
                        const c = line.match(/,(.*)$/);
                        pending = { attrs, name: (c ? c[1] : attrs['tvg-name'] || '').trim() };
                    } else if (line.indexOf('#EXTGRP:') === 0 && pending && !pending.attrs['group-title']) {
                        pending.attrs['group-title'] = line.slice(8).trim();
                    }
                    return;
                }
                if (pending) { addEntry(ix, pending.attrs, pending.name, line, groupIds); pending = null; }
            };
            if (res.body && typeof res.body.getReader === 'function' && typeof TextDecoder !== 'undefined') {
                const reader = res.body.getReader();
                const dec = new TextDecoder('utf-8');
                let rest = '';
                for (;;) {
                    const r = await reader.read();
                    if (r.done) break;
                    rest += dec.decode(r.value, { stream: true });
                    const lines = rest.split(/\r?\n/);
                    rest = lines.pop();
                    lines.forEach(onLine);
                }
                rest += dec.decode();
                if (rest) onLine(rest);
            } else {
                (await res.text()).split(/\r?\n/).forEach(onLine);
            }
            ix.series.forEach(s => s.eps.sort((a, b) => (a.s - b.s) || (a.n - b.n)));
            ix.at = Date.now();
            return ix;
        }

        function ensure() {
            if (index && Date.now() - index.at < refreshMs) return Promise.resolve(index);
            if (!loading) {
                loading = read().then(ix => { index = ix; loading = null; return ix; },
                    e => { loading = null; throw e; });
            }
            // an old index is good enough while the new one is being read
            if (index) return Promise.resolve(index);
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('M3U is still loading (' + loadedLines + ' lines so far) — try again in a moment')), WAIT_MS);
                loading.then(ix => { clearTimeout(timer); resolve(ix); }, e => { clearTimeout(timer); reject(e); });
            });
        }

        // ───────── items for the player ─────────

        const movieItem = m => ({ type: 'stream', fid: m.id, title: m.t, year: m.y || null, poster: m.p || null, request: { id: m.id } });
        const seriesItem = s => ({ type: 'multistream', fid: s.id, title: s.t, year: s.y || null, poster: s.p || null, request: { id: s.id } });
        const pad = n => (n < 10 ? '0' : '') + n;
        const episodeItem = e => ({
            type: 'stream', fid: e.id, request: { id: e.id }, poster: e.p || null,
            title: (e.s ? 'S' + pad(e.s) + 'E' + pad(e.n) : 'E' + pad(e.n)) + (e.t ? ' · ' + e.t : '')
        });

        function list(ix, req) {
            let out = [];
            const words = req.text != null ? norm(req.text).split(' ').filter(Boolean) : null;
            const fits = x => {
                if (req.group != null && x.g !== req.group) return false;
                if (req.year && x.y !== req.year) return false;
                if (words) { const n = norm(x.t); return words.every(w => n.indexOf(w) >= 0); }
                return true;
            };
            if (req.kind !== 'series') out = out.concat(ix.movies.filter(fits).map(movieItem));
            if (req.kind !== 'movie') out = out.concat(ix.series.filter(fits).map(seriesItem));
            return out;
        }

        return {
            async root() {
                const ix = await ensure();
                const categories = [];
                if (ix.movies.length) categories.push({ title: 'Movies', request: { kind: 'movie', page: 1 } });
                if (ix.series.length) categories.push({ title: 'Series', request: { kind: 'series', page: 1 } });
                ix.groups.movie.slice(0, 30).forEach((g, i) => categories.push({ title: g, request: { kind: 'movie', group: i, page: 1 } }));
                ix.groups.series.slice(0, 30).forEach((g, i) => categories.push({ title: g, request: { kind: 'series', group: i, page: 1 } }));
                const filters = [{ title: 'Type', items: [
                    { title: 'Movies', request: { kind: 'movie' } }, { title: 'Series', request: { kind: 'series' } }
                ] }];
                if (ix.groups.movie.length) filters.push({ title: 'Movie groups', items: ix.groups.movie.map((g, i) => ({ title: g, request: { kind: 'movie', group: i } })) });
                if (ix.groups.series.length) filters.push({ title: 'Series groups', items: ix.groups.series.map((g, i) => ({ title: g, request: { kind: 'series', group: i } })) });
                return { categories, search: { request: { text: '{USERINPUT}' } }, filters };
            },

            async page(request) {
                const ix = await ensure();
                const page = request.page || 1;
                if (request.text != null && !norm(request.text)) return { items: [], count: 0, nextRequest: null };
                const all = list(ix, request);
                const items = all.slice((page - 1) * ROWS, page * ROWS);
                return {
                    items, count: all.length,
                    nextRequest: page * ROWS < all.length ? Object.assign({}, request, { page: page + 1 }) : null
                };
            },

            async details(item) {
                const ix = await ensure();
                const id = String((item && item.request && item.request.id) || (item && item.fid) || '');
                if (id.charAt(0) === 's') {
                    const s = ix.seriesById[id];
                    if (!s) throw new Error('M3U: series not found (the playlist changed?)');
                    return { item: seriesItem(s), episodes: s.eps.map(episodeItem), streams: [] };
                }
                const x = ix.byId[id];
                if (!x) throw new Error('M3U: entry not found (the playlist changed?)');
                const full = x.sid ? Object.assign(episodeItem(x), { year: null }) : movieItem(x);
                if (x.sid && !full.poster && ix.seriesById[x.sid]) full.poster = ix.seriesById[x.sid].p || null;
                return { item: full, episodes: [], streams: [{ id: null, name: '', url: x.u, variants: null }] };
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
