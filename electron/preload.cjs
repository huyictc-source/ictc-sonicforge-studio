const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('ictcDesktop', {
  isDesktop: true,
  platform: process.platform,
});
