// Eén expressie in de Ultimate IPTV-pagina op de tv uitvoeren: node tv-eval.js "<js>" [app-id-deel]
const http = require('http'); const WS = global.WebSocket || require('ws');
const want = process.argv[3] || 'com.ultimateiptvapp.player';
http.get('http://192.168.4.44:9998/json', r => { let b = ''; r.on('data', d => b += d); r.on('end', () => {
  const pg = JSON.parse(b).find(p => p.url.indexOf(want) >= 0); if (!pg) { console.log('page not found: ' + want); process.exit(1); }
  const ws = new WS(pg.webSocketDebuggerUrl);
  ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: '(async () => { ' + process.argv[2] + ' })()', awaitPromise: true, returnByValue: true } }));
  ws.onmessage = ev => { const m = JSON.parse(ev.data || ev); if (m.id === 1) { console.log(JSON.stringify(m.result.result ? m.result.result.value : m.result, null, 1)); ws.close(); process.exit(0); } };
}); });
