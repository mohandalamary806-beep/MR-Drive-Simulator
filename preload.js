const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('hd', {
  quit: () => ipcRenderer.send('quit'),
  setFullscreen: (on) => ipcRenderer.invoke('set-fullscreen', on),
  isFullscreen: () => ipcRenderer.invoke('is-fullscreen'),
  platform: process.platform,
});
