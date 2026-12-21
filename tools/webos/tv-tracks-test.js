// Scherm B (geluid en ondertitels) op de tv: echte film afspelen, scherm openen via de spelerbalk-knop,
// pauze controleren, kolommen en sporen, wisselen, RETURN → verder spelen. Schermafbeeldingen in shots-tracks\.
'use strict';
const http = require('http'); const fs = require('fs'); const path = require('path');
const WS = global.WebSocket || require('ws');
const SHOTS = path.join(__dirname, 'shots-tracks'); fs.mkdirSync(SHOTS, { recursive: true });
let ws, id = 0; const pend = {}; const exc = []; let pass = 0, fail = 0; const log = [];
const out = s => { console.log(s); log.push(s); };
const check = (c, m) => { c ? pass++ : fail++; out((c ? 'OK   ' : 'FAIL ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJson = u => new Promise((res, rej) => http.get(u, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej));
async function connect() { for (let i = 0; i < 40; i++) { try { const pg = (await getJson('http://192.168.4.44:9998/json')).find(p => /ultimateiptv/.test(p.url));
  if (pg) { ws = new WS(pg.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = ev => { const m = JSON.parse(ev.data || ev); if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; }
      if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; exc.push(((d.exception && d.exception.description) || d.text || '').split('\n')[0]); } };
    await send('Runtime.enable'); return; } } catch (e) { /* wachten */ } await sleep(1000); } throw new Error('app niet gevonden'); }
function send(method, params) { return new Promise((res, rej) => { const i = ++id; const t = setTimeout(() => { delete pend[i]; rej(new Error('timeout ' + method)); }, 20000); pend[i] = m => { clearTimeout(t); res(m.result); }; ws.send(JSON.stringify({ id: i, method, params })); }); }
async function ev(x) { const r = await send('Runtime.evaluate', { expression: '(async () => { ' + x + ' })()', awaitPromise: true, returnByValue: true }); if (r && r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text)); return r && r.result ? r.result.value : undefined; }
const KEYS = { up: 38, down: 40, left: 37, right: 39, enter: 13, back: 461 };
async function key(n, w) { await ev(`const e = new KeyboardEvent('keydown', {bubbles: true}); Object.defineProperty(e, 'keyCode', {get: () => ${KEYS[n]}}); document.dispatchEvent(e);`); await sleep(w || 600); }
async function waitFor(x, ms, st) { const end = Date.now() + (ms || 15000); while (Date.now() < end) { try { if (await ev('return !!(' + x + ');')) return true; } catch (e) { /* bezig */ } await sleep(st || 500); } return false; }
async function shot(n) { try { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); fs.writeFileSync(path.join(SHOTS, n + '.jpg'), Buffer.from(r.data, 'base64')); } catch (e) { /* geen */ } }
const playing = `Player.isVod() && !VodUI.isOpen()`;

(async () => {
  await connect();
  out('Scherm B op de tv — ' + new Date().toLocaleString('nl-NL'));
  check(await waitFor(`typeof TracksUI === 'object' && typeof channels !== 'undefined' && channels.length > 0`, 40000), 'nieuwe versie met scherm B geladen');
  const resumeBefore = await ev(`return JSON.stringify(localStorage);`);
  // film starten: Films → eerste film → Kijken
  await ev(`openMainMenu(); pickFromMainMenu('movies'); return 1;`);
  await waitFor(`document.querySelector('#vod-view .vod-tile')`, 30000); await sleep(2000);
  for (let i = 0; i < 4 && !(await ev(`return !!document.querySelector('#vod-view .vod-tile.focused');`)); i++) await key('down', 1200);
  const film = await ev(`return document.querySelector('#vod-view .vod-tile.focused .vod-tile-title').textContent;`);
  await key('enter', 3000); await waitFor(`document.querySelector('.vod-details-btn.focused')`, 15000);
  await key('enter', 1500);
  check(await waitFor(`${playing} && /PLAYING/.test(String(Player.getState())) && Player.getPosition() > 2000`, 40000, 1000), 'film speelt: ' + film);
  await sleep(3000);
  // knop in de spelerbalk
  await key('down', 1200);   // spelerbalk open (◄► bovenaan tijdlijn, ▼ knoppen)
  const btn = await ev(`return [...document.querySelectorAll('#player-bar *')].some(e => e.children.length === 0 && /Geluid en ondertitels/.test(e.textContent + (e.getAttribute && (e.getAttribute('aria-label') || '') || '')));`);
  out('     knop "Geluid en ondertitels" in de spelerbalk: ' + (btn ? 'ja' : 'niet als tekst gevonden (alleen pictogram)'));
  await shot('01-spelerbalk');
  // openen zoals de knop doet
  await ev(`PlayerBarUI.close(); TracksUI.open(); return 1;`); await sleep(1500);
  check(await ev(`return TracksUI.isOpen() && /PAUSED/.test(String(Player.getState()));`), 'scherm open en de film staat op pauze');
  const p1 = await ev(`return Player.getPosition();`); await sleep(3000); const p2 = await ev(`return Player.getPosition();`);
  check(Math.abs(p2 - p1) < 600, 'beeld staat echt stil (' + p1 + ' → ' + p2 + ')');
  const cols = await ev(`return [...document.querySelectorAll('.tracks-col')].map(c => [c.querySelector('.tracks-head').textContent, [...c.querySelectorAll('.tracks-item')].map(e => e.querySelector('.tracks-label').textContent + (e.classList.contains('selected') ? ' ✓' : ''))]);`);
  out('     ' + cols.map(c => c[0] + ': ' + (c[1].join(', ') || '—')).join('   |   '));
  check(cols.length === 2 && cols[1][1].length >= 1, 'twee kolommen: geluid en ondertitels');
  check(await ev(`return !document.querySelector('.tracks-paused').classList.contains('hidden');`), 'melding "Gepauzeerd — gaat verder als je sluit"');
  await shot('02-scherm-B');
  await key('left', 500);
  const colNow = await ev(`return document.querySelector('.tracks-col.active .tracks-head').textContent;`);
  check(/geluid/i.test(colNow) || cols[0][1].length === 0, '◄ naar de kolom geluid');
  await key('right', 500); await key('down', 500);
  await shot('03-scherm-B-focus');
  await key('back', 1500);
  check(!(await ev(`return TracksUI.isOpen();`)), 'RETURN sluit het scherm');
  check(await waitFor(`/PLAYING/.test(String(Player.getState()))`, 10000), 'film speelt weer verder');
  const p3 = await ev(`return Player.getPosition();`); await sleep(3000); const p4 = await ev(`return Player.getPosition();`);
  check(p4 > p3, 'beeld loopt weer (' + p3 + ' → ' + p4 + ')');
  // al gepauzeerd: blijft gepauzeerd
  await ev(`Player.pause(); return 1;`); await sleep(800);
  await ev(`TracksUI.open(); return 1;`); await sleep(800); await key('back', 1000);
  check(/PAUSED/.test(await ev(`return String(Player.getState());`)), 'stond al op pauze: blijft op pauze na sluiten');
  await ev(`Player.resume(); return 1;`); await sleep(1000);
  // terug, kijkpositie van deze testfilm niet laten staan
  await ev(`leaveVodPlayback(); return 1;`); await sleep(1500);
  await ev(`const b = JSON.parse(${JSON.stringify(resumeBefore)}); Object.keys(b).forEach(k => localStorage.setItem(k, b[k])); for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (!(k in b)) localStorage.removeItem(k); } return 1;`);
  await ev(`openMainMenu(); return 1;`);
  const ex = exc.filter((x, i, a) => a.indexOf(x) === i);
  check(ex.length === 0, 'geen JavaScript-fouten' + (ex.length ? ': ' + ex.slice(0, 4).join(' || ') : ''));
  out(`\nRESULTAAT: ${pass} OK, ${fail} FOUT`);
  fs.writeFileSync(path.join(__dirname, 'tv-tracks-test.log'), log.join('\n'));
  try { ws.close(); } catch (e) { /* klaar */ } process.exit(fail ? 1 : 0);
})().catch(e => { out('FATAL ' + e.stack); process.exit(2); });
