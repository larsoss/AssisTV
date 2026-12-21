// Testserver voor de Windows-app zonder Electron: serveert desktop/app + testmedia (.ts in «echte tijd», als live),
// /probe?u= (desktop/transcode.js) en start de omzetter. node transcode-harness.js <app> <media> <poort>
'use strict';
const http = require('http'); const fs = require('fs'); const path = require('path');
const transcode = require('../../desktop/transcode.js');
const [APP, MEDIA, PORT] = [process.argv[2], process.argv[3], +process.argv[4] || 8790];
const FF = process.env.FFMPEG || 'ffmpeg';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json',
  '.m3u': 'audio/x-mpegurl', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.mp4': 'video/mp4', '.mkv': 'video/x-matroska' };
transcode.startServer(FF, (m) => console.log('[tc] ' + m)).then((tc) => {
  http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/tcbase') { res.end(tc.base); return; }
    if (u.pathname === '/probe') { const r = await transcode.probe(FF, u.searchParams.get('u'), 8000); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r)); return; }
    const p = u.pathname.startsWith('/media/') ? path.join(MEDIA, u.pathname.slice(7)) : path.join(APP, u.pathname.slice(1) || 'index.html');
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(p);
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'access-control-allow-origin': '*' });
    if (ext === '.ts' && u.pathname.startsWith('/media/live')) {
      // als live: in echte tijd (bestand = 120 s)
      const data = fs.readFileSync(p); const rate = data.length / 120; let off = 0;
      const t = setInterval(() => { if (off >= data.length || res.destroyed) { clearInterval(t); res.end(); return; } res.write(data.slice(off, off + Math.ceil(rate / 10))); off += Math.ceil(rate / 10); }, 100);
      req.on('close', () => clearInterval(t));
      res.write(data.slice(0, Math.ceil(rate * 2))); off = Math.ceil(rate * 2);   // 2 s vooraf
      return;
    }
    fs.createReadStream(p).pipe(res);
  }).listen(PORT, '127.0.0.1', () => console.log('harness on ' + PORT + ', transcoder ' + tc.base));
});
