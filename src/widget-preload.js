const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('widget', {
  on: fn => ipcRenderer.on('widget', (_, s) => fn(s)),
  act: a => ipcRenderer.invoke('widget:act', a)
});
