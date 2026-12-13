// Desktop widget: a small always-on-top bar (buffer state, Save, Mark, open Rewinder) for a second monitor
// or a corner of the screen. Drag it anywhere; it remembers where it was.
const { BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');
const settings = require('./settings');

let win = null, timer = null, deps = null, saveT = null;
const W = 380, H = 52;

function place() {
  const u = settings.get().ui;
  if (Number.isFinite(u.widgetX) && Number.isFinite(u.widgetY)) {
    const d = screen.getDisplayNearestPoint({ x: u.widgetX + 20, y: u.widgetY + 20 }).workArea;
    return { x: Math.min(Math.max(u.widgetX, d.x), d.x + d.width - W), y: Math.min(Math.max(u.widgetY, d.y), d.y + d.height - H) };
  }
  const a = screen.getPrimaryDisplay().workArea;
  return { x: a.x + a.width - W - 24, y: a.y + a.height - H - 24 };
}
function state() {
  const s = deps.replay.status(), r = settings.get().replay;
  return { ...s, marks: deps.replay.marks().length, markOn: !!r.markKey && r.markKeep > 0, markKey: r.markKey };
}
function send() { if (win && !win.isDestroyed()) win.webContents.send('widget', state()); }
function open() {
  if (win && !win.isDestroyed()) return;
  const p = place();
  win = new BrowserWindow({
    x: p.x, y: p.y, width: W, height: H, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, title: 'Rewinder widget',
    webPreferences: { preload: path.join(__dirname, 'widget-preload.js'), contextIsolation: true, sandbox: true }
  });
  win.setAlwaysOnTop(true, 'floating');
  win.loadFile(path.join(__dirname, 'widget.html'));
  win.once('ready-to-show', () => { win.showInactive(); send(); });
  win.on('moved', () => {
    clearTimeout(saveT); saveT = setTimeout(() => { if (!win || win.isDestroyed()) return; const b = win.getBounds(); settings.set({ ui: { widgetX: b.x, widgetY: b.y } }); }, 400);
  });
  win.on('closed', () => { win = null; clearInterval(timer); timer = null; });
  clearInterval(timer); timer = setInterval(send, 1000);
}
function close() { if (win && !win.isDestroyed()) win.destroy(); win = null; clearInterval(timer); timer = null; }
function sync() { if (settings.get().ui.widget) open(); else close(); }

function init(d) {
  deps = d;
  ipcMain.handle('widget:act', async (e, act) => {
    if (!win || e.sender !== win.webContents) return null;
    if (act === 'save') return deps.replay.save();
    if (act === 'mark') return deps.replay.mark();
    if (act === 'start') return deps.replay.startBuffer();
    if (act === 'stop') return deps.replay.stopBuffer();
    if (act === 'open') return deps.showWindow();
    if (act === 'hide') { settings.set({ ui: { widget: false } }); close(); deps.changed(); return true; }
    return null;
  });
  ipcMain.handle('ui:widget', (_, on) => { settings.set({ ui: { widget: !!on } }); sync(); deps.changed(); return !!on; });
  sync();
}
module.exports = { init, sync, isOpen: () => !!win, window: () => win };
