const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ictcDesktop', {
  isDesktop: true,
  platform: process.platform,
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  encryptSecret: (plainText) => ipcRenderer.invoke('secret:encrypt', plainText),
  decryptSecret: (stored) => ipcRenderer.invoke('secret:decrypt', stored),
  onUpdaterStatus: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('updater:status', listener);
    return () => ipcRenderer.removeListener('updater:status', listener);
  },
});
