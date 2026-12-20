/**
 * Ondertitels bij films en series.
 *
 *  1. In de stream (mkv, HLS): sporen via Player.getSubtitleTracks() — op LG levert webos-shim.js ze uit de
 *     mediaserver (com.webos.media), de tv tekent ze zelf.
 *  2. Online (OpenSubtitles.com REST API v1): staat de gewenste taal niet in de stream, dan zoekt de app op
 *     TMDB-id (film), TMDB-id van de serie + seizoen/aflevering, of anders op titel + jaar. Het .srt komt
 *     rechtstreeks van OpenSubtitles naar de tv en wordt hier boven het beeld getekend (#subtitle-overlay),
 *     met tijdverschuiving als het niet precies gelijk loopt.
 *
 * Instellingen (SettingsUI, ook via de telefoonpagina): subLang (taalcode, standaard nl), subAuto
 * (auto = bij elke film/aflevering automatisch, off = alleen met de knop), osKey (API-sleutel van een eigen
 * "consumer" op opensubtitles.com), osUser/osPass (account: zonder login zijn er minder downloads per dag).
 *
 * Bewust ES5-achtig waar het kan; de build zet de rest om voor Chromium 79 (tools/legacy).
 */
const Subtitles = (() => {
    const API = 'https://api.opensubtitles.com/api/v1';
    const UA = 'Ultimate IPTV v1';
    const TOKEN_KEY = 'ultimateiptv.os.token';
    const TOKEN_TTL = 20 * 3600 * 1000;

    let overlay = null;
    let media = null;          // huidige film/aflevering (Player.getCurrentMedia)
    let mode = { kind: 'off' };   // off | stream {index} | online {key}
    let online = [];           // gevonden online ondertitels [{key, fileId, name, lang, cues|null}]
    let searched = false;      // voor deze media al online gezocht
    let searching = false;
    let offsetMs = 0;
    let timer = null;
    let lastText = null;
    let autoDone = false;
    let tracksWait = null;
    let toast = () => {};

    function cfg() {
        const s = (typeof SettingsUI !== 'undefined' && SettingsUI.getStored) ? SettingsUI.getStored() : {};
        return {
            lang: String(s.subLang || 'nl').toLowerCase(),
            auto: (s.subAuto || 'auto') !== 'off',
            key: String(s.osKey || '').trim(),
            user: String(s.osUser || '').trim(),
            pass: String(s.osPass || '')
        };
    }

    function init(opts) {
        toast = (opts && opts.toast) || toast;
        overlay = document.getElementById('subtitle-overlay');
        window.addEventListener('ultimateiptv-tracks', () => { if (media && !autoDone) autoPick(); });
    }

    // ───────────────────────── start / stop per film ─────────────────────────

    /** app.js: er speelt een nieuwe film/aflevering (of live/archief: media = null → alles uit). */
    function onMedia(m) {
        // zelfde film opnieuw geopend (andere kwaliteit, herstel na haperen): keuze houden
        if (m && m.vod && media && m.id === media.id) {
            media = m;
            if (mode.kind === 'stream') Player.setSubtitleTrack(mode.index);
            return;
        }
        stopTimer();
        clearTimeout(tracksWait);
        media = m && m.vod ? m : null;
        mode = { kind: 'off' };
        online = [];
        searched = false;
        searching = false;
        offsetMs = 0;
        autoDone = false;
        show('');
        if (!media) return;
        // sporen komen kort na het openen (sourceInfo); kwamen ze niet, dan na 4 s toch online proberen
        tracksWait = setTimeout(() => { if (!autoDone) autoPick(); }, 4000);
    }

    function stop() { onMedia(null); }

    function sameLang(a, b) {
        a = String(a || '').toLowerCase();
        b = String(b || '').toLowerCase();
        if (!a || !b) return false;
        const alias = { nl: ['nl', 'nld', 'dut', 'dutch'], en: ['en', 'eng', 'english'], de: ['de', 'deu', 'ger', 'german'],
            fr: ['fr', 'fra', 'fre', 'french'], es: ['es', 'spa', 'spanish'], ru: ['ru', 'rus', 'russian'], uk: ['uk', 'ukr'] };
        const list = alias[b] || [b];
        return list.indexOf(a) >= 0 || a.indexOf(b) === 0;
    }

    function autoPick() {
        if (!media || autoDone) return;
        autoDone = true;
        clearTimeout(tracksWait);
        const c = cfg();
        if (!c.auto) return;
        const tr = Player.getSubtitleTracks();
        const hit = tr.find(t => sameLang(t.language, c.lang));
        if (hit) { selectStream(hit.index, true); return; }
        if (c.key) searchOnline(true);
    }

    // ───────────────────────── keuze ─────────────────────────

    function selectOff() {
        stopTimer();
        show('');
        mode = { kind: 'off' };
        Player.setSubtitleTrack(-1);
    }

    function selectStream(index, quiet) {
        stopTimer();
        show('');
        mode = { kind: 'stream', index };
        Player.setSubtitleTrack(index);
        if (!quiet) toast(label());
    }

    async function selectOnline(key, quiet) {
        const s = online.find(x => x.key === key);
        if (!s) return;
        Player.setSubtitleTrack(-1);
        try {
            if (!s.cues) s.cues = parse(await download(s.fileId));
            if (!s.cues.length) throw new Error('leeg bestand');
            mode = { kind: 'online', key };
            startTimer();
            if (!quiet) toast(label());
        } catch (e) {
            toast(I18n.t('subs.failed', { error: e.message || String(e) }), 'error');
        }
    }

    /** Huidige keuze als korte tekst voor de knop. */
    function label() {
        if (mode.kind === 'stream') {
            const t = Player.getSubtitleTracks().find(x => x.index === mode.index);
            return I18n.t('subs.on', { what: (t && (t.language || t.name)) ? String(t.language || t.name).toUpperCase() : '#' + (mode.index + 1) });
        }
        if (mode.kind === 'online') {
            const s = online.find(x => x.key === mode.key);
            return I18n.t('subs.on', { what: (s ? s.lang.toUpperCase() : '') + ' · online' + (offsetMs ? ' ' + fmtOffset() : '') });
        }
        return I18n.t('subs.off');
    }

    function shortText() {
        if (mode.kind === 'stream') {
            const t = Player.getSubtitleTracks().find(x => x.index === mode.index);
            return t && t.language ? t.language.toUpperCase() : 'CC';
        }
        if (mode.kind === 'online') { const s = online.find(x => x.key === mode.key); return s ? s.lang.toUpperCase() : 'CC'; }
        return '';
    }

    function fmtOffset() { return (offsetMs > 0 ? '+' : '−') + (Math.abs(offsetMs) / 1000).toFixed(1) + ' s'; }

    /** Regels voor het submenu van de spelerbalk: [{label, selected, action, keepOpen}] */
    function menuItems() {
        const items = [{ label: I18n.t('subs.offItem'), selected: mode.kind === 'off', action: selectOff }];
        Player.getSubtitleTracks().forEach((t, i) => items.push({
            label: I18n.t('subs.streamItem', { n: i + 1, lang: t.name || (t.language ? t.language.toUpperCase() : '?') }),
            selected: mode.kind === 'stream' && mode.index === t.index,
            action: () => selectStream(t.index)
        }));
        online.forEach(s => items.push({
            label: I18n.t('subs.onlineItem', { lang: s.lang.toUpperCase(), name: s.name }),
            selected: mode.kind === 'online' && mode.key === s.key,
            action: () => selectOnline(s.key)
        }));
        if (media && cfg().key && !searched) {
            items.push({ label: searching ? I18n.t('subs.searching') : I18n.t('subs.search', { lang: cfg().lang.toUpperCase() }), keepOpen: true,
                action: () => searchOnline(false) });
        }
        if (media && !cfg().key) items.push({ label: I18n.t('subs.noKey'), action: () => {} });
        if (mode.kind === 'online') {
            items.push({ label: I18n.t('subs.earlier', { v: fmtOffset0() }), keepOpen: true, action: () => shift(-500) });
            items.push({ label: I18n.t('subs.later', { v: fmtOffset0() }), keepOpen: true, action: () => shift(500) });
        }
        return items;
    }

    function fmtOffset0() { return offsetMs ? fmtOffset() : '0 s'; }
    function shift(ms) { offsetMs += ms; lastText = null; }

    // ───────────────────────── OpenSubtitles ─────────────────────────

    function headers(c, token) {
        const h = { 'Api-Key': c.key, 'User-Agent': UA, 'Accept': 'application/json', 'Content-Type': 'application/json' };
        if (token) h.Authorization = 'Bearer ' + token;
        return h;
    }

    async function login(c) {
        if (!c.user || !c.pass) return { token: '', base: API };
        try {
            const saved = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
            if (saved && saved.user === c.user && Date.now() - saved.at < TOKEN_TTL) return saved;
        } catch (e) { /* opnieuw */ }
        const r = await fetch(API + '/login', { method: 'POST', headers: headers(c), body: JSON.stringify({ username: c.user, password: c.pass }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.token) throw new Error(j.message || ('login ' + r.status));
        const base = j.base_url ? 'https://' + String(j.base_url).replace(/^https?:\/\//, '') + '/api/v1' : API;
        const saved = { user: c.user, token: j.token, base, at: Date.now() };
        try { localStorage.setItem(TOKEN_KEY, JSON.stringify(saved)); } catch (e) { /* vol */ }
        return saved;
    }

    function query(c) {
        const s = (media && media.subs) || {};
        const q = ['languages=' + encodeURIComponent(c.lang)];
        if (s.season && s.episode) {
            if (s.tmdb) q.push('parent_tmdb_id=' + s.tmdb);
            else q.push('query=' + encodeURIComponent(s.title || media.title));
            q.push('season_number=' + s.season, 'episode_number=' + s.episode);
        } else if (s.tmdb) q.push('tmdb_id=' + s.tmdb);
        else if (s.imdb) q.push('imdb_id=' + s.imdb.replace(/^tt/, ''));
        else {
            q.push('query=' + encodeURIComponent((s.title || media.title || '').replace(/\s*\(\d{4}\)\s*$/, '')));
            if (s.year) q.push('year=' + s.year);
        }
        return q.sort().join('&');   // API wil gesorteerde parameters (anders een redirect)
    }

    async function searchOnline(auto) {
        const c = cfg();
        if (!media || !c.key || searching) return;
        const forMedia = media;
        searching = true;
        try {
            const r = await fetch(API + '/subtitles?' + query(c), { headers: headers(c) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j.message || ('HTTP ' + r.status));
            if (forMedia !== media) return;
            const rows = (j.data || []).map(d => d.attributes || {}).filter(a => a.files && a.files.length)
                .sort((a, b) => (b.from_trusted ? 1 : 0) - (a.from_trusted ? 1 : 0)
                    || (a.hearing_impaired ? 1 : 0) - (b.hearing_impaired ? 1 : 0)
                    || (b.download_count || 0) - (a.download_count || 0))
                .slice(0, 6);
            online = rows.map((a, i) => ({
                key: 'os' + a.files[0].file_id, fileId: a.files[0].file_id, lang: a.language || c.lang,
                name: String(a.release || a.files[0].file_name || ('#' + (i + 1))).slice(0, 60), cues: null
            }));
            searched = true;
            if (!online.length) { if (!auto) toast(I18n.t('subs.none', { lang: c.lang.toUpperCase() })); return; }
            // automatisch: meest gedownloade meteen aanzetten; handmatig: ook, de rest staat in het menu
            await selectOnline(online[0].key, false);
        } catch (e) {
            if (!auto || cfg().key) toast(I18n.t('subs.failed', { error: e.message || String(e) }), 'error');
        } finally {
            searching = false;
        }
    }

    async function download(fileId) {
        const c = cfg();
        const auth = await login(c);
        const r = await fetch((auth.base || API) + '/download', { method: 'POST', headers: headers(c, auth.token), body: JSON.stringify({ file_id: fileId }) });
        const j = await r.json().catch(() => ({}));
        if (r.status === 401) { try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* weg */ } }
        if (!r.ok || !j.link) throw new Error(j.message || ('download ' + r.status));
        const f = await fetch(j.link);
        if (!f.ok) throw new Error('bestand ' + f.status);
        return f.text();
    }

    // ───────────────────────── SRT / VTT ─────────────────────────

    function ms(h, m, s, f) { return ((+h || 0) * 3600 + (+m) * 60 + (+s)) * 1000 + (+String(f || '0').padEnd(3, '0').slice(0, 3)); }

    /** SRT of WebVTT → [{start, end, text}] gesorteerd op start. */
    function parse(text) {
        const out = [];
        const blocks = String(text || '').replace(/^﻿/, '').replace(/\r/g, '').split(/\n{2,}/);
        const re = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/;
        blocks.forEach(b => {
            const lines = b.split('\n');
            const i = lines.findIndex(l => re.test(l));
            if (i < 0) return;
            const m = lines[i].match(re);
            const body = lines.slice(i + 1).join('\n')
                .replace(/\{\\[^}]*\}/g, '')            // ASS-tags in srt
                .replace(/<(?!\/?i>)[^>]+>/g, '')        // alleen <i> houden
                .trim();
            if (!body) return;
            out.push({ start: ms(m[1], m[2], m[3], m[4]), end: ms(m[5], m[6], m[7], m[8]), text: body });
        });
        return out.sort((a, b) => a.start - b.start);
    }

    // ───────────────────────── tekenen ─────────────────────────

    function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

    function show(text) {
        if (!overlay || text === lastText) return;
        lastText = text;
        if (!text) { overlay.classList.add('hidden'); overlay.innerHTML = ''; return; }
        overlay.innerHTML = '<span>' + esc(text).replace(/&lt;(\/?)i&gt;/g, '<$1i>').replace(/\n/g, '<br>') + '</span>';
        overlay.classList.remove('hidden');
    }

    function startTimer() {
        stopTimer();
        lastText = null;
        timer = setInterval(tick, 150);
    }
    function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

    function tick() {
        if (mode.kind !== 'online') { show(''); return; }
        const s = online.find(x => x.key === mode.key);
        if (!s || !s.cues) { show(''); return; }
        const t = Player.getPosition() - offsetMs;
        const c = s.cues;
        // binair zoeken: laatste cue met start <= t
        let lo = 0, hi = c.length - 1, k = -1;
        while (lo <= hi) { const mid = (lo + hi) >> 1; if (c[mid].start <= t) { k = mid; lo = mid + 1; } else hi = mid - 1; }
        let text = '';
        for (let j = k; j >= 0 && j > k - 3; j--) if (c[j].end > t) { text = c[j].text + (text ? '\n' + text : ''); }
        show(text);
    }

    return { init, onMedia, stop, menuItems, label, shortText, parse, hasAny: () => !!media || Player.getSubtitleTracks().length > 0 };
})();
