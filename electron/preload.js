const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('redDreamDesktop', {
  isDesktop: true,
});
