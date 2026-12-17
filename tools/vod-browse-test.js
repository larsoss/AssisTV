// vod.browse (add-on): a row answers within ~1.2 s even when posters are slow (pending, card retries);
// the same row again comes from the cache. node tools/vod-browse-test.js
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { createVod } = require('../ha-addon/epg_builder/vod.js');
let pageCalls = 0;
const srv = http.createServer((req, res) => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); res.end('x'); }, 5000));
srv.listen(0, async () => {
    const port = srv.address().port;
    const items = Array.from({ length: 30 }, (_, n) => ({ type: 'stream', fid: 'm' + n, title: 'Film ' + n, poster: `http://127.0.0.1:${port}/p${n}.jpg` }));
    const client = { sourceType: 'xtream', async root() { return { categories: [{ title: 'New', request: { kind: 'movie', sort: 'new' } }], filters: [] }; },
        async page() { pageCalls++; return { items, count: 30, nextRequest: null }; } };
    const www = fs.mkdtempSync(path.join(os.tmpdir(), 'vodb-'));
    const vod = createVod({ getSourceUrls: () => ['xtream::http://demo.example'], clientFor: () => client, wwwDir: www, log: () => {}, tmdb: null, kp: null });
    let ok = true;
    const check = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); ok = ok && c; };
    let t = Date.now();
    const r1 = await vod.browse({ request: { kind: 'movie', sort: 'new' }, limit: 30 });
    const ms1 = Date.now() - t;
    check(ms1 < 2000, `slow posters: row answered in ${ms1} ms`);
    check(r1.items.length === 30 && r1.items.every(i => i.posterPending && /\/local\/tizen-iptv\/posters\//.test(i.poster)), 'pending posters with local path');
    t = Date.now();
    await vod.browse({ request: { kind: 'movie', sort: 'new' }, limit: 30 });
    check(pageCalls === 1, 'second open of the row comes from the cache (page called once)');
    srv.close(); fs.rmSync(www, { recursive: true, force: true });
    process.exit(ok ? 0 : 1);
});
