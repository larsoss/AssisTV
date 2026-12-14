// Built-in movie sources m3u and xtream (ha-addon/epg_builder/shared/vod-sources/) against a local fake
// provider, run inside the real add-on sandbox (sandbox.js / plugin-host.js). No TV, no internet.
//   node tools/iptv-sources-test.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createSandbox } = require('../ha-addon/epg_builder/sandbox.js');
const { VodSources } = require('../js/vod-sources.js');
const { parseM3U } = require('../js/m3u-parser.js');

let ok = 0, bad = 0;
const check = (c, m) => { if (c) ok++; else { bad++; console.log('FAIL', m); } };

const M3U = [
    '#EXTM3U',
    '#EXTINF:-1 tvg-id="npo1" group-title="NL | Algemeen",NPO 1 HD',
    'http://127.0.0.1:PORT/live/u/p%3Bx/1.m3u8',
    '#EXTINF:-1 tvg-logo="http://img/dune.jpg" group-title="Films | Sci-Fi",NL - Dune (2021)',
    'http://127.0.0.1:PORT/movie/u/p%3Bx/55.mkv',
    '#EXTINF:-1 group-title="Films | Drama",Oppenheimer [2023]',
    'http://127.0.0.1:PORT/movie/u/p%3Bx/56.mp4',
    '#EXTINF:-1 tvg-logo="http://img/bb.jpg" group-title="Series | Drama",Breaking Bad S01 E02',
    'http://127.0.0.1:PORT/series/u/p%3Bx/701.mkv',
    '#EXTINF:-1 group-title="Series | Drama",Breaking Bad S01E01 Pilot',
    'http://127.0.0.1:PORT/series/u/p%3Bx/700.mkv',
    '#EXTINF:-1 group-title="Series | Drama",Breaking Bad S02E01 Seven Thirty-Seven',
    'http://127.0.0.1:PORT/series/u/p%3Bx/710.mkv',
    '#EXTINF:-1,Home video.mp4',
    'http://nas.local/videos/home.mp4',
    ''
].join('\r\n');

const USER = 'lars', PASS = 'p;a]ss';
const XT = {
    get_vod_categories: [{ category_id: '1', category_name: 'Sci-Fi' }, { category_id: '2', category_name: 'Drama' }],
    get_series_categories: [{ category_id: '9', category_name: 'Drama series' }],
    get_vod_streams: [
        { stream_id: 55, name: 'NL - Dune (2021)', stream_icon: 'http://img/dune.jpg', category_id: '1', container_extension: 'mkv', rating: '8.1', added: '1700000000' },
        { stream_id: 56, name: 'Oppenheimer', year: '2023', category_id: '2', container_extension: 'mp4', added: '1710000000' }
    ],
    get_series: [{ series_id: 7, name: 'Breaking Bad (2008)', cover: 'http://img/bb.jpg', category_id: '9', plot: 'Chemistry teacher' }],
    get_vod_info: { info: { plot: 'Desert planet', duration_secs: 9300, genre: 'Sci-Fi, Adventure' }, movie_data: { stream_id: 55, container_extension: 'mkv' } },
    get_series_info: { info: { plot: 'Chemistry teacher' }, episodes: {
        '2': [{ id: '710', episode_num: 1, season: 2, title: 'Breaking Bad - S02E01 - Seven Thirty-Seven', container_extension: 'mkv' }],
        '1': [{ id: '701', episode_num: 2, title: 'Cat\'s in the Bag', container_extension: 'mkv' },
            { id: '700', episode_num: 1, title: 'Pilot', container_extension: 'mp4' }]
    } }
};

const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/list.m3u') {
        res.writeHead(200, { 'Content-Type': 'audio/x-mpegurl' });
        return res.end(M3U.replace(/PORT/g, srv.address().port));
    }
    if (u.pathname === '/player_api.php') {
        if (u.searchParams.get('username') !== USER || u.searchParams.get('password') !== PASS) {
            res.writeHead(200); return res.end(JSON.stringify({ user_info: { auth: 0 } }));
        }
        const a = u.searchParams.get('action');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(XT[a] || { user_info: { auth: 1 } }));
    }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    // TV copy (js/vod-sources, for the own playlist without HA) and add-on copy must be the same file
    ['m3u', 'xtream'].forEach(t => check(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'vod-sources', t + '.js'), 'utf8') ===
        fs.readFileSync(path.join(__dirname, '..', 'ha-addon', 'epg_builder', 'shared', 'vod-sources', t + '.js'), 'utf8'),
        t + '.js: js/vod-sources and ha-addon/epg_builder/shared/vod-sources differ'));
    const sandbox = createSandbox({ log: () => {} });
    const dir = path.join(__dirname, '..', 'ha-addon', 'epg_builder', 'shared', 'vod-sources');
    const loaded = await sandbox.load(['m3u', 'xtream'].map(type => ({ type, code: fs.readFileSync(path.join(dir, type + '.js'), 'utf8') })));
    check(loaded.m3u && loaded.m3u.ok && loaded.xtream && loaded.xtream.ok, 'both plugins load in the sandbox ' + JSON.stringify(loaded));
    try {
        // ───── live list: VOD entries are not channels
        const live = parseM3U(M3U.replace(/PORT/g, port)).map(c => c.name);
        check(live.length === 1 && live[0] === 'NPO 1 HD', 'channel list without movies/series ' + JSON.stringify(live));

        // ───── m3u
        const m = sandbox.client(VodSources.makeUrl('m3u', `http://127.0.0.1:${port}/list.m3u`, {}), 'm3u');
        const root = await m.root();
        const titles = root.categories.map(c => c.title);
        check(titles[0] === 'Movies' && titles[1] === 'Series', 'm3u root rows ' + JSON.stringify(titles));
        check(titles.indexOf('Films | Sci-Fi') >= 0 && titles.indexOf('Series | Drama') >= 0, 'm3u group rows');
        let p = await m.page(root.categories[0].request);
        check(p.count === 3, 'm3u movies (2 + home video) ' + p.count);
        const dune = p.items.find(i => i.title === 'Dune');
        check(dune && dune.year === 2021 && dune.poster === 'http://img/dune.jpg', 'm3u title cleaned, year, poster ' + JSON.stringify(dune));
        check(p.items.some(i => i.title === 'Oppenheimer' && i.year === 2023), 'year in [brackets]');
        let d = await m.details(dune);
        check(/\/movie\/u\/p%3Bx\/55\.mkv$/.test(d.streams[0].url), 'm3u movie stream url');
        p = await m.page(await m.searchRequest(root, 'breaking'));
        check(p.count === 1 && p.items[0].type === 'multistream', 'm3u search finds the series');
        d = await m.details(p.items[0]);
        check(d.episodes.length === 3 && d.episodes[0].title === 'S01E01 · Pilot' && d.episodes[2].title.indexOf('S02E01') === 0,
            'm3u episodes sorted ' + JSON.stringify(d.episodes.map(e => e.title)));
        const ep = await m.details(d.episodes[1]);
        check(/\/series\/u\/p%3Bx\/701\.mkv$/.test(ep.streams[0].url) && ep.item.poster === 'http://img/bb.jpg', 'm3u episode stream + series poster');
        const again = await m.details(m.itemById ? await m.itemById(dune.fid) : dune);
        check(/55\.mkv$/.test(again.streams[0].url), 'm3u itemById round trip');
        p = await m.page(await m.filterRequest([{ kind: 'series' }]));
        check(p.count === 1, 'm3u filter type=series');

        // ───── xtream (password with ; and ] goes through URL-encoded, like the add-on does)
        const x = sandbox.client(VodSources.makeUrl('xtream', `http://127.0.0.1:${port}/`, { username: encodeURIComponent(USER), password: encodeURIComponent(PASS) }), 'xtream');
        const xr = await x.root();
        check(xr.categories.length === 2 + 2 + 1 && xr.categories[2].title === 'Sci-Fi', 'xtream root rows ' + JSON.stringify(xr.categories.map(c => c.title)));
        p = await x.page(xr.categories[0].request);
        check(p.count === 2 && p.items[0].title === 'Oppenheimer', 'xtream new movies, newest first');
        p = await x.page(xr.categories[2].request);
        check(p.count === 1 && p.items[0].title === 'Dune' && p.items[0].year === 2021, 'xtream category + cleaned title');
        d = await x.details(p.items[0]);
        check(d.item.description === 'Desert planet' && d.item.duration === 155 && d.item.rating === 8.1, 'xtream movie info');
        check(d.streams[0].url === `http://127.0.0.1:${port}/movie/lars/p%3Ba%5Dss/55.mkv`, 'xtream movie url ' + d.streams[0].url);
        p = await x.page(x.searchRequest ? await x.searchRequest(xr, 'Breaking') : { text: 'Breaking', page: 1 });
        check(p.count === 1 && p.items[0].year === 2008, 'xtream search series');
        d = await x.details(p.items[0]);
        check(d.episodes.map(e => e.title).join('|') === 'S01E01 · Pilot|S01E02 · Cat\'s in the Bag|S02E01 · Seven Thirty-Seven',
            'xtream episodes ' + JSON.stringify(d.episodes.map(e => e.title)));
        const e1 = await x.details(d.episodes[0]);
        check(e1.streams[0].url === `http://127.0.0.1:${port}/series/lars/p%3Ba%5Dss/700.mp4`, 'xtream episode url ' + e1.streams[0].url);

        // category filter (groups): whole words, movies and series
        const xg = sandbox.client(VodSources.makeUrl('xtream', `http://127.0.0.1:${port}`, { username: encodeURIComponent(USER), password: encodeURIComponent(PASS), groups: encodeURIComponent('drama') }), 'xtream');
        const xgr = await xg.root();
        check(xgr.categories.map(c => c.title).join('|') === 'New movies|New series|Drama|Drama series', 'xtream groups: only matching categories ' + JSON.stringify(xgr.categories.map(c => c.title)));
        p = await xg.page({ kind: 'movie', page: 1 });
        check(p.count === 1 && p.items[0].title === 'Oppenheimer', 'xtream groups: only movies of those categories');
        const mg = sandbox.client(VodSources.makeUrl('m3u', `http://127.0.0.1:${port}/list.m3u`, { groups: encodeURIComponent('Drama') }), 'm3u');
        p = await mg.page({ page: 1 });
        check(p.items.map(i => i.title).sort().join('|') === 'Breaking Bad|Oppenheimer', 'm3u groups: only Drama groups ' + JSON.stringify(p.items.map(i => i.title)));

        const wrong = sandbox.client(VodSources.makeUrl('xtream', `http://127.0.0.1:${port}`, { username: 'lars', password: 'nope' }), 'xtream');
        let err = '';
        try { await wrong.page({ kind: 'movie', page: 1 }); } catch (e) { err = e.message; }
        check(/login refused/.test(err), 'xtream wrong password → clear error ' + err);
    } catch (e) {
        bad++; console.log('FAIL exception', e.stack || e);
    } finally {
        sandbox.stop();
        srv.close();
    }
    console.log(`${ok} ok, ${bad} failed`);
    process.exit(bad ? 1 : 0);
})();
