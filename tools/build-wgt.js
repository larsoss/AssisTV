// Samsung (Tizen) pakket zonder Tizen Studio: een .wgt zonder handtekening, voor de installer (installer/),
// die het op de pc ondertekent met het Samsung-certificaat van de tv en installeert.
//   node tools/build-wgt.js [--out pad.wgt] [--no-legacy]
// Standaard met de legacy-stap (ES5 + polyfills) zodat ook oudere Samsung-tv's (Tizen 3–5) werken.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : ''; };
const legacy = process.argv.indexOf('--no-legacy') < 0;
const out = path.resolve(arg('out') || path.join(root, '.buildResult', 'UltimateIPTV-samsung-unsigned.wgt'));
const stage = fs.mkdtempSync(path.join(require('os').tmpdir(), 'wgt-'));

function copy(src, dst) {
    const st = fs.statSync(src);
    if (st.isDirectory()) {
        fs.mkdirSync(dst, { recursive: true });
        for (const e of fs.readdirSync(src)) {
            if (e === 'platform' && path.basename(src) === 'js') continue;   // LG-laag hoort niet in de Samsung-build
            copy(path.join(src, e), path.join(dst, e));
        }
    } else if (!/\.md$/i.test(src)) fs.copyFileSync(src, dst);
}
for (const f of ['config.xml', 'index.html', 'icon.png']) copy(path.join(root, f), path.join(stage, f));
for (const d of ['css', 'js', 'libs', 'lang', 'images']) if (fs.existsSync(path.join(root, d))) copy(path.join(root, d), path.join(stage, d));

if (legacy) {
    const lt = path.join(root, 'tools', 'legacy');
    if (!fs.existsSync(path.join(lt, 'node_modules'))) {
        const r = spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: lt, stdio: 'inherit', shell: process.platform === 'win32' });
        if (r.status) { console.error('npm install in tools/legacy mislukt'); process.exit(1); }
    }
    const r = spawnSync(process.execPath, [path.join(lt, 'build-legacy.js'), stage], { stdio: 'inherit' });
    if (r.status) { console.error('legacy-stap mislukt'); process.exit(1); }
}

// zip (zelfde methode als de webOS-build: zonder externe tools)
const zipFiles = [];
(function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) walk(f); else zipFiles.push(f);
    }
})(stage);
let JSZip;
try { JSZip = require(path.join(root, 'installer', 'node_modules', 'jszip')); } catch (e) { console.error('jszip ontbreekt: npm install in installer/'); process.exit(1); }
const zip = new JSZip();
for (const f of zipFiles) zip.file(path.relative(stage, f).split(path.sep).join('/'), fs.readFileSync(f));
zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }).then((buf) => {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buf);
    fs.rmSync(stage, { recursive: true, force: true });
    console.log('Samsung-pakket (zonder handtekening): ' + out + ' (' + Math.round(buf.length / 1024) + ' KB, ' + zipFiles.length + ' bestanden)');
});
