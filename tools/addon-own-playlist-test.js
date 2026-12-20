// Add-on end to end, without HA and without a TV: starts server.js against a fake Xtream provider, pairs a
// "webOS TV", hands over its own playlist (an Xtream link pasted as M3U, group filter) and checks the build:
// live channels via player_api (the huge get.php never fetched), only the chosen groups, guide only for them,
// the TV's VOD source, shared_from in /playlists.json.
//   node tools/addon-own-playlist-test.js
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

let ok = 0, bad = 0;
const check = (c, m) => { if (c) ok++; else { bad++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const hits = [];
const now = Date.now();
const xt = (h) => new Date(now + h * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
const XT = {
    get_live_categories: [{ category_id: '1', category_name: 'NL | DELTA' }, { category_id: '2', category_name: 'FI | FINLAND' }, { category_id: '3', category_name: 'NEDERLAND' }],
    get_live_streams: [
        { num: 3, name: 'RTL 4', stream_id: 12, epg_channel_id: 'rtl4.nl', category_id: '1' },
        { num: 1, name: 'NPO 1', stream_id: 11, epg_channel_id: 'npo1.nl', category_id: '1' },
        { num: 2, name: 'Yle TV1', stream_id: 21, epg_channel_id: 'yle1.fi', category_id: '2' },
        { num: 4, name: 'SBS 6', stream_id: 31, epg_channel_id: 'sbs6.nl', category_id: '3' }
    ],
    get_vod_categories: [{ category_id: '5', category_name: 'Films' }], get_series_categories: [],
    get_vod_streams: [{ stream_id: 55, name: 'NL - Dune (2021)', category_id: '5', container_extension: 'mkv', added: '1' }],
    get_series: []
};
const provider = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    hits.push(u.pathname + (u.searchParams.get('action') ? '?' + u.searchParams.get('action') : ''));
    if (u.pathname === '/get.php') { res.writeHead(500); return res.end(); }
    if (u.pathname === '/xmltv.php') {
        res.writeHead(200, { 'Content-Type': 'application/xml' });
        return res.end(`<?xml version="1.0"?><tv><channel id="npo1.nl"><display-name>NPO 1</display-name></channel>` +
            `<channel id="yle1.fi"><display-name>Yle TV1</display-name></channel>` +
            `<programme start="${xt(-1)}" stop="${xt(1)}" channel="npo1.nl"><title>Journaal</title></programme>` +
            `<programme start="${xt(-1)}" stop="${xt(1)}" channel="yle1.fi"><title>Uutiset</title></programme></tv>`);
    }
    if (u.pathname === '/player_api.php') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(XT[u.searchParams.get('action')] || { user_info: { auth: 1 } }));
    }
    res.writeHead(404); res.end();
});

function call(port, method, p, body, token) {
    return new Promise((resolve, reject) => {
        const data = body ? JSON.stringify(body) : null;
        const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: Object.assign(
            data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
            token ? { Authorization: 'Bearer ' + token } : {}) }, res => {
            let t = '';
            res.on('data', c => { t += c; });
            res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* html */ } resolve({ status: res.statusCode, json: j, text: t }); });
        });
        req.on('error', reject);
        if (data) req.write(data);
        req.end();
    });
}

(async () => {
    await new Promise(r => provider.listen(0, '127.0.0.1', r));
    const pport = provider.address().port;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ultimateiptv-addon-'));
    fs.writeFileSync(path.join(dir, 'options.json'), JSON.stringify({
        playlists: [], epg_urls: [], past_hours: 3, future_hours: 36, refresh_hours: 6, manual_map: [],
        mqtt_ws_port: 1884, language: 'en', tmdb_key: '', kinopoisk_key: ''
    }));
    const port = 18000 + Math.floor(Math.random() * 1000);
    const env = Object.assign({}, process.env, {
        OPTIONS_FILE: path.join(dir, 'options.json'), DATA_DIR: dir, PORT: String(port),
        PLUGINS_DIR: path.join(dir, 'plugins'), LEGACY_PLUGINS_DIR: path.join(dir, 'none'),
        PARENTAL_ANY_CLIENT: '1', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost'
    });
    const logs = [];
    const proc = spawn(process.execPath, [path.join(__dirname, '..', 'ha-addon', 'epg_builder', 'server.js')], { env });
    proc.stdout.on('data', d => logs.push(String(d)));
    proc.stderr.on('data', d => logs.push(String(d)));
    try {
        await sleep(2500);
        // pairing as a webOS TV
        let r = await call(port, 'POST', '/tvs/register', { duid: '', model: '65UP77006LB', platform: 'webos', installId: 'webos-test', pairing: 1 });
        check(r.status === 202 && r.json && r.json.pairing, 'pairing requested ' + r.status);
        const page = await call(port, 'GET', '/');
        const id = (/pairing\/([0-9a-f]+)\/accept/.exec(page.text) || [])[1];
        check(!!id, 'pairing shown on the add-on page');
        await call(port, 'POST', `/pairing/${id}/accept`);
        r = await call(port, 'POST', '/tvs/register', { duid: '', model: '65UP77006LB', platform: 'webos', installId: 'webos-test', pairing: 1 });
        const token = r.json && r.json.token;
        check(r.status === 200 && token && r.json.tv_id, 'paired, token received');
        const tvId = r.json.tv_id;

        r = await call(port, 'POST', '/own-playlist', { own: { type: 'm3u', name: 'Lijst' } }, 'wrong');
        check(r.status === 401, 'own playlist needs the TV token');

        const link = `http://127.0.0.1:${pport}/get.php?username=u&password=p%3Bw&type=m3u_plus&output=ts`;
        r = await call(port, 'POST', '/own-playlist', { own: { type: 'm3u', name: 'Lijst', url: link, user: '', pass: '', epg: link, groups: 'NL, nederland' } }, token);
        check(r.status === 200 && r.json.changed === true, 'own playlist accepted');
        r = await call(port, 'POST', '/own-playlist', { own: { type: 'm3u', name: 'Lijst', url: link, user: '', pass: '', epg: link, groups: 'NL, nederland' } }, token);
        check(r.json && r.json.changed === false, 'same playlist again: no rebuild');

        let pls = null;
        for (let i = 0; i < 40; i++) {
            await sleep(500);
            const p = await call(port, 'GET', '/playlists.json', null, token);
            pls = p.json && (p.json.playlists || p.json);
            if (Array.isArray(pls) && pls.some(x => x.kind === 'tv' && x.ready)) break;
        }
        const tv = (pls || []).find(x => x.kind === 'tv');
        const vod = (pls || []).find(x => x.kind === 'vod');
        check(tv && tv.name === 'Lijst' && tv.ready && tv.shared_from === tvId, 'built and marked shared_from ' + JSON.stringify(pls));
        check(vod && vod.shared_from === tvId && vod.src === 'xtream', 'movies through the xtream source');

        const b = await call(port, 'GET', `/playlists/${tv.id}.json`, null, token);
        const chans = (b.json && b.json.channels) || [];
        check(chans.map(c => c.name).join(',') === 'NPO 1,RTL 4,SBS 6', 'channels via API, groups NL + NEDERLAND, not FINLAND: ' + chans.map(c => c.name).join(','));
        check(chans[0] && /\/live\/u\/p%3Bw\/11\.m3u8$/.test(chans[0].url), 'live url (HLS) ' + (chans[0] && chans[0].url));
        check(!hits.some(h => h.indexOf('/get.php') === 0), 'the huge get.php list is never fetched ' + JSON.stringify(hits));
        check(hits.includes('/xmltv.php'), 'guide from xmltv.php');
        const epgText = JSON.stringify(b.json && (b.json.epg || b.json.programmes || b.json));
        check(epgText.indexOf('Journaal') >= 0 && epgText.indexOf('Uutiset') < 0, 'guide only for the playlist channels');

        r = await call(port, 'POST', '/own-playlist', { own: null }, token);
        check(r.json && r.json.changed === true, 'own playlist removed');
    } catch (e) {
        bad++; console.log('FAIL exception', e.stack || e);
    } finally {
        proc.kill();
        provider.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
    if (bad) console.log(logs.join('').split('\n').slice(-25).join('\n'));
    console.log(`${ok} ok, ${bad} failed`);
    process.exit(bad ? 1 : 0);
})();
