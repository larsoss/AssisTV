// Zet de app klaar voor de Windows-versie: de webOS-build (zelfde look en code) + desktop-shim + hls.js/mpegts.js
// in desktop/app. Daarna: cd desktop && npx electron-builder --win nsis --x64  (of: npm run dist)
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..', '..');
const desk = path.join(root, 'desktop');
const app = path.join(desk, 'app');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uiptv-desk-'));

const r = spawnSync(process.execPath, [path.join(root, 'tools', 'webos', 'build-ipk.js'), '--out', path.join(tmp, 'x.ipk'), '--keep-stage', path.join(tmp, 'stage')], { stdio: 'inherit' });
if (r.status) process.exit(r.status);
fs.rmSync(app, { recursive: true, force: true });
fs.cpSync(path.join(tmp, 'stage'), app, { recursive: true });
for (const f of ['appinfo.json', 'largeIcon.png', 'splash.png']) fs.rmSync(path.join(app, f), { force: true });
fs.copyFileSync(path.join(root, 'docs', 'logo', 'ultimateiptv-512.png'), path.join(app, 'icon.png'));

// bibliotheken voor HLS en MPEG-TS
const libs = [['hls.js', 'dist/hls.min.js', 'hls.min.js'], ['mpegts.js', 'dist/mpegts.js', 'mpegts.js']];
for (const [pkg, file, name] of libs) {
  const src = path.join(desk, 'node_modules', pkg, file);
  if (!fs.existsSync(src)) { console.error('ontbreekt: ' + src + ' — eerst npm install in desktop/'); process.exit(1); }
  fs.copyFileSync(src, path.join(app, 'libs', name));
}
fs.copyFileSync(path.join(root, 'js', 'platform', 'desktop-shim.js'), path.join(app, 'js', 'platform', 'desktop-shim.js'));
const idx = path.join(app, 'index.html');
let html = fs.readFileSync(idx, 'utf8');
const shim = '<script src="js/platform/webos-shim.js"></script>';
if (!html.includes(shim)) { console.error('index.html: webos-shim niet gevonden'); process.exit(1); }
html = html.replace(shim, '<script src="libs/hls.min.js"></script>\n    <script src="libs/mpegts.js"></script>\n    <script src="js/platform/desktop-shim.js"></script>\n    ' + shim);
fs.writeFileSync(idx, html);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('desktop/app klaar');
