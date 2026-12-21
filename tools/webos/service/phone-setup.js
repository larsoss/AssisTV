'use strict';
/**
 * Local web page for setting up the own playlist from a phone (LG webOS build).
 * Plain Node (webOS 6 runs services on Node 8: no ?. / ??), no dependencies, testable without a TV:
 * tools/webos/phone-setup-test.js.
 *
 * Lives only while the TV shows the QR code: start() opens the server, stop() (or the time limit)
 * closes it. Every address carries a random token; without it the page answers 404.
 * The password is never sent back to the phone (the form shows "unchanged" instead).
 */
const http = require('http');
const os = require('os');
const crypto = require('crypto');

const PORTS = [8823, 8824, 8825, 8826];
const MAX_BODY = 16 * 1024;
const TTL_MS = 10 * 60 * 1000;

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** IPv4 of the TV on the home network (wlan0 / eth0), not 127.0.0.1. */
function lanAddress() {
    const ifs = os.networkInterfaces();
    const names = Object.keys(ifs).sort((a, b) => (/^(eth|wlan|en|wl)/.test(b) ? 1 : 0) - (/^(eth|wlan|en|wl)/.test(a) ? 1 : 0));
    for (const n of names) {
        for (const a of ifs[n] || []) {
            if ((a.family === 'IPv4' || a.family === 4) && !a.internal) return a.address;
        }
    }
    return '127.0.0.1';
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
 * opts: {labels, prefill: {type, name, url, user, epg, hasPass}, settings: [velden voor «alle instellingen»],
 *        onConfig(config | {settings: patch}), onStop(), log(), host?}
 * → Promise<{url, ip, port, stop()}>
 */
function start(opts) {
    opts = opts || {};
    const log = opts.log || function () {};
    const token = crypto.randomBytes(6).toString('hex');
    let prefill = Object.assign({}, opts.prefill || {});
    let fields = Array.isArray(opts.settings) ? opts.settings : [];
    let stopped = false;
    let timer = null;
    function armTimer() {
        if (stopped) return;
        clearTimeout(timer);
        timer = setTimeout(stop, opts.ttlMs || TTL_MS);
    }

    const server = http.createServer((req, res) => {
        const path = String(req.url || '').split('?')[0];
        const send = (code, html) => {
            res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
            res.end(html);
        };
        const base = '/s/' + token;
        const isMore = path === base + '/more';
        if (path !== base && !isMore) { send(404, 'Not found'); return; }
        // elke keer dat de telefoon iets doet: de pagina blijft weer de volle tijd open
        armTimer();
        const moreUrl = fields.length ? base + '/more' : '';
        if (req.method === 'GET') {
            send(200, isMore ? morePage(opts.labels, fields, null, false, base) : page(opts.labels, prefill, null, false, moreUrl));
            return;
        }
        if (req.method !== 'POST') { send(405, 'Method not allowed'); return; }
        let body = '';
        let tooBig = false;
        req.on('data', chunk => {
            body += chunk;
            if (body.length > MAX_BODY) { tooBig = true; req.destroy(); }
        });
        req.on('end', () => {
            if (tooBig) return;
            const f = parseForm(body);
            const L0 = Object.assign({}, DEFAULT_LABELS, opts.labels || {});
            if (isMore) {
                const patch = settingsPatch(fields, f);
                const langChanged = patch.language !== undefined && fields.some(x => x.key === 'language' && String(x.value) !== patch.language);
                // wat er nu op de tv staat (wachtwoorden: alleen "er is er een")
                fields = fields.map(x => {
                    if (patch[x.key] === undefined) return x;
                    return x.type === 'password' ? Object.assign({}, x, { hasValue: true }) : Object.assign({}, x, { value: patch[x.key] });
                });
                log('settings received (' + Object.keys(patch).join(',') + ')');
                try { if (opts.onConfig) opts.onConfig({ settings: patch }); } catch (e) { log('onConfig: ' + e.message); }
                send(200, morePage(opts.labels, fields, langChanged ? L0.langRestart : L0.moreSaved, false, base));
                return;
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
            const L = Object.assign({}, DEFAULT_LABELS, opts.labels || {});
            const keepPass = type === 'xtream' && !config.pass && prefill.hasPass;
            if (!/^https?:\/\/\S+$/i.test(config.url) || (type === 'xtream' && (!config.user || (!config.pass && !keepPass)))) {
                send(200, page(opts.labels, Object.assign({}, prefill, config, { hasPass: prefill.hasPass }), L.missing, true, moreUrl));
                return;
            }
            if (keepPass) config.keepPass = true;
            config.sub = sub;
            prefill = { type, name: config.name, url: config.url, user: config.user, epg: config.epg, groups: config.groups, hasPass: !!(config.pass || keepPass),
                subLang: sub.lang || prefill.subLang, osUser: sub.user, hasOsKey: !!(sub.key || prefill.hasOsKey), hasOsPass: !!(sub.pass || prefill.hasOsPass) };
            log('config received (' + type + ')');
            try { if (opts.onConfig) opts.onConfig(config); } catch (e) { log('onConfig: ' + e.message); }
            send(200, page(opts.labels, prefill, moreUrl ? L.saved2 : L.saved, false, moreUrl));
        });
    });

    function stop() {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        try { server.close(); } catch (e) { /* already closed */ }
        if (opts.onStop) opts.onStop();
    }

    return new Promise((resolve, reject) => {
        let i = 0;
        const tryPort = () => {
            const port = (opts.ports || PORTS)[i];
            if (port === undefined) { reject(new Error('no free port')); return; }
            server.once('error', err => {
                if (err.code === 'EADDRINUSE') { i++; tryPort(); } else reject(err);
            });
            server.listen(port, opts.host || '0.0.0.0', () => {
                server.removeAllListeners('error');
                server.on('error', e => log('server: ' + e.message));
                const ip = opts.ip || lanAddress();
                armTimer();
                log('listening on ' + ip + ':' + port);
                resolve({ url: 'http://' + ip + ':' + port + '/s/' + token, ip, port, token, stop });
            });
        };
        tryPort();
    });
}

module.exports = { start, page, morePage, settingsPatch, parseForm, lanAddress };
