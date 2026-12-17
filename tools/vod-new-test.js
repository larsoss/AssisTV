// vod.newest / vod.categories (add-on): nieuwste titels per categorie, «laatste N dagen», nieuwste eerst.
// node tools/vod-new-test.js
const path = require('path');
const os = require('os');
const { createVod } = require('../ha-addon/epg_builder/vod.js');
const now = Math.floor(Date.now() / 1000);
const day = 86400;
const films = [
    { fid: 'm1', title: 'Oud', added: now - 30 * day, cat: '10', kind: 'movie' },
    { fid: 'm2', title: 'Nieuw A', added: now - 2 * day, cat: '10', kind: 'movie' },
    { fid: 'm3', title: 'Nieuw B', added: now - 1 * day, cat: '10', kind: 'movie' },
    { fid: 'm4', title: 'Andere cat', added: now - 1 * day, cat: '11', kind: 'movie' },
    { fid: 's1', title: 'Serie nieuw', added: now - 3 * day, cat: '20', kind: 'series' }
];
const client = {
    sourceType: 'xtream',
    async root() {
        return { categories: [], filters: [
            { title: 'Movie categories', items: [{ title: 'NL | Bioscoop', request: { kind: 'movie', cat: '10' } }, { title: 'NL | Actie', request: { kind: 'movie', cat: '11' } }, { title: 'NL | BIOSCOOP KIDS', request: { kind: 'movie', cat: '12' } }] },
            { title: 'Series categories', items: [{ title: 'NL | Series', request: { kind: 'series', cat: '20' } }] }
        ] };
    },
    async page(r) {
        const items = films.filter(f => f.kind === r.kind && (r.cat == null || f.cat === r.cat) && (!r.since || f.added >= r.since))
            .sort((a, b) => b.added - a.added)
            .map(f => ({ type: f.kind === 'series' ? 'multistream' : 'stream', fid: f.fid, title: f.title, added: f.added }));
        return { items, count: items.length, nextRequest: null };
    }
};
const vod = createVod({ getSourceUrls: () => ['xtream::http://demo.example'], clientFor: () => client, wwwDir: os.tmpdir(), log: () => {}, tmdb: null, kp: null });
let ok = true;
const check = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); ok = ok && c; };
(async () => {
    const cats = await vod.categories();
    check(cats.length === 4 && cats[0].name === 'NL | Bioscoop', 'categories() lists all source categories');
    let r = await vod.newest({ category: 'bioscoop', days: 7 });
    check(r.items && r.items.map(i => i.title).join(',') === 'Nieuw B,Nieuw A', 'Bioscoop, last 7 days, newest first: ' + JSON.stringify(r.items && r.items.map(i => i.title)));
    check(r.category === 'NL | Bioscoop', 'category name returned');
    r = await vod.newest({ category: 'Bioscoop', days: 0, limit: 10 });
    check(r.items.length === 3, 'days 0 = no date limit');
    r = await vod.newest({ kind: 'series', days: 7 });
    check(r.items.length === 1 && r.items[0].kind === 'series', 'series only');
    r = await vod.newest({ category: 'horror' });
    check(r.error === 'category_not_found' && r.categories.length === 4, 'unknown category → list of categories');
    r = await vod.newest({ days: 7, limit: 2 });
    check(r.items.length === 2 && r.items[0].added, 'limit and added date');
    process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FAIL', e); process.exit(1); });
