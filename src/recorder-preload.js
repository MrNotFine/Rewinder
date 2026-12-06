const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('recorder', {
  onStart: fn => ipcRenderer.on('rec-start', (_, cfg) => fn(cfg)),
  onStop: fn => ipcRenderer.on('rec-stop', () => fn()),
  chunk: buf => ipcRenderer.send('rec:chunk', buf),
  track: (id, label, kind, buf) => ipcRenderer.send('rec:track', id, label, kind, buf),
  warn: (kind, msg) => ipcRenderer.send('rec:warn', String(kind), String(msg)),
  started: info => ipcRenderer.send('rec:started', info),
  error: msg => ipcRenderer.send('rec:error', String(msg)),
  stopped: () => ipcRenderer.send('rec:stopped')
});
