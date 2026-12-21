// MobLand op "gekeken" zetten via de echte route en controleren: elke aflevering afspelen, naar het einde
// spoelen, laten aflopen; daarna vinkjes op de kaarten en bij de serie. Vinkjes blijven staan (zo gevraagd).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const WS = global.WebSocket || require('ws');
const TV = '192.168.4.44';
const SHOTS = path.join(__dirname, 'shots-mobland');
fs.mkdirSync(SHOTS, { recursive: true });
let ws, id = 0; const pend = {}; const exceptions = [];
let pass = 0, fail = 0; const log = [];
const out = s => { console.log(s); log.push(s); };
const check = (c, m) => { c ? pass++ : fail++; out((c ? 'OK   ' : 'FAIL ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJson = url => new Promise((res, rej) => http.get(url, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej));
async function connect() {
    for (let i = 0; i < 30; i++) {
        try {
            const pg = (await getJson(`http://${TV}:9998/json`)).find(p => /ultimateiptv/.test(p.url) && p.webSocketDebuggerUrl);
            if (pg) {
                ws = new WS(pg.webSocketDebuggerUrl);
                await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
                ws.onmessage = ev => {
                    const m = JSON.parse(ev.data || ev);
                    if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; }
                    if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; exceptions.push(((d.exception && d.exception.description) || d.text || '').split('\n')[0]); }
                };
                await send('Runtime.enable');
                return;
            }
        } catch (e) { /* wachten */ }
        await sleep(1000);
    }
    throw new Error('app niet gevonden via CDP');
}
function send(method, params) {
    return new Promise((res, rej) => { const i = ++id; const t = setTimeout(() => { delete pend[i]; rej(new Error('timeout ' + method)); }, 20000);
        pend[i] = m => { clearTimeout(t); res(m.result); }; ws.send(JSON.stringify({ id: i, method, params })); });
}
async function ev(expr) {
    const r = await send('Runtime.evaluate', { expression: '(async () => { ' + expr + ' })()', awaitPromise: true, returnByValue: true });
    if (r && r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
    return r && r.result ? r.result.value : undefined;
}
const KEYS = { up: 38, down: 40, left: 37, right: 39, enter: 13, back: 461 };
async function key(n, w) { await ev(`const e = new KeyboardEvent('keydown', {bubbles: true}); Object.defineProperty(e, 'keyCode', {get: () => ${KEYS[n]}}); document.dispatchEvent(e);`); await sleep(w || 600); }
async function waitFor(expr, ms, step) { const end = Date.now() + (ms || 15000); while (Date.now() < end) { try { if (await ev('return !!(' + expr + ');')) return true; } catch (e) { /* bezig */ } await sleep(step || 500); } return false; }
async function shot(n) { try { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); fs.writeFileSync(path.join(SHOTS, n + '.jpg'), Buffer.from(r.data, 'base64')); } catch (e) { /* geen */ } }
// «speelt»: de speler onthoudt de laatste media ook na het stoppen — daarom ook kijken of het filmscherm weg is
const playing = `Player.isVod() && !VodUI.isOpen()`;
const detailsOpen = `!document.querySelector('.vod-details').classList.contains('hidden') && document.querySelector('.vod-episodes.cards')`;

(async () => {
    await connect();
    out('MobLand op gekeken — ' + new Date().toLocaleString('nl-NL'));
    const linked = await ev('return TraktSync.linked();');
    out('     Trakt ' + (linked ? 'gekoppeld: gekeken afleveringen gaan ook naar Trakt' : 'niet gekoppeld: vinkjes alleen op de tv (later koppelen stuurt ze alsnog)'));

    // naar Series en zoeken
    await ev(`if (typeof closeOverlays === 'function') closeOverlays(); if (Player.isVod() && !VodUI.isOpen()) leaveVodPlayback(); HomeUI.close(); VodUI.hide(); openMainMenu(); pickFromMainMenu('series'); return 1;`);
    check(await waitFor(`VodUI.getKind() === 'series' && document.querySelector('#vod-view .vod-tile')`, 30000), 'Series open');
    await ev('VodUI.search(); return 1;');
    await waitFor('VodUI.isEditing()', 10000);
    await ev(`const i = document.querySelector('.vod-search-input'); i.value = 'MobLand'; i.dispatchEvent(new Event('input', {bubbles: true})); return 1;`);
    await key('enter', 1500);
    check(await waitFor(`[...document.querySelectorAll('#vod-view .vod-tile-title')].some(t => /mob\\s*land/i.test(t.textContent))`, 30000), 'MobLand gevonden met zoeken');
    await shot('01-zoekresultaat');
    // focus op MobLand
    for (let i = 0; i < 30; i++) {
        const f = await ev(`const t = document.querySelector('#vod-view .vod-tile.focused .vod-tile-title'); return t ? t.textContent : '';`);
        if (/mob\s*land/i.test(f)) break;
        if (!f) await key('down', 500); else await key('right', 400);
    }
    const title = await ev(`return document.querySelector('#vod-view .vod-tile.focused .vod-tile-title').textContent;`);
    check(/mob\s*land/i.test(title), 'focus op ' + title);
    await key('enter', 2500);
    check(await waitFor(detailsOpen, 30000), 'MobLand-pagina met afleveringen');
    await sleep(2000);
    const info = await ev(`return { n: (document.querySelector('.vod-episodes-more') || {}).textContent || '', seasons: [...document.querySelectorAll('.vod-season')].map(e => e.textContent) };`);
    out('     ' + (info.n || 'afleveringen') + ' · ' + info.seasons.join(', '));
    await shot('02-mobland-voor');

    // alle afleveringen: start de eerste niet-gekeken, spoel naar het eind, laat aflopen (volgende start eventueel vanzelf)
    let played = 0;
    for (let round = 0; round < 60; round++) {
        if (!(await ev(`return ${playing};`))) {
            if (!(await waitFor(detailsOpen, 15000))) { await key('back', 1500); }
            // eerste zichtbare niet-gekeken kaart; anders de strook verder schuiven
            let clicked = false;
            for (let s = 0; s < 20 && !clicked; s++) {
                clicked = await ev(`const c = [...document.querySelectorAll('.vod-episodes.cards .vod-episode:not(.peek)')].find(e => !e.classList.contains('watched'));
                    if (c) { c.click(); return true; } return false;`);
                if (!clicked) {
                    const allDone = await ev(`const more = document.querySelector('.vod-episodes-more'); const m = more ? /(\\d+)\\D+(\\d+)\\D+(\\d+)/.exec(more.textContent) : null;
                        return !m || Number(m[2]) >= Number(m[3]);`);
                    if (allDone && s > 0) break;
                    if (!(await ev(`return !!document.querySelector('.vod-episode.focused');`))) { for (let k = 0; k < 4; k++) await key('down', 300); }
                    for (let k = 0; k < 5; k++) await key('right', 250);
                }
            }
            if (!clicked) break;
            await sleep(1500);
            // vraag "verder kijken of opnieuw" → OK
            if (await ev(`return !document.getElementById('notice').classList.contains('hidden');`).catch(() => false)) await key('enter', 1000);
        }
        if (!(await waitFor(`${playing} && Player.getDuration() > 60000`, 40000, 1000))) { check(false, 'aflevering start niet'); break; }
        const m = await ev(`const x = Player.getCurrentMedia(); return { id: x.id, t: x.title, d: Player.getDuration() };`);
        played++;
        out('     ▶ ' + m.t);
        if (played === 1) await shot('03-aflevering-speelt');
        await ev(`Player.seekTo(${m.d} - 9000); return 1;`);
        // klaar: andere aflevering speelt of terug op de pagina
        const done = await waitFor(`!(${playing}) || (Player.getCurrentMedia() && Player.getCurrentMedia().id !== ${JSON.stringify(m.id)})`, 90000, 1000);
        check(done, 'uitgekeken: ' + m.t);
        await sleep(2000);
    }
    if (await ev(`return ${playing};`)) { await ev('leaveVodPlayback(); return 1;'); await sleep(1500); }
    await waitFor(detailsOpen, 15000);
    await sleep(1500);
    // controleren over de hele strook: terug naar het begin en alles langs
    for (let k = 0; k < 4 && !(await ev(`return !!document.querySelector('.vod-episode.focused');`)); k++) await key('down', 300);
    for (let k = 0; k < 40; k++) await key('left', 120);
    const seen = new Set(); const unwatched = [];
    for (let k = 0; k < 80; k++) {
        const vis = await ev(`return [...document.querySelectorAll('.vod-episodes.cards .vod-episode:not(.peek)')].map(e => [e.querySelector('.vod-ep-code').textContent, e.classList.contains('watched'), e.querySelector('.vod-ep-check') ? 1 : 0]);`);
        vis.forEach(([c, w]) => { if (!seen.has(c)) { seen.add(c); if (!w) unwatched.push(c); } });
        const before = await ev(`return document.querySelector('.vod-episode.focused .vod-ep-code').textContent;`);
        await key('right', 150);
        const after = await ev(`return document.querySelector('.vod-episode.focused .vod-ep-code').textContent;`);
        if (before === after) break;
    }
    check(seen.size > 0 && unwatched.length === 0, 'vinkje op alle ' + seen.size + ' afleveringskaarten' + (unwatched.length ? ' (zonder: ' + unwatched.join(', ') + ')' : ''));
    await shot('04-mobland-gekeken');
    const sub = await ev(`return [...document.querySelectorAll('.vod-ep-sub')].map(e => e.textContent).slice(0, 3).join(' | ');`);
    out('     status onder de kaarten: ' + sub);
    // bij de serie in de lijst
    await key('back', 1500);
    await sleep(1500);
    const mark = await ev(`const t = [...document.querySelectorAll('#vod-view .vod-tile')].find(x => /mob\\s*land/i.test(x.querySelector('.vod-tile-title').textContent));
        const w = t && t.querySelector('.vod-watched'); return w ? w.textContent : '';`);
    check(/✓/.test(mark), 'vinkje bij MobLand in de lijst: "' + mark + '"');
    await shot('05-lijst-vinkje');
    const logged = await ev(`return WatchLog.seriesCount ? WatchLog.seriesCount({ title: ${JSON.stringify(title)} }) : null;`).catch(() => null);
    if (logged != null) out('     in het kijklogboek: ' + logged + ' afleveringen');
    if (linked) {
        await sleep(3000);
        const left = await ev(`return WatchLog.unsynced().length;`);
        check(left === 0, 'alles naar Trakt gestuurd (nog open: ' + left + ')');
    }
    await ev('openMainMenu(); return 1;');
    const ex = exceptions.filter((x, i, a) => a.indexOf(x) === i);
    check(ex.length === 0, 'geen JavaScript-fouten' + (ex.length ? ': ' + ex.slice(0, 4).join(' || ') : ''));
    out(`\nRESULTAAT: ${pass} OK, ${fail} FOUT — ${played} afleveringen afgespeeld`);
    fs.writeFileSync(path.join(__dirname, 'tv-mobland.log'), log.join('\n'));
    try { ws.close(); } catch (e) { /* klaar */ }
    process.exit(fail ? 1 : 0);
})().catch(e => { out('FATAL ' + e.stack); fs.writeFileSync(path.join(__dirname, 'tv-mobland.log'), log.join('\n')); process.exit(2); });
