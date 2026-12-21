// Laat het einde van de huidige aflevering opnieuw lopen en toont fouten/console van de app.
const http = require('http'); const WS = global.WebSocket || require('ws');
http.get('http://192.168.4.44:9998/json', r => { let b = ''; r.on('data', d => b += d); r.on('end', () => {
  const pg = JSON.parse(b).find(p => /ultimateiptv/.test(p.url)); const ws = new WS(pg.webSocketDebuggerUrl); let id = 0;
  const send = (method, params) => ws.send(JSON.stringify({ id: ++id, method, params }));
  ws.onopen = () => {
    send('Runtime.enable');
    send('Runtime.evaluate', { expression: 'const d = Player.getDuration(); Player.restart(d - 8000); "restart " + d', returnByValue: true });
    setTimeout(() => {
      send('Runtime.evaluate', { expression: 'JSON.stringify({vod: Player.isVod(), st: String(Player.getState()), vodOpen: VodUI.isOpen()})', returnByValue: true });
      setTimeout(() => process.exit(0), 1500);
    }, 30000);
  };
  ws.onmessage = ev => { const m = JSON.parse(ev.data || ev);
    if (m.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0, 900));
    else if (m.method === 'Runtime.consoleAPICalled') console.log('LOG', m.params.type, m.params.args.map(a => a.value || a.description).join(' ').slice(0, 300));
    else if (m.result && m.result.result && m.result.result.value) console.log('VAL', m.result.result.value);
  };
}); });
