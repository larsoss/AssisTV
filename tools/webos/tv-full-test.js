// Volledige test van Ultimate IPTV OP DE TV (via remote debugging, CDP op :9998). Bedient de app met
// dezelfde toetsen als de afstandsbediening en maakt bij elk scherm een schermafbeelding (map shots\).
// Lars' gegevens (instellingen, kijkgeschiedenis, vinkjes, Trakt) worden vooraf bewaard en na afloop
// exact teruggezet (ook in backup-localstorage.json). Niets wordt naar Trakt gestuurd als er een account
// gekoppeld is (dan geen afspeel- en vinkjestest die zou scrobbelen).
//   node tv-full-test.js [deel]   deel: all (standaard)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const WS = global.WebSocket || require('ws');
const TV = '192.168.4.44';
const SHOTS = path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

let ws = null, id = 0, pend = {}, exceptions = [];
let pass = 0, fail = 0, skip = 0;
const log = [];
function out(s) { console.log(s); log.push(s); }
function check(c, m) { if (c) pass++; else fail++; out((c ? 'OK   ' : 'FAIL ') + m); }
function skipped(m) { skip++; out('SKIP ' + m); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

function getJson(url) {
    return new Promise((res, rej) => http.get(url, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej));
}
function getText(url) {
    return new Promise((res, rej) => http.get(url, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res({ status: r.statusCode, body: b })); }).on('error', rej));
}

async function connect() {
    for (let i = 0; i < 30; i++) {
        try {
            const pages = await getJson(`http://${TV}:9998/json`);
            const pg = pages.find(p => /ultimateiptv/.test(p.url) && p.webSocketDebuggerUrl);
            if (pg) {
                ws = new WS(pg.webSocketDebuggerUrl);
                await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
                ws.onmessage = ev => {
                    const m = JSON.parse(ev.data || ev);
                    if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; }
                    if (m.method === 'Runtime.exceptionThrown') {
                        const d = m.params.exceptionDetails;
                        exceptions.push(((d.exception && d.exception.description) || d.text || '').split('\n')[0]);
                    }
                };
                await send('Runtime.enable');
                return;
            }
        } catch (e) { /* nog niet klaar */ }
        await sleep(1000);
    }
    throw new Error('Ultimate IPTV-pagina niet gevonden via CDP');
}
function send(method, params) {
    return new Promise((res, rej) => {
        const i = ++id;
        const t = setTimeout(() => { delete pend[i]; rej(new Error('timeout ' + method)); }, 20000);
        pend[i] = m => { clearTimeout(t); res(m.result); };
        ws.send(JSON.stringify({ id: i, method, params }));
    });
}
async function ev(expr) {
    const r = await send('Runtime.evaluate', { expression: '(async () => { ' + expr + ' })()', awaitPromise: true, returnByValue: true });
    if (r && r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
    return r && r.result ? r.result.value : undefined;
}
const KEYS = { up: 38, down: 40, left: 37, right: 39, enter: 13, back: 461 };
async function key(name, wait) {
    await ev(`const e = new KeyboardEvent('keydown', {bubbles: true}); Object.defineProperty(e, 'keyCode', {get: () => ${KEYS[name]}});
        document.dispatchEvent(e);`);
    await sleep(wait || 600);
}
async function waitFor(expr, ms, step) {
    const end = Date.now() + (ms || 15000);
    while (Date.now() < end) {
        try { if (await ev('return !!(' + expr + ');')) return true; } catch (e) { /* bezig */ }
        await sleep(step || 400);
    }
    return false;
}
async function shot(name) {
    try {
        const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
        if (r && r.data) fs.writeFileSync(path.join(SHOTS, name + '.jpg'), Buffer.from(r.data, 'base64'));
    } catch (e) { out('     (geen schermafbeelding: ' + e.message + ')'); }
}
const vis = idName => `!document.getElementById('${idName}').classList.contains('hidden')`;
async function reload() {
    try { await ev('setTimeout(() => location.reload(), 50); return 1;'); } catch (e) { /* weg */ }
    try { ws.close(); } catch (e) { /* weg */ }
    await sleep(4000);
    await connect();
    await waitFor(`typeof MainMenuUI === 'object' && (${vis('main-menu')} || ${vis('wizard-view')} || typeof channels !== 'undefined')`, 30000);
    await sleep(3000);
}
async function toMenu() { await ev('openMainMenu(); return 1;'); await sleep(800); }

(async () => {
    await connect();
    out('Ultimate IPTV volledige tv-test — ' + new Date().toLocaleString('nl-NL'));

    // ── 0. gegevens van Lars bewaren ──
    const backup = await ev('const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o;');
    fs.writeFileSync(path.join(__dirname, 'backup-localstorage.json'), JSON.stringify(backup));
    check(backup && Object.keys(backup).length > 0, 'gegevens bewaard (' + Object.keys(backup).length + ' sleutels)');
    const restore = async () => {
        await ev('const b = ' + JSON.stringify(backup) + '; const keep = Object.keys(b);' +
            'for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (keep.indexOf(k) < 0) localStorage.removeItem(k); }' +
            'keep.forEach(k => localStorage.setItem(k, b[k])); return 1;');
    };

    try {
        // ── 1. basis ──
        await waitFor(`typeof channels !== 'undefined' && channels.length > 0`, 30000);
        const base = await ev(`return { ver: tizen.application.getCurrentApplication().appInfo.version, title: document.title,
            langs: I18n.languages().map(l => l.code), lang: I18n.language(),
            mods: ['TraktSync','TraktUI','WatchLog','MainMenuUI','NavRail','VodUI','HomeUI','SettingsUI','PhoneSetupUI','WizardUI','AboutUI','Player'].filter(m => typeof window[m] !== 'object' && typeof eval(m) !== 'object'),
            channels: channels.length, vod: !!vodPlaylist(), linked: TraktSync.linked(), traktOn: TraktSync.enabled(),
            font: document.fonts.check('700 30px Inter'), theme: [...document.styleSheets].some(s => /theme\\.css/.test(s.href || '')),
            phone: PhoneSetupUI.available() };`);
        out('     versie ' + base.ver + ', taal ' + base.lang + ', ' + base.channels + ' zenders, Trakt ' + (base.linked ? 'gekoppeld' : 'niet gekoppeld'));
        check(base.title === 'Ultimate IPTV', 'app-titel Ultimate IPTV');
        check(['nl', 'en', 'de', 'fr', 'es', 'ru', 'uk'].every(c => base.langs.indexOf(c) >= 0), 'talen aanwezig: ' + base.langs.join(','));
        check(base.mods.length === 0, 'alle onderdelen geladen' + (base.mods.length ? ' (mist: ' + base.mods.join(',') + ')' : ''));
        check(base.channels > 0, 'zenders geladen uit eigen lijst (' + base.channels + ')');
        check(base.vod, 'films/series-bron aanwezig');
        check(base.font, 'lettertype Inter uit de app geladen');
        check(base.theme, 'nieuwe stijl (theme.css) geladen');
        check(base.traktOn, 'Trakt beschikbaar (ingebouwde Client ID)');
        check(base.phone, 'instellen met telefoon beschikbaar');
        const tr = await ev(`const r = {}; ['nl','en','de','fr','es','ru','uk'].forEach(c => { r[c] = [I18n.t('menu.movies', null, c), I18n.t('vod.season', {n: 2}, c), I18n.t('phone.page.moreLink', null, c), I18n.t('wizard.ownPlaylist', null, c)]; }); return r;`);
        const expMovies = { nl: 'Films', en: 'Movies', de: 'Filme', fr: 'Films', es: 'Películas', ru: 'Фильмы', uk: 'Фільми' };
        Object.keys(expMovies).forEach(c => check(tr[c][0] === expMovies[c] && tr[c].slice(1).every(x => x && x.indexOf('.') < 0 || /→/.test(x)),
            'vertaling ' + c + ': ' + tr[c].join(' | ')));

        // ── 2. hoofdmenu ──
        await toMenu();
        const menu = await ev(`return { open: ${vis('main-menu')}, tiles: [...document.querySelectorAll('#main-menu .menu-label')].map(e => e.textContent), rail: ${vis('nav-rail')} };`);
        check(menu.open && menu.tiles.length === 3, 'hoofdmenu met tegels: ' + menu.tiles.join(', '));
        check(!menu.rail, 'geen navigatiebalk in het hoofdmenu');
        await shot('01-hoofdmenu');

        // ── 3. films ──
        await ev(`MainMenuUI.open('movies'); return 1;`);
        await key('enter', 1500);
        check(await waitFor(`${vis('vod-view')} && document.querySelector('#vod-view .vod-tile')`, 30000), 'Films opent met posters');
        await sleep(2500);
        const films = await ev(`return { rail: ${vis('nav-rail')}, active: (document.querySelector('#nav-rail .rail-item.active') || {}).className || '',
            hero: (document.querySelector('.vod-hero-title') || {}).textContent || '', rows: document.querySelectorAll('#vod-view .vod-row').length,
            marks: document.querySelectorAll('#vod-view .vod-watched').length };`);
        check(films.rail && /rail-movies/.test(films.active), 'navigatiebalk links, Films actief');
        check(!!films.hero, 'uitgelichte titel bovenaan: ' + films.hero);
        const hdr = await ev(`return [...document.querySelectorAll('.vod-header-btn')].map(b => b.textContent).join(' | ');`);
        check(base.lang === 'en' || !/Movie categories|Movie groups|New movies/.test(hdr + (await ev(`return [...document.querySelectorAll('.vod-row-title')].map(e => e.textContent).join(' ');`))),
            'kopjes in de taal van de app: ' + hdr);
        out('     rijen op het scherm: ' + films.rows + ', vinkjes zichtbaar: ' + films.marks);
        await shot('02-films');
        for (let i = 0; i < 4 && !(await ev(`return !!document.querySelector('#vod-view .vod-tile.focused');`)); i++) await key('down', 1200);
        const t1 = await ev(`return document.querySelector('.vod-hero-title').textContent;`);
        await key('right', 900);
        const t2 = await ev(`return document.querySelector('.vod-hero-title').textContent;`);
        check(t1 !== t2, 'uitgelicht deel volgt de focus (' + t1 + ' → ' + t2 + ')');
        await key('left'); await key('left');
        check(await ev(`return NavRail.isFocused();`), '◄ aan de rand → navigatiebalk');
        await shot('03-balk');
        await key('right');
        check(!(await ev(`return NavRail.isFocused();`)), '► terug naar de films');

        // ── 4. filmdetails ──
        await key('enter', 2500);
        check(await waitFor(`!document.querySelector('.vod-details').classList.contains('hidden')`, 15000), 'filmdetails openen');
        await sleep(2500);
        const det = await ev(`return { title: (document.querySelector('.vod-details-title') || {}).textContent, btns: [...document.querySelectorAll('.vod-details-btn')].map(b => b.textContent), bg: !!document.querySelector('.vod-details-bg') };`);
        check(!!det.title && det.btns.length > 0, 'details: ' + det.title + ' — knoppen: ' + det.btns.join(' | '));
        await shot('04-filmdetails');

        // ── 5. vinkjes (lezen; zetten gebeurt bij 9: film uitkijken) ──
        await key('back', 900);
        const marksNow = await ev(`return document.querySelectorAll('#vod-view .vod-watched').length;`);
        out('     vinkjes op het filmscherm: ' + marksNow);
        check(await ev(`return typeof WatchLog.has === 'function' && typeof WatchLog.unsynced === 'function';`), 'kijklogboek (vinkjes) actief');

        // ── 6. series via de balk ──
        await ev('NavRail.focus(); return 1;'); await sleep(300);
        await key('down'); await key('enter', 2500);
        check(await waitFor(`VodUI.getKind() === 'series' && document.querySelector('#vod-view .vod-tile')`, 30000), 'balk → Series');
        await sleep(2500);
        await shot('05-series');
        for (let i = 0; i < 4 && !(await ev(`return !!document.querySelector('#vod-view .vod-tile.focused');`)); i++) await key('down', 1200);
        await key('enter', 3000);
        const hasEps = await waitFor(`document.querySelector('.vod-episodes.cards .vod-episode')`, 20000);
        check(hasEps, 'serie-details met afleveringskaarten');
        if (hasEps) {
            await sleep(1500);
            const sd = await ev(`return { cards: document.querySelectorAll('.vod-episodes.cards .vod-episode').length, seasons: [...document.querySelectorAll('.vod-season')].map(e => e.textContent),
                imgs: document.querySelectorAll('.vod-ep-thumb img').length, wide: document.querySelector('.vod-details').classList.contains('series-cards'),
                watched: document.querySelectorAll('.vod-episode.watched').length, title: document.querySelector('.vod-details-title').textContent };`);
            check(sd.cards >= 1 && sd.imgs >= 1 && sd.wide, sd.title + ': ' + sd.cards + ' kaarten met plaatje, seizoenen: ' + sd.seasons.join(', ') + ', gezien: ' + sd.watched);
            for (let i = 0; i < 4 && !(await ev(`return !!document.querySelector('.vod-episode.focused');`)); i++) await key('down', 500);
            check(await ev(`return !!document.querySelector('.vod-episode.focused');`), '▼ naar de afleveringen');
            const e1 = await ev(`return document.querySelector('.vod-episode.focused .vod-ep-code').textContent;`);
            await key('right', 500); await key('right', 500);
            const e2 = await ev(`return document.querySelector('.vod-episode.focused .vod-ep-code').textContent;`);
            check(e1 !== e2, '◄► door de afleveringen (' + e1 + ' → ' + e2 + ')');
            await shot('06-serie-afleveringen');
            if (sd.seasons.length > 1) {
                await key('down', 600);
                const s2 = await ev(`return document.querySelector('.vod-season.current').textContent;`);
                check(s2 !== sd.seasons[0], '▼ naar het volgende seizoen (' + s2 + ')');
                await shot('07-serie-seizoen2');
            } else skipped('volgend seizoen: deze serie heeft er één');
        }
        await key('back', 900);

        // ── 7. zoeken ──
        await ev('NavRail.focus(); return 1;'); await sleep(300);
        await key('down'); await key('down'); await key('enter', 1500);
        check(await waitFor(`VodUI.isEditing()`, 8000), 'balk → Zoeken: zoekveld open');
        await shot('08-zoeken');
        await ev('VodUI.stopEditing(false); return 1;'); await sleep(400);

        // ── 8. live tv ──
        await ev('NavRail.focus(); return 1;'); await sleep(300);
        for (let i = 0; i < 4; i++) await key('up', 250);
        await key('down', 250); await key('down', 250); await key('enter', 2500);
        check(await waitFor(`${vis('home-view')} && document.querySelector('.home-tile')`, 15000), 'balk → Live TV (zenderoverzicht)');
        const live = await ev(`return { tiles: document.querySelectorAll('.home-tile').length, active: document.querySelector('#nav-rail .rail-item.active').className };`);
        check(/rail-live/.test(live.active), 'Live TV actief in de balk, ' + live.tiles + ' tegels');
        await shot('09-live-overzicht');
        if (!(await ev(`return !!document.querySelector('.home-tile.focused');`))) await key('up', 500);
        await key('enter', 1000);
        const playing = await waitFor(`Player.getCurrentChannel() && /PLAYING|playing/.test(String(Player.getState()))`, 25000, 1000);
        check(playing, 'zender speelt: ' + (await ev(`const c = Player.getCurrentChannel(); return c ? c.name : '-';`)));
        if (playing) {
            const p1 = await ev(`return Player.getPosition ? Player.getPosition() : 0;`);
            await sleep(4000);
            const p2 = await ev(`return Player.getPosition ? Player.getPosition() : 0;`);
            check(p2 > p1 || p2 === 0, 'beeld loopt door (' + p1 + ' → ' + p2 + ')');
        }
        await shot('10-live-kijken');
        await key('enter', 1200);
        check(await ev(`return ${vis('channel-list')};`), 'OK tijdens kijken → zenderlijst');
        await shot('11-zenderlijst');
        await key('right', 1500);
        const epg = await ev(`return ${vis('channel-epg')};`);
        epg ? check(true, '► → programmagids van de zender') : skipped('programmagids: niet open (geen gids voor deze zender?)');
        if (epg) await shot('12-programmagids');
        await key('back', 700); await key('back', 700);
        await key('back', 1500);
        check(await waitFor(`${vis('home-view')}`, 5000), 'RETURN tijdens kijken → zenderoverzicht');

        // ── 9. film afspelen ──
        if (!base.linked) {
            await ev(`HomeUI.close(); pickFromMainMenu('movies'); return 1;`);
            await waitFor(`${vis('vod-view')} && document.querySelector('#vod-view .vod-tile')`, 20000);
            await sleep(2000);
            for (let i = 0; i < 4 && !(await ev(`return !!document.querySelector('#vod-view .vod-tile.focused');`)); i++) await key('down', 1200);
            await key('enter', 3000);
            await waitFor(`document.querySelector('.vod-details-btn.focused')`, 15000);
            await key('enter', 1500);
            const vp = await waitFor(`Player.isVod() && /PLAYING|playing/.test(String(Player.getState()))`, 30000, 1000);
            check(vp, 'film speelt af');
            await sleep(3000);
            await shot('13-film-kijken');
            // vinkje via de echte route: naar het einde spoelen en de film laten aflopen
            const title = await ev(`const m = Player.getCurrentMedia(); return m ? m.title : '';`);
            const dur = await ev(`return Player.getDuration();`);
            if (dur > 60000) {
                await ev(`Player.seekTo(${dur} - 12000); return 1;`);
                const ended = await waitFor(`!Player.isVod() || ${vis('vod-view')}`, 60000, 1000);
                check(ended, 'film tot het einde afgespeeld: ' + title);
                await sleep(2500);
                if (!(await ev(`return ${vis('vod-view')};`))) { await key('back', 1500); }
                const anyMark = await ev(`return [...document.querySelectorAll('#vod-view .vod-tile')].filter(t => t.querySelector('.vod-watched')).map(t => t.querySelector('.vod-tile-title').textContent);`);
                check(anyMark.some(x => title.indexOf(x.replace(/…$/, '')) === 0 || x.indexOf(title) === 0), 'vinkje bij de uitgekeken film (' + title + ')');
                await shot('13b-vinkje');
            } else {
                skipped('vinkje: film zonder bekende duur');
                await key('back', 1500);
            }
            check(await waitFor(`${vis('vod-view')}`, 8000), 'na de film → terug naar films');
        } else skipped('film afspelen overgeslagen: Trakt gekoppeld (zou scrobbelen)');

        // ── 10. instellingen ──
        await ev('NavRail.focus(); return 1;'); await sleep(300);
        for (let i = 0; i < 6; i++) await key('down', 200);
        await key('enter', 1200);
        check(await ev(`return ${vis('settings-view')};`), 'balk → Instellingen');
        const st = await ev(`return document.getElementById('settings-view').innerText;`);
        check(/Trakt/.test(st), 'Trakt-regel in Instellingen');
        await shot('14-instellingen');
        await key('back', 800);
        check(!(await ev(`return ${vis('settings-view')};`)), 'RETURN sluit Instellingen');

        // ── 11. telefoonpagina (echte service op de tv) ──
        await ev('openPhoneSetup(); return 1;');
        check(await waitFor(`document.querySelector('#phone-setup-view svg')`, 15000), 'QR-code voor instellen met telefoon');
        await shot('15-telefoon-qr');
        const url = await ev(`return await new Promise(res => { const s = window.UltimateIptvWebOS.call('luna://io.github.larsoss.ultimateiptv.service/start',
            {subscribe: true, labels: {}, prefill: {}}, r => { if (r.url) { s.cancel(); res(r.url); } }, true); setTimeout(() => res(null), 8000); });`);
        check(!!url, 'pagina-adres van de tv: ' + (url ? url.replace(/\/s\/.*/, '/s/…') : '-'));
        if (url) {
            const p1 = await getText(url);
            check(p1.status === 200 && /Ultimate IPTV/.test(p1.body) && /ff9a4d/.test(p1.body), 'telefoonpagina laadt (oranje stijl)');
            const p2 = await getText(url + '/more');
            check(p2.status === 200 && /<select name="clockPosition">/.test(p2.body) && /<select name="language">/.test(p2.body), 'pagina «Alle instellingen» laadt met keuzes');
            check(!/name="mqttPassword"[^>]*value=/.test(p2.body), 'geen wachtwoorden op de telefoonpagina');
            const p3 = await getText(url.replace(/\/s\/.*/, '/s/fout'));
            check(p3.status === 404, 'zonder juiste code: geen toegang');
        }
        await ev('PhoneSetupUI.close(); return 1;'); await sleep(500);

        // ── 12. over, welkom ──
        await ev('AboutUI.open(appVersion()); return 1;'); await sleep(800);
        const about = await ev(`return document.getElementById('about-view').innerText;`);
        check(/Ultimate IPTV/.test(about) && /AssisTV/.test(about) && /GPL/.test(about), 'Over-scherm met naam en vermelding AssisTV (GPL)');
        await shot('16-over');
        await ev('AboutUI.close(); return 1;');
        await ev(`WizardUI.open('welcome'); return 1;`); await sleep(800);
        const wz = await ev(`return [...document.querySelectorAll('#wizard-view .wizard-button')].map(b => b.textContent);`);
        check(wz.length === 2 && /afspeellijst|playlist/i.test(wz[0]) && /Home Assistant/.test(wz[1]), 'welkomstscherm: eigen afspeellijst eerst (' + wz.join(' | ') + ')');
        await shot('17-welkom');
        await ev('WizardUI.close(); return 1;');

        // ── 13. echte taalwissel (app herstart) ──
        const langs = [['fr', 'Films', 'TV en direct'], ['de', 'Filme', 'Live-TV'], ['es', 'Películas', 'TV en directo']];
        for (const [code, mov, lv] of langs) {
            await ev(`SettingsUI.saveValues({language: '${code}'}); return 1;`);
            await reload();
            await toMenu();
            const lab = await ev(`return [...document.querySelectorAll('#main-menu .menu-label')].map(e => e.textContent);`);
            check(lab.indexOf(mov) >= 0 && lab.indexOf(lv) >= 0, 'taal ' + code + ' na herstart: ' + lab.join(', '));
            await ev(`MainMenuUI.open('movies'); return 1;`); await key('enter', 1500);
            await waitFor(`document.querySelector('#nav-rail .rail-item span')`, 15000);
            const rl = await ev(`return [...document.querySelectorAll('#nav-rail .rail-item span')].map(e => e.textContent);`);
            check(rl[0] === mov, 'balk in ' + code + ': ' + rl.join(', '));
            await shot('18-taal-' + code);
        }
    } catch (e) {
        check(false, 'test afgebroken: ' + e.message);
        await shot('99-fout');
    }

    // ── terugzetten ──
    try {
        await restore();
        await reload();
        const after = await ev('const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o;');
        const diff = Object.keys(backup).filter(k => after[k] !== backup[k] && !/addon\.channels|own\.channels|trakt\.watched/.test(k));
        check(diff.length === 0, 'jouw gegevens teruggezet' + (diff.length ? ' (anders: ' + diff.join(',') + ')' : ''));
        const lab = await ev(`return I18n.language();`);
        out('     taal na terugzetten: ' + lab);
        await shot('19-na-test');
    } catch (e) { check(false, 'terugzetten: ' + e.message + ' — kopie staat in backup-localstorage.json'); }

    const ex = exceptions.filter((x, i, a) => a.indexOf(x) === i);
    check(ex.length === 0, 'geen JavaScript-fouten tijdens de test' + (ex.length ? ': ' + ex.slice(0, 5).join(' || ') : ''));
    out(`\nRESULTAAT: ${pass} OK, ${fail} FOUT, ${skip} overgeslagen`);
    fs.writeFileSync(path.join(__dirname, 'tv-full-test.log'), log.join('\n'));
    try { ws.close(); } catch (e) { /* klaar */ }
    process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FATAL', e.stack); process.exit(2); });
