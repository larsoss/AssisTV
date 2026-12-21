// Ultimate IPTV voor Windows: dezelfde app als op de tv (app/ = de webOS-build met desktop-shim.js), in een venster.
// Het tv-scherm is 1920×1080; het venster schaalt mee (zoom), altijd 16:9. F11 of Alt+Enter = volledig scherm.
'use strict';
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { execFile } = require('child_process');
const fs = require('fs');
const transcode = require('./transcode.js');

// ffmpeg (meegeleverd in resources/ffmpeg) voor Dolby/AC3/DTS/MP2-geluid → AAC
const FFMPEG = app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe') : path.join(__dirname, 'ffmpeg', 'ffmpeg.exe');
let tc = null;
function transcoder() {
  if (!fs.existsSync(FFMPEG)) return Promise.resolve(null);
  if (!tc) tc = transcode.startServer(FFMPEG, (m) => console.log('[transcode] ' + m));
  return tc.then((t) => t.base);
}
ipcMain.handle('uiptv:transcoder', () => transcoder());
ipcMain.handle('uiptv:probe', (e, url) => (fs.existsSync(FFMPEG) ? transcode.probe(FFMPEG, String(url), 8000) : null));

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;

function machineId() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') { resolve(''); return; }
    execFile('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { windowsHide: true }, (err, out) => {
      const m = !err && String(out).match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]+)/);
      resolve(m ? m[1].toLowerCase() : '');
    });
  });
}
ipcMain.handle('uiptv:machine-id', () => machineId());

function fit() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  win.webContents.setZoomFactor(Math.max(0.25, Math.min(w / 1920, h / 1080)));
}

function create() {
  win = new BrowserWindow({
    width: 1280, height: 720, minWidth: 640, minHeight: 360,
    backgroundColor: '#0b0908', title: 'Ultimate IPTV', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, 'app', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // playlists, gidsen en streams komen van andere servers zonder CORS-headers (op de tv mag dat ook)
      webSecurity: false,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false
    }
  });
  win.setAspectRatio(16 / 9);
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.once('ready-to-show', () => { fit(); win.show(); });
  win.on('resize', fit);
  win.webContents.on('did-finish-load', fit);
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'F12' && input.control && input.shift) win.webContents.toggleDevTools();
  });
  // links (bijv. hulp) in de gewone browser openen, niet in de app
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  // de app sluit zichzelf met window.close() (RETURN → "App sluiten?")
  win.on('closed', () => { win = null; });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(create);
app.on('window-all-closed', () => { if (tc) tc.then((t) => t.close()); app.quit(); });
