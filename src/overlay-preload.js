const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', { on: fn => ipcRenderer.on('overlay', (_, d) => fn(d)) });
