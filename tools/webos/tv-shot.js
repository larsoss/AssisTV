// Schermafbeelding van de Ultimate IPTV-pagina op de tv (CDP): node tv-shot.js uit.jpg
const http = require('http'); const fs = require('fs'); const WS = global.WebSocket || require('ws');
http.get('http://192.168.4.44:9998/json', r => { let b = ''; r.on('data', d => b += d); r.on('end', () => {
  const pg = JSON.parse(b).find(p => p.url.indexOf(process.argv[3] || 'com.ultimateiptvapp.player') >= 0); const ws = new WS(pg.webSocketDebuggerUrl);
  ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'jpeg', quality: 80 } }));
  ws.onmessage = ev => { const m = JSON.parse(ev.data || ev); if (m.id === 1) { fs.writeFileSync(process.argv[2], Buffer.from(m.result.data, 'base64')); console.log('ok'); ws.close(); process.exit(0); } };
}); });
