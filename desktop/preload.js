// Brug naar de app: toestel-ID voor de licentie (Windows MachineGuid) en de lokale geluid-omzetter (ffmpeg).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('UltimateIptvDesktop', {
  machineId: () => ipcRenderer.invoke('uiptv:machine-id'),
  transcoder: () => ipcRenderer.invoke('uiptv:transcoder'),
  probe: (url) => ipcRenderer.invoke('uiptv:probe', url),
  platform: 'windows'
});
