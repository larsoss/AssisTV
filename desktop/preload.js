// Brug naar de app: alleen de toestel-ID voor de licentie (Windows MachineGuid), verder niets.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('UltimateIptvDesktop', {
  machineId: () => ipcRenderer.invoke('uiptv:machine-id'),
  platform: 'windows'
});
