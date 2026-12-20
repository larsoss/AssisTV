'use strict';
/**
 * Trakt.tv: scrobble what is watched on the TVs (movies and series episodes).
 *
 * The TV app already publishes iptv/<tv>/state with vod_id, vod_position/duration and playing/paused/stopped;
 * this module turns those changes into Trakt /scrobble/start|pause|stop calls. Trakt marks a title as
 * watched itself when "stop" arrives with progress >= 80 %.
 *
 * Login: device code flow (no redirect needed). With client id + secret in the options and no token yet,
 * the module asks Trakt for a code and calls notify({code, url}) — the user enters the code on trakt.tv/activate.
 * Tokens live in `file` and are refreshed before they expire.
 */
const API = 'https://api.trakt.tv';
// sign-in moved to auth.trakt.tv; apps made on developer.trakt.tv since 2026-10 have no client secret (PKCE only)
const AUTH = 'https://auth.trakt.tv';
const crypto = require('crypto');
const pkcePair = () => {
    const verifier = crypto.randomBytes(48).toString('base64url');
    return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
};

function createTrakt({ getCreds, file, log, notify, lookup, version = '1' }) {
    const fs = require('fs');
    let store = {};
    try { store = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { store = {}; }
    const save = () => { try { fs.writeFileSync(file, JSON.stringify(store)); } catch (e) { log('Trakt: cannot save: ' + e.message); } };

    let device = null;          // pending device login {user_code, verification_url, expires_at}
    let pollTimer = null;
    let lastError = '';
    const sessions = {};        // tvId -> {key, body, action, progress, at}

    const creds = () => { const c = getCreds() || {}; return { id: (c.id || '').trim(), secret: (c.secret || '').trim() }; };
    const enabled = () => !!creds().id;   // secret only for old apps
    const linked = () => !!(store.access_token && store.client_id === creds().id);

    async function call(method, p, body, auth = true, base = API) {
        const c = creds();
        const headers = { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': c.id,
            'User-Agent': 'UltimateIPTV/' + version };
        if (auth && store.access_token) headers.Authorization = 'Bearer ' + store.access_token;
        const res = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(15000) });
        let data = null;
        try { data = await res.json(); } catch (e) { /* empty body */ }
        return { status: res.status, data };
    }

    // ───────── login ─────────

    async function startLogin() {
        if (!enabled() || linked() || device) return status();
        const c = creds();
        const pk = c.secret ? null : pkcePair();
        const r = await call('POST', '/oauth/device/code', pk
            ? { client_id: c.id, code_challenge: pk.challenge, code_challenge_method: 'S256' } : { client_id: c.id }, false, AUTH);
        if (r.status !== 200 || !r.data) { lastError = 'device code: HTTP ' + r.status; log('Trakt: ' + lastError); return status(); }
        device = { user_code: r.data.user_code, verification_url: r.data.verification_url,
            expires_at: Date.now() + r.data.expires_in * 1000 };
        log(`Trakt: enter code ${device.user_code} at ${device.verification_url}`);
        notify({ code: device.user_code, url: device.verification_url, minutes: Math.round(r.data.expires_in / 60) });
        const every = Math.max(5, Number(r.data.interval) || 5) * 1000;
        const poll = async () => {
            if (!device) return;
            if (Date.now() > device.expires_at) { device = null; lastError = 'code expired'; log('Trakt: login code expired'); return; }
            let t;
            const body = { code: r.data.device_code, client_id: c.id };
            if (pk) body.code_verifier = pk.verifier; else body.client_secret = c.secret;
            try { t = await call('POST', '/oauth/device/token', body, false, AUTH); }
            catch (e) { pollTimer = setTimeout(poll, every); return; }
            if (t.status === 200 && t.data) {
                keepTokens(t.data);
                device = null;
                lastError = '';
                log('Trakt: linked');
                notify({ linked: true, user: await who() });
                return;
            }
            // 400 — not yet entered, 429 — too fast; 404/409/410/418 — invalid, used, expired, denied
            // (418 also when a Development app is approved by an account that is not its owner or on its allow list)
            if (t.status === 400 || t.status === 429) { pollTimer = setTimeout(poll, t.status === 429 ? every * 2 : every); return; }
            device = null;
            lastError = 'login: HTTP ' + t.status;
            log('Trakt: ' + lastError);
        };
        pollTimer = setTimeout(poll, every);
        return status();
    }

    function keepTokens(d) {
        store = { client_id: creds().id, access_token: d.access_token, refresh_token: d.refresh_token,
            expires_at: (Number(d.created_at) || Date.now() / 1000) * 1000 + (Number(d.expires_in) || 0) * 1000 };
        save();
    }

    async function refreshIfNeeded() {
        if (!linked() || !store.refresh_token) return;
        if (store.expires_at && store.expires_at - Date.now() > 2 * 86400000) return;
        const c = creds();
        const body = { refresh_token: store.refresh_token, client_id: c.id, grant_type: 'refresh_token' };
        if (c.secret) Object.assign(body, { client_secret: c.secret, redirect_uri: 'urn:ietf:wg:oauth:2.0:oob' });
        const r = await call('POST', '/oauth/token', body, false, AUTH);
        if (r.status === 200 && r.data) { keepTokens(r.data); log('Trakt: token refreshed'); }
        else { lastError = 'refresh: HTTP ' + r.status; log('Trakt: ' + lastError); if (r.status === 401) { store = {}; save(); } }
    }

    async function who() {
        try { const r = await call('GET', '/users/settings'); return r.data && r.data.user ? r.data.user.username : ''; }
        catch (e) { return ''; }
    }

    function unlink() {
        if (pollTimer) clearTimeout(pollTimer);
        device = null;
        store = {};
        save();
    }

    function status() {
        return { enabled: enabled(), linked: linked(), code: device ? device.user_code : null,
            url: device ? device.verification_url : null, error: lastError || null,
            watching: Object.keys(sessions).map(tv => ({ tv, title: sessions[tv].label, action: sessions[tv].action,
                progress: Math.round(sessions[tv].progress) })) };
    }

    // ───────── scrobble ─────────

    async function scrobble(action, s) {
        if (!s.body) return;
        try {
            await refreshIfNeeded();
            const r = await call('POST', '/scrobble/' + action, Object.assign({ progress: Math.max(0, Math.min(100, s.progress)) }, s.body));
            if (r.status === 201 || r.status === 409) {   // 409 — Trakt already has this one (stop twice)
                s.action = action;
                log(`Trakt: ${action} ${s.label} (${Math.round(s.progress)}%)` + (r.status === 409 ? ' — already done' : ''));
            } else if (r.status === 404) {
                log(`Trakt: ${s.label} — not found on Trakt`);
                s.body = null;   // don't keep trying for this title
            } else {
                lastError = `scrobble ${action}: HTTP ${r.status}`;
                log('Trakt: ' + lastError);
                if (r.status === 401) { store = {}; save(); startLogin().catch(() => {}); }
            }
        } catch (e) {
            lastError = `scrobble ${action}: ${e.message}`;
            log('Trakt: ' + lastError);
        }
    }

    /** iptv/<tv>/state changed (or the TV went offline: st = null). */
    function onState(tvId, st) {
        if (!enabled() || !linked()) return;
        const cur = sessions[tvId];
        const key = st && st.vod_id ? String(st.vod_id) : null;
        const progress = st && st.vod_duration > 0 ? (st.vod_position || 0) / st.vod_duration * 100 : null;
        // ended, switched to TV channels, other title, or offline: the old one stops with its last progress
        if (cur && (!key || key !== cur.key || (st && st.state === 'stopped'))) {
            delete sessions[tvId];
            if (cur.action === 'start' || cur.action === 'pause' || cur.progress >= 80) scrobble('stop', cur);
        }
        if (!key || !st || st.state === 'stopped') return;
        let s = sessions[tvId];
        if (!s) {
            s = sessions[tvId] = { key, body: undefined, action: null, progress: progress || 0, label: st.vod_title || key };
            s.ready = Promise.resolve(lookup(st)).then(b => { s.body = b || null; }).catch(() => { s.body = null; });
        }
        if (progress != null) s.progress = progress;
        const want = st.state === 'playing' ? 'start' : st.state === 'paused' ? 'pause' : null;
        if (!want || want === s.action || want === s.sending || (want === 'pause' && s.action !== 'start')) return;
        s.sending = want;
        s.ready.then(async () => {
            if (sessions[tvId] === s && s.action !== want) await scrobble(want, s);
            if (s.sending === want) s.sending = null;
        });
    }

    return { enabled, linked, startLogin, unlink, status, onState, refreshIfNeeded };
}

module.exports = { createTrakt };
