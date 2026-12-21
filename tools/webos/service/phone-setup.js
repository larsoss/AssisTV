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
const { page, morePage, settingsPatch, parseForm, handleForm } = require('./phone-setup-page.js');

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
            const r = handleForm({ labels: opts.labels, prefill, fields }, isMore, f, { base, more: base + '/more' });
            prefill = r.state.prefill; fields = r.state.fields;
            if (r.config) {
                log(r.config.settings ? 'settings received (' + Object.keys(r.config.settings).join(',') + ')' : 'config received (' + r.config.type + ')');
                try { if (opts.onConfig) opts.onConfig(r.config); } catch (e) { log('onConfig: ' + e.message); }
            }
            send(200, r.html);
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
