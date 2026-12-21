// Сборка пакета для LG webOS (.ipk) из чистой копии — то же, что build-wgt.ps1 для Samsung, но на Node,
// без ares-cli и без Tizen Studio. Работает на Windows, macOS и Linux:
//
//   node tools/webos/build-ipk.js                         → .buildResult/<id>_<версия>_all.ipk
//   node tools/webos/build-ipk.js --defaults my-defaults.js
//   node tools/webos/build-ipk.js --out C:\temp\ultimateiptv.ipk
//
// Что делается:
//   1) в пакет идут только файлы плеера (index.html, css, js, libs, lang, images);
//   2) сборка -Legacy (tools/legacy/build-legacy.js): webOS 6 — это Chromium 79, без ?. и без gap у flex;
//   3) первым скриптом — js/platform/webos-shim.js (webapis.avplay → <video>, tizen.* → webOS);
//      <object type="application/avplayer"> заменяется на <video>;
//   4) config.xml → appinfo.json (та же версия), иконки 80/130 px;
//   5) .ipk = ar-архив (debian-binary, control.tar.gz, data.tar.gz), как его делает ares-package.
// Установка на телевизор с root (Homebrew Channel): tools/webos/install.ps1 или install.sh.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const APP_ID = 'com.ultimateiptvapp.player';
// JS-сервис приложения (Node на телевизоре): страница «Instellen met telefoon», tools/webos/service
const SERVICE_ID = APP_ID + '.service';
const SERVICE_FILES = ['services.json', 'package.json', 'service.js', 'phone-setup.js', 'phone-setup-page.js'];
const root = path.resolve(__dirname, '..', '..');

function arg(name) {
    const i = process.argv.indexOf('--' + name);
    return i > 0 ? process.argv[i + 1] : '';
}

function copyDir(src, dst) {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, e.name);
        const d = path.join(dst, e.name);
        if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
    }
}

function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }

// ───────────────────────── tar (ustar) и ar ─────────────────────────

function tarHeader(name, size, mode, type) {
    const h = Buffer.alloc(512, 0);
    let prefix = '';
    if (Buffer.byteLength(name) > 100) {
        const cut = name.lastIndexOf('/', name.length - 1 - 0);
        let i = cut;
        while (i > 0 && (Buffer.byteLength(name.slice(i + 1)) > 100 || Buffer.byteLength(name.slice(0, i)) > 155)) i = name.lastIndexOf('/', i - 1);
        if (i <= 0) throw new Error('tar: te lange naam ' + name);
        prefix = name.slice(0, i);
        name = name.slice(i + 1);
    }
    const put = (str, off, len) => h.write(str, off, Math.min(len, Buffer.byteLength(str)), 'utf8');
    const oct = (n, len) => (n.toString(8).padStart(len - 1, '0') + '\0');
    put(name, 0, 100);
    put(oct(mode, 8), 100, 8);
    put(oct(0, 8), 108, 8);
    put(oct(0, 8), 116, 8);
    put(oct(size, 12), 124, 12);
    put(oct(Math.floor(Date.now() / 1000), 12), 136, 12);
    h.fill(' ', 148, 156);
    put(type, 156, 1);
    put('ustar\0', 257, 6);
    put('00', 263, 2);
    put('root', 265, 32);
    put('root', 297, 32);
    put(prefix, 345, 155);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += h[i];
    put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
    return h;
}

/** entries: [{name, data?: Buffer, dir?: true}] → tar.gz */
function tarGz(entries) {
    const parts = [];
    for (const e of entries) {
        if (e.dir) {
            parts.push(tarHeader(e.name.endsWith('/') ? e.name : e.name + '/', 0, 0o755, '5'));
        } else {
            parts.push(tarHeader(e.name, e.data.length, 0o644, '0'));
            parts.push(e.data);
            const pad = (512 - (e.data.length % 512)) % 512;
            if (pad) parts.push(Buffer.alloc(pad, 0));
        }
    }
    parts.push(Buffer.alloc(1024, 0));
    return zlib.gzipSync(Buffer.concat(parts), { level: 9 });
}

function ar(files) {
    const parts = [Buffer.from('!<arch>\n')];
    const now = String(Math.floor(Date.now() / 1000));
    for (const f of files) {
        const head = (f.name + '/').padEnd(16) + now.padEnd(12) + '0'.padEnd(6) + '0'.padEnd(6) +
            '100644'.padEnd(8) + String(f.data.length).padEnd(10) + '`\n';
        parts.push(Buffer.from(head, 'ascii'), f.data);
        if (f.data.length % 2) parts.push(Buffer.from('\n'));
    }
    return Buffer.concat(parts);
}

/** Все файлы и папки в dir как записи tar с префиксом base (./usr/palm/…). */
function treeEntries(dir, base) {
    const out = [];
    const walk = (d, rel) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            const r = rel ? rel + '/' + e.name : e.name;
            const full = path.join(d, e.name);
            if (e.isDirectory()) { out.push({ name: base + '/' + r, dir: true }); walk(full, r); }
            else out.push({ name: base + '/' + r, data: fs.readFileSync(full) });
        }
    };
    walk(dir, '');
    return out;
}

// ───────────────────────── сборка ─────────────────────────

function main() {
    const cfg = fs.readFileSync(path.join(root, 'config.xml'), 'utf8');
    const version = (/<widget[^>]*\sversion="([\d.]+)"/.exec(cfg) || [])[1];
    if (!version || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('versie uit config.xml niet gevonden: ' + version);

    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'ultimateiptv-webos-'));
    try {
        for (const f of ['config.xml', 'index.html']) fs.copyFileSync(path.join(root, f), path.join(stage, f));
        for (const d of ['css', 'js', 'libs', 'lang', 'images']) if (fs.existsSync(path.join(root, d))) copyDir(path.join(root, d), path.join(stage, d));
        const defaults = arg('defaults');
        if (defaults) {
            fs.copyFileSync(path.resolve(defaults), path.join(stage, 'js', 'local-defaults.js'));
            console.log('standaardwaarden: ' + defaults);
        }

        // 2) legacy: ES5, polyfills, css-patches
        const legacyDir = path.join(root, 'tools', 'legacy');
        if (!fs.existsSync(path.join(legacyDir, 'node_modules'))) {
            const npm = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'],
                { cwd: legacyDir, stdio: 'inherit', shell: process.platform === 'win32' });
            if (npm.status) throw new Error('npm install in tools/legacy mislukt');
        }
        const leg = spawnSync(process.execPath, [path.join(legacyDir, 'build-legacy.js'), stage], { stdio: 'inherit' });
        if (leg.status) throw new Error('legacy-build mislukt');

        // 3) shim + <video>
        const shimPath = path.join(stage, 'js', 'platform', 'webos-shim.js');
        fs.writeFileSync(shimPath, fs.readFileSync(shimPath, 'utf8')
            .replace(/__APP_ID__/g, APP_ID).replace(/__APP_VERSION__/g, version));
        const indexPath = path.join(stage, 'index.html');
        let html = fs.readFileSync(indexPath, 'utf8');
        const before = html;
        html = html.replace(/<object id="av-player"[^>]*><\/object>/, '<video id="av-player"></video>');
        if (html === before) throw new Error('index.html: <object id="av-player"> niet gevonden');
        html = html.replace('<script src="libs/mqtt.min.js"></script>',
            '<script src="js/platform/webos-shim.js"></script>\n    <script src="libs/mqtt.min.js"></script>');
        if (!html.includes('js/platform/webos-shim.js')) throw new Error('index.html: plek voor de shim niet gevonden');
        // video staat onder de interface; achter de video is het zwart, niet het bureaublad van webOS
        html = html.replace('</head>', '<style>html{background:#000}</style>\n</head>');
        fs.writeFileSync(indexPath, html);

        // 4) appinfo.json en iconen
        fs.rmSync(path.join(stage, 'config.xml'));
        fs.copyFileSync(path.join(__dirname, 'icon-80.png'), path.join(stage, 'icon.png'));
        fs.copyFileSync(path.join(__dirname, 'icon-130.png'), path.join(stage, 'largeIcon.png'));
        fs.copyFileSync(path.join(root, 'store', 'lg', 'splash-1920x1080.png'), path.join(stage, 'splash.png'));
        fs.writeFileSync(path.join(stage, 'appinfo.json'), JSON.stringify({
            id: APP_ID,
            version,
            vendor: 'Ultimate IPTV',
            type: 'web',
            main: 'index.html',
            title: 'Ultimate IPTV',
            icon: 'icon.png',
            largeIcon: 'largeIcon.png',
            bgColor: '#0b0908',
            splashBackground: 'splash.png',
            appDescription: 'IPTV player for your own M3U and Xtream playlists',
            resolution: '1920x1080',
            // BACK (461) приходит в приложение, а не закрывает его
            disableBackHistoryAPI: true,
            requiredPermissions: ['audio.operation', 'time.query', 'devices', 'deviceid.query']
        }, null, 4));

        // 5) ipk
        const appBase = './usr/palm/applications/' + APP_ID;
        const pkgBase = './usr/palm/packages/' + APP_ID;
        const svcBase = './usr/palm/services/' + SERVICE_ID;
        const packageinfo = Buffer.from(JSON.stringify({
            app: APP_ID, id: APP_ID, loc_name: 'Ultimate IPTV', package_format_version: 2, vendor: 'Ultimate IPTV', version,
            services: [SERVICE_ID]
        }, null, 4));
        const svcDir = path.join(__dirname, 'service');
        const svcFiles = SERVICE_FILES.map(f => ({ name: svcBase + '/' + f, data: fs.readFileSync(path.join(svcDir, f)) }));
        const d = name => ({ name, dir: true });
        const data = tarGz([d('./usr'), d('./usr/palm'), d('./usr/palm/applications'), d(appBase)]
            .concat(treeEntries(stage, appBase),
                [d('./usr/palm/services'), d(svcBase)], svcFiles,
                [d('./usr/palm/packages'), d(pkgBase), { name: pkgBase + '/packageinfo.json', data: packageinfo }]));
        let size = 0;
        (function sum(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) sum(f); else size += fs.statSync(f).size; } })(stage);
        const control = tarGz([{ name: './control', data: Buffer.from([
            'Package: ' + APP_ID,
            'Version: ' + version,
            'Section: misc',
            'Priority: optional',
            'Architecture: all',
            'Installed-Size: ' + Math.ceil(size / 1024),
            'Maintainer: Ultimate IPTV',
            'Description: Ultimate IPTV IPTV player (webOS)',
            'webOS-Package-Format-Version: 2',
            'webOS-Packager-Version: ultimateiptv-build-ipk',
            ''
        ].join('\n')) }]);
        const ipk = ar([
            { name: 'debian-binary', data: Buffer.from('2.0\n') },
            { name: 'control.tar.gz', data: control },
            { name: 'data.tar.gz', data }
        ]);
        const out = path.resolve(arg('out') || path.join(root, '.buildResult', APP_ID + '_' + version + '_all.ipk'));
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, ipk);
        console.log('pakket: ' + out + ' (' + Math.round(ipk.length / 1024) + ' KB)');
        if (arg('keep-stage')) { copyDir(stage, path.resolve(arg('keep-stage'))); console.log('stage: ' + arg('keep-stage')); }
    } finally {
        rmrf(stage);
    }
}

try { main(); } catch (e) { console.error(e.message); process.exit(1); }
