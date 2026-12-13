const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = name => arg => ipcRenderer.invoke(name, arg);
contextBridge.exposeInMainWorld('rewinder', {
  pick: call('pick'), pickFolder: call('pickFolder'), expand: call('expand'), folder: call('folder'),
  probe: call('probe'), compress: call('compress'), cancel: call('cancel'),
  reveal: call('reveal'), flash: call('flash'),
  version: call('app:version'), gameExe: call('games:exe'), gameArt: (label, exe) => ipcRenderer.invoke('games:art', label, exe), setTitleBar: call('ui:titlebar'), onResizing: fn => ipcRenderer.on('ui-resizing', (_, r) => fn(r)), updateCheck: call('update:check'), deckState: call('streamdeck:state'), captureMethod: call('capture:method'), restart: call('app:restart'), deckInstall: call('streamdeck:install'), deckEnable: call('streamdeck:enable'), updateInfo: call('update:info'), updateInstall: call('update:install'), onUpdate: fn => ipcRenderer.on('update-available', (_, u) => fn(u)), gameIcon: call('games:icon'), setMini: call('ui:mini'), onMini: fn => ipcRenderer.on('ui-mini', (_, m) => fn(m)),
  pathFor: file => webUtils.getPathForFile(file),
  onProgress: fn => ipcRenderer.on('progress', (_, p) => fn(p)),
  onAddFiles: fn => ipcRenderer.on('add-files', (_, files) => fn(files)),
  // clipping
  replayState: call('replay:state'), replayStart: call('replay:start'), replayStop: call('replay:stop'), replaySave: call('replay:save'),
  replayMark: call('replay:mark'), markSave: call('replay:markSave'), markDrop: call('replay:markDrop'), storageInfo: call('storage:info'), storageClean: (days, dry) => ipcRenderer.invoke('storage:clean', days, !!dry), clipDiscord: call('clips:discord'), montage: call('clips:montage'), setWidget: call('ui:widget'),
  settingsGet: call('settings:get'), settingsSet: call('settings:set'), sources: call('sources'),
  clips: call('clips:list'), clipMeta: call('clips:meta'), clipOpen: call('clips:open'), clipsFolder: call('clips:folder'),
  clipDelete: call('clips:delete'), clipRename: (f, name) => ipcRenderer.invoke('clips:rename', f, name), clipFav: (f, on) => ipcRenderer.invoke('clips:fav', f, !!on), clipCopy: call('clips:copy'), pickClipsDir: call('clips:setfolder'),
  onReplayState: fn => ipcRenderer.on('replay-state', (_, s) => fn(s)),
  onReplayEvent: fn => ipcRenderer.on('replay-event', (_, e) => fn(e)),
  onNavigate: fn => ipcRenderer.on('navigate', (_, p) => fn(p)),
  onClipSound: fn => ipcRenderer.on('clip-sound', () => fn()),
  onUi: fn => ipcRenderer.on('ui-state', (_, u) => fn(u)),
  clipTracks: call('clips:tracks'), clipTrackData: (f, file) => ipcRenderer.invoke('clips:trackdata', f, file), clipEdit: call('clips:edit')
});
