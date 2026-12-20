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
    expired: 'This page is no longer active: open "Set up with phone" on the TV again.'
};

function page(labels, prefill, message, isError) {
    const L = Object.assign({}, DEFAULT_LABELS, labels || {});
    const p = prefill || {};
    const type = p.type === 'xtream' ? 'xtream' : 'm3u';
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>' + esc(L.title) + '</title><style>' +
        'body{font-family:system-ui,-apple-system,sans-serif;background:#111;color:#eee;margin:0;padding:20px;max-width:520px}' +
        'h1{font-size:22px;margin:0 0 6px}p{color:#aaa;margin:0 0 18px}label{display:block;margin:14px 0 6px;font-size:14px;color:#ccc}' +
        'input[type=text],input[type=url],input[type=password]{width:100%;box-sizing:border-box;padding:12px;font-size:16px;border-radius:10px;border:1px solid #333;background:#1d1d1d;color:#fff}' +
        '.seg{display:flex;gap:8px}.seg label{flex:1;margin:0;padding:12px;text-align:center;border:1px solid #333;border-radius:10px;background:#1d1d1d;color:#eee;font-size:15px}' +
        '.seg input{display:none}.seg input:checked+span{color:#fff;font-weight:600}.seg label:has(input:checked){background:#1b4fa0;border-color:#2d6fd6}' +
        'button{margin-top:22px;width:100%;padding:14px;font-size:17px;border:0;border-radius:12px;background:#2d6fd6;color:#fff}' +
        '.msg{padding:12px;border-radius:10px;margin:0 0 16px;background:#173b1f;color:#bfe8c6}.msg.err{background:#4a1919;color:#f2c0c0}' +
        '.x{display:none}body.xtream .x{display:block}body.xtream .m{display:none}' +
        'h2{font-size:18px;margin:28px 0 2px;padding-top:18px;border-top:1px solid #2a2a2a}.hint{font-size:13px;color:#888;margin:4px 0 0}' +
        '</style></head><body class="' + type + '">' +
        '<h1>' + esc(L.title) + '</h1><p>' + esc(L.intro) + '</p>' +
        (message ? '<div class="msg' + (isError ? ' err' : '') + '">' + esc(message) + '</div>' : '') +
        '<form method="post" autocomplete="off">' +
        '<label>' + esc(L.type) + '</label><div class="seg">' +
        '<label><input type="radio" name="type" value="m3u"' + (type === 'm3u' ? ' checked' : '') + ' onchange="document.body.className=this.value"><span>' + esc(L.m3u) + '</span></label>' +
        '<label><input type="radio" name="type" value="xtream"' + (type === 'xtream' ? ' checked' : '') + ' onchange="document.body.className=this.value"><span>' + esc(L.xtream) + '</span></label>' +
        '</div>' +
        '<label>' + esc(L.name) + '</label><input type="text" name="name" value="' + esc(p.name) + '">' +
        '<label><span class="m">' + esc(L.url) + '</span><span class="x">' + esc(L.server) + '</span></label>' +
        '<input type="url" name="url" inputmode="url" autocapitalize="off" spellcheck="false" value="' + esc(p.url) + '">' +
        '<div class="x"><label>' + esc(L.user) + '</label><input type="text" name="user" autocapitalize="off" spellcheck="false" value="' + esc(p.user) + '">' +
        '<label>' + esc(L.pass) + '</label><input type="password" name="pass" placeholder="' + (p.hasPass ? esc(L.passKeep) : '') + '"></div>' +
        '<label>' + esc(L.groups) + '</label><input type="text" name="groups" autocapitalize="off" spellcheck="false" value="' + esc(p.groups) + '">' +
        '<label>' + esc(L.epg) + '</label><input type="url" name="epg" inputmode="url" autocapitalize="off" spellcheck="false" value="' + esc(p.epg) + '">' +
        '<h2>' + esc(L.subs) + '</h2><p class="hint">' + esc(L.osHelp) + '</p>' +
        '<label>' + esc(L.subLang) + '</label><input type="text" name="subLang" autocapitalize="off" spellcheck="false" value="' + esc(p.subLang || 'nl') + '">' +
        '<label>' + esc(L.osKey) + '</label><input type="text" name="osKey" autocapitalize="off" spellcheck="false" placeholder="' + (p.hasOsKey ? esc(L.passKeep) : '') + '">' +
        '<label>' + esc(L.osUser) + '</label><input type="text" name="osUser" autocapitalize="off" spellcheck="false" value="' + esc(p.osUser) + '">' +
        '<label>' + esc(L.osPass) + '</label><input type="password" name="osPass" placeholder="' + (p.hasOsPass ? esc(L.passKeep) : '') + '">' +
        '<button type="submit">' + esc(L.save) + '</button></form></body></html>';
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
 * opts: {labels, prefill: {type, name, url, user, epg, hasPass}, onConfig(config), onStop(), log(), host?}
 * → Promise<{url, ip, port, stop()}>
 */
function start(opts) {
    opts = opts || {};
    const log = opts.log || function () {};
    const token = crypto.randomBytes(6).toString('hex');
    let prefill = Object.assign({}, opts.prefill || {});
    let stopped = false;
    let timer = null;

    const server = http.createServer((req, res) => {
        const path = String(req.url || '').split('?')[0];
        const send = (code, html) => {
            res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
            res.end(html);
        };
        if (path !== '/s/' + token) { send(404, 'Not found'); return; }
        if (req.method === 'GET') { send(200, page(opts.labels, prefill)); return; }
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
                send(200, page(opts.labels, Object.assign({}, prefill, config, { hasPass: prefill.hasPass }), L.missing, true));
                return;
            }
            if (keepPass) config.keepPass = true;
            config.sub = sub;
            prefill = { type, name: config.name, url: config.url, user: config.user, epg: config.epg, groups: config.groups, hasPass: !!(config.pass || keepPass),
                subLang: sub.lang || prefill.subLang, osUser: sub.user, hasOsKey: !!(sub.key || prefill.hasOsKey), hasOsPass: !!(sub.pass || prefill.hasOsPass) };
            log('config received (' + type + ')');
            try { if (opts.onConfig) opts.onConfig(config); } catch (e) { log('onConfig: ' + e.message); }
            send(200, page(opts.labels, prefill, L.saved, false));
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
                timer = setTimeout(stop, opts.ttlMs || TTL_MS);
                log('listening on ' + ip + ':' + port);
                resolve({ url: 'http://' + ip + ':' + port + '/s/' + token, ip, port, token, stop });
            });
        };
        tryPort();
    });
}

module.exports = { start, page, parseForm, lanAddress };
