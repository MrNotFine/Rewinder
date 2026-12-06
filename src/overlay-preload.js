const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', { on: fn => ipcRenderer.on('overlay', (_, d) => fn(d)), size: (w, h) => ipcRenderer.send('overlay-size', w, h) });
