// Phone setup page of the webOS service (tools/webos/service/phone-setup.js), without a TV:
//   node tools/webos/phone-setup-test.js
'use strict';
const http = require('http');
const PhoneSetup = require('./service/phone-setup.js');

let ok = 0, bad = 0;
const check = (c, m) => { if (c) ok++; else { bad++; console.log('FAIL', m); } };

function req(url, method, body) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: method || 'GET',
            headers: body ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } : {} }, res => {
            let data = '';
            res.on('data', c => { data += c; });
            res.on('end', () => resolve({ status: res.statusCode, body: data }));
        });
        r.on('error', reject);
        if (body) r.write(body);
        r.end();
    });
}
const form = o => Object.keys(o).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(o[k])).join('&');

(async () => {
    const got = [];
    let stopped = 0;
    const page = await PhoneSetup.start({
        ip: '127.0.0.1', host: '127.0.0.1', ports: [18823, 18824],
        labels: { title: 'Ultimate IPTV — afspeellijst', save: 'Naar tv sturen' },
        prefill: { type: 'xtream', name: 'Oud', url: 'http://old:8080', user: 'lars', epg: '', hasPass: true },
        onConfig: c => got.push(c), onStop: () => stopped++
    });
    check(/^http:\/\/127\.0\.0\.1:18823\/s\/[0-9a-f]{12}$/.test(page.url), 'url with token ' + page.url);

    let r = await req(page.url.replace(/\/s\/.*/, '/s/wrongtoken'));
    check(r.status === 404, 'wrong token → 404');
    r = await req(page.url);
    check(r.status === 200 && r.body.indexOf('Ultimate IPTV — afspeellijst') >= 0 && r.body.indexOf('Naar tv sturen') >= 0, 'page with labels');
    check(r.body.indexOf('value="http://old:8080"') >= 0 && r.body.indexOf('class="xtream"') >= 0, 'prefilled, xtream selected');
    check(!/name="pass"[^>]*value=/.test(r.body), 'password never sent to the phone');

    r = await req(page.url, 'POST', form({ type: 'm3u', name: 'X', url: 'not a url' }));
    check(got.length === 0 && /class="msg err"/.test(r.body), 'invalid link rejected');

    r = await req(page.url, 'POST', form({ type: 'm3u', name: 'Mijn IPTV', url: 'http://prov.example/get.php?username=a&password=b&type=m3u_plus', user: 'ignored', epg: '' }));
    check(got.length === 1 && got[0].type === 'm3u' && got[0].url === 'http://prov.example/get.php?username=a&password=b&type=m3u_plus' && got[0].user === '',
        'm3u config with & in the link ' + JSON.stringify(got[0]));
    check(/class="msg"/.test(r.body), 'confirmation shown');

    r = await req(page.url, 'POST', form({ type: 'xtream', name: 'Prov', url: 'http://srv:8080', user: 'lars', pass: '' }));
    check(got.length === 1, 'xtream without password while none stored yet → rejected');

    r = await req(page.url, 'POST', form({ type: 'xtream', name: 'Prov', url: 'http://srv:8080', user: 'lars', pass: 'p&s=w ord' }));
    check(got.length === 2 && got[1].pass === 'p&s=w ord' && got[1].user === 'lars', 'xtream with special characters ' + JSON.stringify(got[1]));

    r = await req(page.url, 'POST', form({ type: 'xtream', name: 'Prov', url: 'http://srv:8080', user: 'lars', pass: '' }));
    check(got.length === 3 && got[2].keepPass === true && got[2].pass === '', 'empty password keeps the stored one');

    try { await req(page.url, 'POST', 'x='.padEnd(20000, 'a')); } catch (e) { /* connection cut on purpose */ }
    check(got.length === 3, 'oversized body ignored');

    page.stop();
    check(stopped === 1, 'stop → onStop');
    let closed = false;
    try { await req(page.url); } catch (e) { closed = true; }
    check(closed, 'server closed after stop');

    const short = await PhoneSetup.start({ ip: '127.0.0.1', host: '127.0.0.1', ports: [18825], ttlMs: 200, onStop: () => stopped++ });
    await new Promise(r2 => setTimeout(r2, 400));
    check(stopped === 2, 'time limit stops the page');
    short.stop();

    console.log(`${ok} ok, ${bad} failed`);
    process.exit(bad ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
