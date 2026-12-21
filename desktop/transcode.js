// Geluid dat Chromium niet kan afspelen (AC3/Dolby Digital, E-AC3, DTS, MP2, …) omzetten naar AAC met ffmpeg,
// alleen op deze pc. Het beeld gaat ongewijzigd door (-c:v copy), dus weinig rekenwerk.
//   GET /tc?u=<stream>&ss=<seconden>  → MPEG-TS (H.264/H.265 + AAC stereo), afgespeeld via mpegts.js
//   probe(url) → {audio: 'ac3', video: 'h264', duration: 5400}
// Los van Electron, zodat het ook in een gewone Node-test werkt (tools/desktop/transcode-test.py).
'use strict';
const http = require('http');
const { spawn } = require('child_process');

const BAD_AUDIO = ['ac3', 'eac3', 'dts', 'truehd', 'mlp', 'mp2', 'mp1', 'pcm_bluray', 'pcm_dvd', 'dca'];
// beeld dat Chromium wel kan (wordt ongewijzigd doorgegeven); al het andere (MPEG-2, MPEG-4/Xvid, VC-1) → H.264 (OpenH264)
const GOOD_VIDEO = ['h264', 'hevc', 'vp9', 'av1', 'vp8'];

function inputArgs(url) {
  const a = ['-hide_banner', '-nostdin'];
  if (/^https?:/i.test(url)) a.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-user_agent', 'Mozilla/5.0 UltimateIPTV');
  return a;
}

/** ffmpeg -i <url>: welke audio/video en hoe lang (0 = live/onbekend). */
function probe(ffmpeg, url, timeoutMs) {
  return new Promise((resolve) => {
    let err = '';
    let done = false;
    const p = spawn(ffmpeg, inputArgs(url).concat(['-t', '0', '-i', url, '-f', 'null', '-']), { windowsHide: true });
    const finish = () => {
      if (done) return;
      done = true;
      try { p.kill(); } catch (e) { /* al klaar */ }
      const audio = (err.match(/Stream #\d+:\d+[^:]*: Audio: (\w+)/) || [])[1] || '';
      const video = (err.match(/Stream #\d+:\d+[^:]*: Video: (\w+)/) || [])[1] || '';
      const d = err.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
      const duration = d ? (+d[1]) * 3600 + (+d[2]) * 60 + parseFloat(d[3]) : 0;
      const badVideo = !!video && GOOD_VIDEO.indexOf(video) < 0;
      resolve({ audio, video, duration, badVideo, needsTranscode: BAD_AUDIO.indexOf(audio) >= 0 || badVideo });
    };
    p.stderr.on('data', (c) => { err += c; if (err.length > 200000) finish(); });
    p.on('close', finish);
    p.on('error', finish);
    setTimeout(finish, timeoutMs || 8000);
  });
}

/** Lokale server op 127.0.0.1 (willekeurige poort). → Promise<{base, close()}> */
function startServer(ffmpeg, log) {
  log = log || function () {};
  const running = new Set();
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname !== '/tc') { res.writeHead(404); res.end(); return; }
    const src = u.searchParams.get('u') || '';
    const ss = Math.max(0, parseFloat(u.searchParams.get('ss') || '0') || 0);
    if (!/^(https?|file):/i.test(src) && !/^[a-z]:\\/i.test(src) && src[0] !== '/') { res.writeHead(400); res.end(); return; }
    // beeld alleen omzetten als het moet (MPEG-2 e.d.); de app geeft v=1 mee als dat al bekend is
    let reencode = u.searchParams.get('v') === '1';
    if (u.searchParams.get('v') === null) { const info = await probe(ffmpeg, src, 6000); reencode = !!info.badVideo; }
    const args = inputArgs(src);
    if (ss > 0) args.push('-ss', String(ss));
    args.push('-i', src, '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn');
    if (reencode) args.push('-c:v', 'libopenh264', '-b:v', '4M', '-maxrate', '6M', '-g', '50', '-pix_fmt', 'yuv420p');
    else args.push('-c:v', 'copy');
    args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2',
      '-f', 'mpegts', '-mpegts_flags', '+resend_headers', '-muxdelay', '0', 'pipe:1');
    const p = spawn(ffmpeg, args, { windowsHide: true });
    running.add(p);
    log('transcode start ' + (ss ? '@' + ss + 's ' : '') + src.replace(/\/\/[^/]*@/, '//***@').slice(0, 80));
    res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    p.stdout.pipe(res);
    let errTail = '';
    p.stderr.on('data', (c) => { errTail = (errTail + c).slice(-2000); });
    const stop = () => { try { p.kill('SIGKILL'); } catch (e) { /* al weg */ } };
    req.on('close', stop);
    res.on('close', stop);
    p.on('close', (code) => { running.delete(p); if (code && code !== 255) log('transcode exit ' + code + ': ' + errTail.slice(-300)); try { res.end(); } catch (e) { /* al dicht */ } });
    p.on('error', (e) => { log('ffmpeg: ' + e.message); try { res.end(); } catch (x) { /* al dicht */ } });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const base = 'http://127.0.0.1:' + server.address().port;
      resolve({ base, close: () => { running.forEach((p) => { try { p.kill('SIGKILL'); } catch (e) { /* weg */ } }); server.close(); } });
    });
  });
}

module.exports = { probe, startServer, BAD_AUDIO };
