// localStorage van de oude app (io.github.larsoss.ultimateiptv) overzetten naar de nieuwe (com.ultimateiptvapp.player).
// Beide apps moeten na elkaar draaien: node tv-migrate.js read  → bewaart in migrate.json (niet tonen: bevat inloggegevens)
//                                       node tv-migrate.js write → schrijft in de nieuwe app en herlaadt
const http = require('http'); const fs = require('fs'); const WS = global.WebSocket || require('ws');
const mode = process.argv[2];
const want = mode === 'read' ? 'io.github.larsoss.ultimateiptv' : 'com.ultimateiptvapp.player';
const expr = mode === 'read'
  ? 'JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))'
  : '(() => { const d = ' + (mode === 'write' ? fs.readFileSync(__dirname + '/migrate.json', 'utf8') : '{}') + '; let n = 0; for (const k in d) { localStorage.setItem(k, d[k]); n++; } setTimeout(() => location.reload(), 300); return n; })()';
http.get('http://192.168.4.44:9998/json', r => { let b = ''; r.on('data', d => b += d); r.on('end', () => {
  const pg = JSON.parse(b).find(p => p.url.indexOf(want) >= 0); if (!pg) { console.log('page not found: ' + want); process.exit(1); }
  const ws = new WS(pg.webSocketDebuggerUrl);
  ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }));
  ws.onmessage = ev => { const m = JSON.parse(ev.data || ev); if (m.id !== 1) return;
    const v = m.result.result && m.result.result.value;
    if (mode === 'read') { fs.writeFileSync(__dirname + '/migrate.json', JSON.stringify(JSON.parse(v))); console.log('read keys: ' + Object.keys(JSON.parse(v)).length); }
    else console.log('written keys: ' + v);
    ws.close(); process.exit(0); };
}); });
