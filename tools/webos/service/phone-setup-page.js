'use strict';
/**
 * Phone setup page: HTML and form handling without Node dependencies.
 * Used by the TV service (phone-setup.js, local network) and by the website relay (site/src, ultimateiptvapp.com/s/…).
 */
function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const DEFAULT_LABELS = {
    title: 'Ultimate IPTV — playlist',
    intro: 'Fill in your playlist; the TV loads it straight away.',
    type: 'Type', m3u: 'M3U link', xtream: 'Xtream Codes',
    name: 'Name', url: 'M3U link', server: 'Server (http://host:port)',
    user: 'User name', pass: 'Password', passKeep: 'unchanged — leave empty',
    epg: 'TV guide (XMLTV) link — optional', groups: 'Only groups with (e.g. NL, BE) — optional', save: 'Send to TV',
    saved: 'Sent to the TV. You can close this page.', missing: 'Fill in the required fields.',
    subs: 'Subtitles (OpenSubtitles.com) — optional', subLang: 'Language (e.g. nl, en)', osKey: 'API key',
    osUser: 'User name', osPass: 'Password', osHelp: 'Free account and API key: opensubtitles.com → profile → API consumers.',
    expired: 'This page is no longer active: open "Set up with phone" on the TV again.',
    saved2: 'Saved — the TV is loading your playlist.',
    moreLink: 'Continue to all settings →', backLink: '← Playlist',
    more: 'All settings', moreIntro: 'Change anything here; the TV applies it straight away.',
    moreSave: 'Save on TV', moreSaved: 'Saved on the TV.',
    langRestart: 'The language changed: the TV restarts the app. Open "Set up with phone" again for more.'
};

// zelfde look als de app: warm donker, oranje accent (css/theme.css)
const CSS = 'body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:22px;max-width:540px;color:#f6f1ec;' +
    'background:radial-gradient(ellipse 600px 400px at 90% 0%,rgba(255,154,77,.28),rgba(0,0,0,0) 70%),linear-gradient(180deg,#1f1a17,#0b0908);background-attachment:fixed;min-height:100vh}' +
    'h1{font-size:24px;margin:0 0 6px}p{color:#b9aea4;margin:0 0 18px}label{display:block;margin:14px 0 6px;font-size:14px;color:#d9cfc6}' +
    'input[type=text],input[type=url],input[type=password],select{width:100%;box-sizing:border-box;padding:13px;font-size:16px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:#fff;-webkit-appearance:none;appearance:none}' +
    'select{padding-right:42px;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2714%27 height=%279%27%3E%3Cpath d=%27M1 1l6 6 6-6%27 fill=%27none%27 stroke=%27%23ff9a4d%27 stroke-width=%272%27/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 16px center}' +
    'input:focus,select:focus{outline:none;border-color:#ff9a4d;background:rgba(255,154,77,.10)}select option{color:#000}' +
    '.seg{display:flex;gap:8px}.seg label{flex:1;margin:0;padding:13px;text-align:center;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:rgba(255,255,255,.06);color:#f6f1ec;font-size:15px}' +
    '.seg input{display:none}.seg label.on{background:rgba(255,154,77,.25);border-color:#ff9a4d;color:#fff;font-weight:600}' +
    'button,.btn{display:block;box-sizing:border-box;margin-top:22px;width:100%;padding:15px;font-size:17px;font-weight:700;border:0;border-radius:14px;background:#ff9a4d;color:#1a0f08;text-align:center;text-decoration:none}' +
    '.btn.ghost{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);color:#f6f1ec;font-weight:600}' +
    '.msg{padding:13px;border-radius:12px;margin:0 0 16px;background:rgba(63,174,140,.18);border:1px solid rgba(63,174,140,.45);color:#cdeee2}.msg.err{background:rgba(198,40,40,.2);border-color:rgba(229,115,115,.5);color:#f5c6c6}' +
    '.msg .btn{margin-top:12px}.top{font-size:15px;color:#ff9a4d;text-decoration:none;display:inline-block;margin-bottom:14px}' +
    '.x{display:none}body.xtream .x{display:block}body.xtream .m{display:none}' +
    'h2{font-size:18px;margin:28px 0 2px;padding-top:18px;border-top:1px solid rgba(255,255,255,.10);color:#ff9a4d}.hint{font-size:13px;color:#9d9188;margin:4px 0 0}';
// type-knoppen: geselecteerde oranje (zonder :has(), werkt ook in oudere browsers)
const SEG_JS = '<script>function seg(v){document.body.className=v;var l=document.querySelectorAll(".seg label");' +
    'for(var i=0;i<l.length;i++)l[i].className=l[i].querySelector("input").checked?"on":"";}</script>';

function page(labels, prefill, message, isError, moreUrl) {
    const L = Object.assign({}, DEFAULT_LABELS, labels || {});
    const p = prefill || {};
    const type = p.type === 'xtream' ? 'xtream' : 'm3u';
    // na opslaan: niet "sluit deze pagina", maar door naar alle instellingen
    const more = moreUrl ? '<a class="btn" href="' + esc(moreUrl) + '">' + esc(L.moreLink) + '</a>' : '';
    const segBtn = (v, text) => '<label' + (type === v ? ' class="on"' : '') + '><input type="radio" name="type" value="' + v + '"' +
        (type === v ? ' checked' : '') + ' onchange="seg(this.value)"><span>' + esc(text) + '</span></label>';
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#1f1a17">' +
        '<title>' + esc(L.title) + '</title><style>' + CSS + '</style>' + SEG_JS + '</head><body class="' + type + '">' +
        '<h1>' + esc(L.title) + '</h1><p>' + esc(L.intro) + '</p>' +
        (message ? '<div class="msg' + (isError ? ' err' : '') + '">' + esc(message) + (isError ? '' : more) + '</div>' : '') +
        '<form method="post" autocomplete="off">' +
        '<label>' + esc(L.type) + '</label><div class="seg">' + segBtn('m3u', L.m3u) + segBtn('xtream', L.xtream) + '</div>' +
        '<label>' + esc(L.name) + '</label><input type="text" name="name" autocomplete="off" value="' + esc(p.name) + '">' +
        '<label><span class="m">' + esc(L.url) + '</span><span class="x">' + esc(L.server) + '</span></label>' +
        '<input type="url" name="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(p.url) + '">' +
        '<div class="x"><label>' + esc(L.user) + '</label><input type="text" name="user" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(p.user) + '">' +
        '<label>' + esc(L.pass) + '</label><input type="password" name="pass" autocomplete="new-password" placeholder="' + (p.hasPass ? esc(L.passKeep) : '') + '"></div>' +
        '<label>' + esc(L.groups) + '</label><input type="text" name="groups" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(p.groups) + '">' +
        '<label>' + esc(L.epg) + '</label><input type="url" name="epg" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(p.epg) + '">' +
        '<h2>' + esc(L.subs) + '</h2><p class="hint">' + esc(L.osHelp) + '</p>' +
        '<label>' + esc(L.subLang) + '</label><input type="text" name="subLang" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(p.subLang || 'nl') + '">' +
        '<label>' + esc(L.osKey) + '</label><input type="text" name="osKey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' + (p.hasOsKey ? esc(L.passKeep) : '') + '">' +
        // geen "username"/"password"-paar voor de browser: anders vult iOS hier een opgeslagen login in
        '<label>' + esc(L.osUser) + '</label><input type="text" name="osUser" autocomplete="off" data-lpignore="true" autocapitalize="off" spellcheck="false" value="' + esc(p.osUser) + '">' +
        '<label>' + esc(L.osPass) + '</label><input type="password" name="osPass" autocomplete="new-password" placeholder="' + (p.hasOsPass ? esc(L.passKeep) : '') + '">' +
        '<button type="submit">' + esc(L.save) + '</button></form>' +
        (moreUrl ? '<a class="btn ghost" href="' + esc(moreUrl) + '">' + esc(L.moreLink) + '</a>' : '') +
        '</body></html>';
}

/**
 * Tweede pagina: alle overige instellingen van de tv (SettingsUI.phoneFields in de app):
 * [{key, label, section, type: 'choice'|'text'|'password', options: [{value,label}], value, hasValue}].
 * Wachtwoorden gaan niet naar de telefoon — leeg laten = ongewijzigd.
 */
function morePage(labels, fields, message, isError, backUrl) {
    const L = Object.assign({}, DEFAULT_LABELS, labels || {});
    let body = '';
    let section = null;
    (fields || []).forEach(f => {
        if (f.section && f.section !== section) { section = f.section; body += '<h2>' + esc(section) + '</h2>'; }
        body += '<label>' + esc(f.label) + '</label>';
        if (f.type === 'choice') {
            body += '<select name="' + esc(f.key) + '">' + (f.options || []).map(o =>
                '<option value="' + esc(o.value) + '"' + (String(o.value) === String(f.value) ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('') + '</select>';
        } else if (f.type === 'password') {
            body += '<input type="password" name="' + esc(f.key) + '" autocomplete="new-password" placeholder="' + (f.hasValue ? esc(L.passKeep) : '') + '">';
        } else {
            body += '<input type="text" name="' + esc(f.key) + '" autocomplete="off" data-lpignore="true" autocapitalize="off" spellcheck="false" value="' + esc(f.value) + '">';
        }
    });
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#1f1a17">' +
        '<title>' + esc(L.more) + '</title><style>' + CSS + '</style></head><body>' +
        (backUrl ? '<a class="top" href="' + esc(backUrl) + '">' + esc(L.backLink) + '</a>' : '') +
        '<h1>' + esc(L.more) + '</h1><p>' + esc(L.moreIntro) + '</p>' +
        (message ? '<div class="msg' + (isError ? ' err' : '') + '">' + esc(message) + '</div>' : '') +
        '<form method="post" autocomplete="off">' + body + '<button type="submit">' + esc(L.moreSave) + '</button></form></body></html>';
}

/** Ingevulde instellingen → patch: alleen bekende sleutels, keuzes alleen uit de lijst, leeg wachtwoord = ongewijzigd. */
function settingsPatch(fields, form) {
    const patch = {};
    (fields || []).forEach(f => {
        if (!Object.prototype.hasOwnProperty.call(form, f.key)) return;
        const v = String(form[f.key]);
        if (f.type === 'choice') {
            if ((f.options || []).some(o => String(o.value) === v)) patch[f.key] = v;
        } else if (f.type === 'password') {
            if (v) patch[f.key] = v.slice(0, 200);
        } else {
            patch[f.key] = v.trim().slice(0, 500);
        }
    });
    return patch;
}

function parseForm(body) {
    const out = {};
    String(body || '').split('&').forEach(pair => {
        if (!pair) return;
        const i = pair.indexOf('=');
        const k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, ' '));
        const v = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
        out[k] = v;
    });
    return out;
}


/**
 * One form sent by the phone. state: {labels, prefill, fields}; isMore: «All settings» page.
 * → {html, config (to the TV) or null, state (updated)}
 */
function handleForm(state, isMore, f, urls) {
    const labels = state.labels;
    let prefill = state.prefill || {};
    let fields = state.fields || [];
    const L = Object.assign({}, DEFAULT_LABELS, labels || {});
    const moreUrl = fields.length ? urls.more : '';
    if (isMore) {
        const patch = settingsPatch(fields, f);
        const langChanged = patch.language !== undefined && fields.some(x => x.key === 'language' && String(x.value) !== patch.language);
        fields = fields.map(x => {
            if (patch[x.key] === undefined) return x;
            return x.type === 'password' ? Object.assign({}, x, { hasValue: true }) : Object.assign({}, x, { value: patch[x.key] });
        });
        return { html: morePage(labels, fields, langChanged ? L.langRestart : L.moreSaved, false, urls.base),
            config: { settings: patch }, state: { labels, prefill, fields } };
    }
    const type = f.type === 'xtream' ? 'xtream' : 'm3u';
    const config = {
        type,
        name: String(f.name || '').trim().slice(0, 100),
        url: String(f.url || '').trim().slice(0, 2000),
        user: type === 'xtream' ? String(f.user || '').trim().slice(0, 200) : '',
        pass: type === 'xtream' ? String(f.pass || '').slice(0, 200) : '',
        epg: String(f.epg || '').trim().slice(0, 2000),
        groups: String(f.groups || '').trim().slice(0, 300)
    };
    // ondertitels: sleutel en wachtwoord gaan niet terug naar de telefoon — leeg = ongewijzigd
    const sub = {
        lang: String(f.subLang || '').trim().toLowerCase().slice(0, 10),
        key: String(f.osKey || '').trim().slice(0, 200),
        user: String(f.osUser || '').trim().slice(0, 200),
        pass: String(f.osPass || '').slice(0, 200)
    };
    const keepPass = type === 'xtream' && !config.pass && prefill.hasPass;
    if (!/^https?:\/\/\S+$/i.test(config.url) || (type === 'xtream' && (!config.user || (!config.pass && !keepPass)))) {
        return { html: page(labels, Object.assign({}, prefill, config, { hasPass: prefill.hasPass }), L.missing, true, moreUrl),
            config: null, state: { labels, prefill, fields } };
    }
    if (keepPass) config.keepPass = true;
    config.sub = sub;
    prefill = { type, name: config.name, url: config.url, user: config.user, epg: config.epg, groups: config.groups, hasPass: !!(config.pass || keepPass),
        subLang: sub.lang || prefill.subLang, osUser: sub.user, hasOsKey: !!(sub.key || prefill.hasOsKey), hasOsPass: !!(sub.pass || prefill.hasOsPass) };
    return { html: page(labels, prefill, moreUrl ? L.saved2 : L.saved, false, moreUrl), config, state: { labels, prefill, fields } };
}

module.exports = { DEFAULT_LABELS, page, morePage, settingsPatch, parseForm, handleForm, esc };
