/**
 * Trakt.tv in the TV app itself (no Home Assistant needed).
 *
 * Trakt is only a layer on top of the user's own IPTV list: it never decides what the app shows or plays.
 *  - scrobble: what plays from the own list goes to the user's Trakt history (start / pause / stop with progress;
 *    Trakt marks a title watched itself when stop arrives at 80 % or more);
 *  - watched: titles in the own list that Trakt has as watched get a check mark;
 *  - continue: Trakt's paused items, but only those found in the own list (VodUI looks them up).
 *
 * Sign-in: device code with PKCE on auth.trakt.tv — the TV shows a code, the user enters it on trakt.tv/activate.
 * New Trakt apps have no client secret, so only the client id is needed (TRAKT_CLIENT_ID below, or the
 * settings field traktClientId for a test app). Tokens live in localStorage and are refreshed before they expire.
 *
 * Media identification comes from mediaFrom() in js/vod-ui.js: media.subs = {title, year, tmdb, imdb, season,
 * episode} (series: tmdb of the series + season/episode).
 */
const TraktSync = (() => {
    // Client id of the Ultimate IPTV app on developer.trakt.tv (public; PKCE apps have no secret).
    const TRAKT_CLIENT_ID = (typeof window !== 'undefined' && window.ULTIMATEIPTV_TRAKT_ID) || '';
    const API = 'https://api.trakt.tv';
    const AUTH = 'https://auth.trakt.tv';
    const STORE_KEY = 'ultimateiptv.trakt.v1';
    const WATCHED_KEY = 'ultimateiptv.trakt.watched.v1';
    const LAST_USER_KEY = 'ultimateiptv.trakt.lastuser';
    const WATCHED_TTL = 30 * 60 * 1000;
    const TICK_MS = 5000;

    let getClientId = () => TRAKT_CLIENT_ID;
    let store = load(STORE_KEY) || {};
    let watched = load(WATCHED_KEY) || null;     // {at, movies: {tmdb: 1, 'k:title|year': 1}, shows: {key: {'s:e': 1}}}
    let device = null;                           // login in progress {user_code, verification_url, expires_at}
    let pollTimer = null;
    let session = null;                          // what is being scrobbled now
    let listeners = [];
    let lastError = '';

    function load(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
    function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* storage full */ } }
    const emit = () => listeners.forEach(fn => { try { fn(status()); } catch (e) { /* listener */ } });

    const clientId = () => String(getClientId() || '').trim();
    const enabled = () => !!clientId();
    const linked = () => !!(store.access_token && store.client_id === clientId());

    // ───────── helpers ─────────

    /** Same title with or without punctuation, "The", accents or a year in brackets. */
    function norm(t) {
        return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/\(\d{4}\)|\[\w+\]/g, ' ').replace(/^\s*(the|de|het|le|la|les|el|los|die|der|das)\s+/, '')
            .replace(/[^a-z0-9]+/g, ' ').trim();
    }

    function b64url(bytes) {
        let s = '';
        for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    /** SHA-256 in plain JS: crypto.subtle exists only in a secure context, which a TV app page may not be. */
    function sha256(ascii) {
        const K = [];
        const H = [];
        let n = 0;
        for (let c = 2; n < 64; c++) {
            let prime = true;
            for (let d = 2; d * d <= c; d++) if (c % d === 0) { prime = false; break; }
            if (!prime) continue;
            if (n < 8) H[n] = (Math.pow(c, 1 / 2) * 0x100000000) | 0;
            K[n++] = (Math.pow(c, 1 / 3) * 0x100000000) | 0;
        }
        const bytes = [];
        for (let i = 0; i < ascii.length; i++) bytes.push(ascii.charCodeAt(i) & 0xff);
        const bitLen = bytes.length * 8;
        bytes.push(0x80);
        while (bytes.length % 64 !== 56) bytes.push(0);
        for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
        const rotr = (x, k) => (x >>> k) | (x << (32 - k));
        for (let off = 0; off < bytes.length; off += 64) {
            const w = [];
            for (let i = 0; i < 16; i++) w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
            for (let i = 16; i < 64; i++) {
                const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
                const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
                w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
            }
            let [a, b, c, d, e, f, g, h] = H;
            for (let i = 0; i < 64; i++) {
                const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
                const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
                h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
            }
            H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
            H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
        }
        const out = new Uint8Array(32);
        H.forEach((v, i) => { out[i * 4] = v >>> 24; out[i * 4 + 1] = (v >>> 16) & 0xff; out[i * 4 + 2] = (v >>> 8) & 0xff; out[i * 4 + 3] = v & 0xff; });
        return out;
    }

    function randomBytes(n) {
        const raw = new Uint8Array(n);
        if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(raw);
        else for (let i = 0; i < n; i++) raw[i] = Math.floor(Math.random() * 256);
        return raw;
    }

    async function pkcePair() {
        const verifier = b64url(randomBytes(48));    // base64url: plain ASCII, so sha256(ascii) is exact
        let hash;
        try {
            if (typeof crypto !== 'undefined' && crypto.subtle) {
                hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
            }
        } catch (e) { hash = null; }
        return { verifier, challenge: b64url(hash || sha256(verifier)) };
    }

    async function call(method, path, body, auth = true, base = API) {
        const headers = { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': clientId() };
        if (auth && store.access_token) headers.Authorization = 'Bearer ' + store.access_token;
        const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
        let data = null;
        try { data = await res.json(); } catch (e) { /* empty body */ }
        return { status: res.status, data };
    }

    // ───────── sign-in ─────────

    /**
     * Starts the device login: resolves with {user_code, verification_url, expires_in} once Trakt gave a code.
     * The result of the login itself arrives through onChange (linked: true, or error).
     */
    async function startLogin() {
        if (!enabled()) throw new Error('no client id');
        cancelLogin();
        const pk = await pkcePair();
        const r = await call('POST', '/oauth/device/code',
            { client_id: clientId(), code_challenge: pk.challenge, code_challenge_method: 'S256' }, false, AUTH);
        if (r.status !== 200 || !r.data) throw new Error('HTTP ' + r.status);
        device = { user_code: r.data.user_code, verification_url: r.data.verification_url || 'https://trakt.tv/activate',
            expires_at: Date.now() + (r.data.expires_in || 600) * 1000 };
        const every = Math.max(1, Number(r.data.interval) || 5) * 1000;
        const code = r.data.device_code;
        const poll = async () => {
            if (!device) return;
            if (Date.now() > device.expires_at) { device = null; lastError = 'expired'; emit(); return; }
            let t;
            try {
                t = await call('POST', '/oauth/device/token', { code, client_id: clientId(), code_verifier: pk.verifier }, false, AUTH);
            } catch (e) { pollTimer = setTimeout(poll, every); return; }
            if (t.status === 200 && t.data && t.data.access_token) {
                keepTokens(t.data);
                device = null;
                lastError = '';
                store.user = await who();
                save(STORE_KEY, store);
                // een ander Trakt-account dan de vorige keer: dat heeft niets van dit logboek, dus alles opnieuw sturen
                try {
                    const prev = localStorage.getItem(LAST_USER_KEY);
                    if (prev && prev !== store.user && typeof WatchLog !== 'undefined') WatchLog.resetSynced();
                    localStorage.setItem(LAST_USER_KEY, store.user || '');
                } catch (e) { /* geen opslag */ }
                emit();
                syncHistory().catch(() => {}).then(() => refreshWatched(true)).catch(() => {});
                return;
            }
            if (t.status === 400 || t.status === 429) { pollTimer = setTimeout(poll, t.status === 429 ? every * 2 : every); return; }
            // 404 invalid, 409 used, 410 expired, 418 denied (also: account not allowed on a Development app)
            device = null;
            lastError = t.status === 418 ? 'denied' : t.status === 410 ? 'expired' : 'HTTP ' + t.status;
            emit();
        };
        pollTimer = setTimeout(poll, every);
        emit();
        return { user_code: device.user_code, verification_url: device.verification_url, expires_in: r.data.expires_in };
    }

    function cancelLogin() {
        if (pollTimer) clearTimeout(pollTimer);
        pollTimer = null;
        device = null;
    }

    function keepTokens(d) {
        store = { client_id: clientId(), access_token: d.access_token, refresh_token: d.refresh_token, user: store.user || '',
            expires_at: ((Number(d.created_at) || Date.now() / 1000) + (Number(d.expires_in) || 0)) * 1000 };
        save(STORE_KEY, store);
    }

    async function refreshIfNeeded() {
        if (!linked() || !store.refresh_token) return;
        if (store.expires_at && store.expires_at - Date.now() > 2 * 86400000) return;
        const r = await call('POST', '/oauth/token',
            { refresh_token: store.refresh_token, client_id: clientId(), grant_type: 'refresh_token' }, false, AUTH);
        if (r.status === 200 && r.data && r.data.access_token) keepTokens(r.data);
        else if (r.status === 400 || r.status === 401) { unlink(); lastError = 'signed out'; }
    }

    async function who() {
        try { const r = await call('GET', '/users/settings'); return (r.data && r.data.user && r.data.user.username) || ''; }
        catch (e) { return ''; }
    }

    function unlink() {
        cancelLogin();
        if (store.access_token) call('POST', '/oauth/revoke', { token: store.access_token, client_id: clientId() }, false, AUTH).catch(() => {});
        store = {};
        watched = null;
        session = null;
        save(STORE_KEY, store);
        try { localStorage.removeItem(WATCHED_KEY); } catch (e) { /* ignore */ }
        emit();
    }

    function status() {
        return { enabled: enabled(), linked: linked(), user: store.user || '', code: device ? device.user_code : null,
            url: device ? device.verification_url : null, error: lastError || null };
    }

    // ───────── scrobble ─────────

    /** media (Player.getCurrentMedia()) → Trakt body, or null when it says too little. */
    function bodyOf(media) {
        const s = (media && media.subs) || {};
        const title = s.title || '';
        if (!title) return null;
        const ids = {};
        if (s.tmdb) ids.tmdb = Number(s.tmdb);
        if (s.imdb) ids.imdb = String(s.imdb);
        if (s.season != null && s.episode != null) {
            const show = { title, ids };
            if (s.year) show.year = Number(s.year);
            return { show, episode: { season: Number(s.season), number: Number(s.episode) } };
        }
        if (media.series) return null;    // an episode without season/episode number: better nothing than a wrong one
        const movie = { title, ids };
        if (s.year) movie.year = Number(s.year);
        return { movie };
    }

    async function scrobble(action, s) {
        if (!s.body) return;
        try {
            await refreshIfNeeded();
            const r = await call('POST', '/scrobble/' + action, Object.assign({ progress: Math.max(0, Math.min(100, s.progress)) }, s.body));
            if (r.status === 201 || r.status === 409) {
                s.action = action;
                if (action === 'stop' && s.progress >= 80) markWatchedLocally(s.body);
            } else if (r.status === 404) s.body = null;
            else if (r.status === 401) { unlink(); lastError = 'signed out'; }
        } catch (e) { lastError = e.message || String(e); }
    }

    /**
     * Called every few seconds with what the player does: {key, media, state, position, duration} or null.
     * state: playing | paused | stopped | buffering.
     */
    function onPlayer(p) {
        if (!linked()) return;
        const key = p && p.key ? String(p.key) : null;
        const progress = p && p.duration > 0 ? p.position / p.duration * 100 : null;
        const cur = session;
        if (cur && (!key || key !== cur.key || p.state === 'stopped')) {
            session = null;
            if (cur.action === 'start' || cur.action === 'pause' || cur.progress >= 80) scrobble('stop', cur);
        }
        if (!key || p.state === 'stopped') return;
        if (!session) session = { key, body: bodyOf(p.media), action: null, progress: progress || 0 };
        if (progress != null) session.progress = progress;
        const want = p.state === 'playing' ? 'start' : p.state === 'paused' ? 'pause' : null;
        const s = session;
        if (!want || want === s.action || want === s.sending || (want === 'pause' && s.action !== 'start')) return;
        s.sending = want;
        scrobble(want, s).then(() => { if (s.sending === want) s.sending = null; });
    }

    // ───────── kijklogboek nasturen ─────────

    /**
     * Alles uit het kijklogboek (js/watch-log.js) dat nog niet op Trakt staat → /sync/history, met de echte
     * kijkdatum. Zo komt ook wat vóór het koppelen is gekeken (dagen of maanden eerder) alsnog in de geschiedenis.
     * In porties van 100; wat Trakt niet kent (not_found) geldt ook als afgehandeld, anders blijft het eeuwig hangen.
     */
    let syncing = null;
    function syncHistory() {
        if (!linked() || typeof WatchLog === 'undefined') return Promise.resolve(0);
        if (syncing) return syncing;
        syncing = (async () => {
            let sent = 0;
            for (let round = 0; round < 50; round++) {
                const batch = WatchLog.unsynced().slice(0, 100);
                if (!batch.length) break;
                const movies = [];
                const shows = {};
                const done = [];
                batch.forEach(e => {
                    const ids = {};
                    if (e.tmdb) ids.tmdb = Number(e.tmdb);
                    if (e.imdb) ids.imdb = e.imdb;
                    const at = new Date(e.at).toISOString();
                    if (e.kind === 'movie') {
                        const m = { title: e.title, ids, watched_at: at };
                        if (e.year) m.year = e.year;
                        movies.push(m);
                    } else if (e.season != null && e.episode != null) {
                        const key = (e.tmdb || '') + '|' + norm(e.title);
                        const sh = shows[key] = shows[key] || { title: e.title, ids, seasons: {} };
                        if (e.year) sh.year = e.year;
                        (sh.seasons[e.season] = sh.seasons[e.season] || []).push({ number: e.episode, watched_at: at });
                    }
                    done.push(e.id);   // een aflevering zonder nummer kan Trakt niet plaatsen: niet eindeloos opnieuw proberen
                });
                const body = { movies, shows: Object.keys(shows).map(k => {
                    const sh = shows[k];
                    return Object.assign({}, sh, { seasons: Object.keys(sh.seasons).map(n => ({ number: Number(n), episodes: sh.seasons[n] })) });
                }) };
                await refreshIfNeeded();
                const r = await call('POST', '/sync/history', body);
                if (r.status !== 201 && r.status !== 200) { lastError = 'sync: HTTP ' + r.status; break; }
                WatchLog.markSynced(done);
                sent += done.length;
            }
            if (sent) { refreshWatched(true).catch(() => {}); }
            return sent;
        })().finally(() => { syncing = null; });
        return syncing;
    }

    // ───────── watched ─────────

    const movieKey = (title, year) => 'k:' + norm(title) + '|' + (year || '');
    const showKey = (title) => 'k:' + norm(title);

    function markWatchedLocally(body) {
        if (!watched) watched = { at: 0, movies: {}, shows: {} };
        if (body.movie) {
            if (body.movie.ids.tmdb) watched.movies[body.movie.ids.tmdb] = 1;
            watched.movies[movieKey(body.movie.title, body.movie.year)] = 1;
        } else if (body.show) {
            const ep = body.episode.season + ':' + body.episode.number;
            [body.show.ids.tmdb, showKey(body.show.title)].filter(Boolean).forEach(k => {
                (watched.shows[k] = watched.shows[k] || {})[ep] = 1;
            });
        }
        save(WATCHED_KEY, watched);
        emit();
    }

    async function refreshWatched(force) {
        if (!linked()) return;
        if (!force && watched && Date.now() - watched.at < WATCHED_TTL) return;
        await refreshIfNeeded();
        const [m, s] = await Promise.all([call('GET', '/sync/watched/movies'), call('GET', '/sync/watched/shows')]);
        if (m.status !== 200 || s.status !== 200) return;
        const next = { at: Date.now(), movies: {}, shows: {} };
        (m.data || []).forEach(x => {
            const mv = x.movie || {};
            if (mv.ids && mv.ids.tmdb) next.movies[mv.ids.tmdb] = 1;
            if (mv.title) next.movies[movieKey(mv.title, mv.year)] = 1;
        });
        (s.data || []).forEach(x => {
            const sh = x.show || {};
            const eps = {};
            (x.seasons || []).forEach(se => (se.episodes || []).forEach(e => { eps[se.number + ':' + e.number] = 1; }));
            [sh.ids && sh.ids.tmdb, sh.title && showKey(sh.title)].filter(Boolean).forEach(k => { next.shows[k] = eps; });
        });
        watched = next;
        save(WATCHED_KEY, watched);
        emit();
    }

    /** A movie tile or details from the own list: {title, year, tmdb?}. */
    function isMovieWatched(item) {
        if (!watched || !linked() || !item) return false;
        if (item.tmdb && watched.movies[item.tmdb]) return true;
        return !!watched.movies[movieKey(item.title, item.year)];
    }

    /** An episode: series {title, tmdb?}, season, episode. */
    function isEpisodeWatched(series, season, episode) {
        if (!watched || !linked() || !series || season == null || episode == null) return false;
        const eps = (series.tmdb && watched.shows[series.tmdb]) || watched.shows[showKey(series.title)];
        return !!(eps && eps[season + ':' + episode]);
    }

    /** How many episodes of this series Trakt has as watched (series tile: "✓ 12"). */
    function showCount(series) {
        if (!watched || !linked() || !series) return 0;
        const eps = (series.tmdb && watched.shows[series.tmdb]) || watched.shows[showKey(series.title)];
        return eps ? Object.keys(eps).length : 0;
    }

    // ───────── continue watching ─────────

    /**
     * Trakt's paused items (movies and episodes), newest first: [{type, title, year, tmdb, season, episode, progress}].
     * Only data — VodUI looks each one up in the own list and shows only what it finds there.
     */
    async function continueItems(limit = 20) {
        if (!linked()) return [];
        await refreshIfNeeded();
        const r = await call('GET', '/sync/playback?limit=' + limit);
        if (r.status !== 200 || !Array.isArray(r.data)) return [];
        return r.data.map(x => {
            if (x.type === 'movie' && x.movie) {
                return { type: 'movie', title: x.movie.title, year: x.movie.year || null,
                    tmdb: x.movie.ids && x.movie.ids.tmdb || null, progress: x.progress || 0, at: x.paused_at };
            }
            if (x.type === 'episode' && x.show && x.episode) {
                return { type: 'episode', title: x.show.title, year: x.show.year || null,
                    tmdb: x.show.ids && x.show.ids.tmdb || null, season: x.episode.season, episode: x.episode.number,
                    progress: x.progress || 0, at: x.paused_at };
            }
            return null;
        }).filter(Boolean).filter(x => x.progress < 95);
    }

    /** Does an item of the own list match a Trakt title? (tmdb when both have it, else title + year). */
    function sameTitle(item, t) {
        if (item.tmdb && t.tmdb) return String(item.tmdb) === String(t.tmdb);
        if (norm(item.title) !== norm(t.title)) return false;
        return !item.year || !t.year || Math.abs(Number(item.year) - Number(t.year)) <= 1;
    }

    // ───────── wiring ─────────

    /** sampler() → {key, media, state, position, duration} or null; called every TICK_MS. */
    function init(opts = {}) {
        if (opts.getClientId) getClientId = opts.getClientId;
        if (opts.sampler) setInterval(() => { try { onPlayer(opts.sampler()); } catch (e) { /* never break playback */ } }, TICK_MS);
        // keep the token and the watched list fresh in the background
        setTimeout(() => { syncHistory().catch(() => {}); refreshWatched(false).catch(() => {}); }, 3000);
        setInterval(() => { refreshIfNeeded().catch(() => {}); syncHistory().catch(() => {}); refreshWatched(false).catch(() => {}); }, WATCHED_TTL);
    }

    function onChange(fn) { listeners.push(fn); }

    return { init, onChange, status, enabled, linked, startLogin, cancelLogin, unlink, refreshWatched,
        isMovieWatched, isEpisodeWatched, showCount, syncHistory, continueItems, sameTitle, onPlayer, bodyOf, norm, sha256, b64url };
})();

if (typeof module !== 'undefined') module.exports = { TraktSync };
