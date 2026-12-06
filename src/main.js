const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Tray, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
require('./migrate').run();   // first start after the app was renamed: bring settings and clips along

const settings = require('./settings');

// How the screen is captured on Windows:
//  - Windows Graphics Capture: smooth on high refresh-rate monitors (and with G-Sync / FreeSync); Windows 10 draws a yellow border.
//  - Desktop Duplication: no border on Windows 10, but on fast monitors it can make the mouse stutter or flicker.
// "Automatic" picks Graphics Capture on Windows 11 and Desktop Duplication on Windows 10. Chromium reads this at start-up only.
const WIN11 = process.platform === 'win32' && (Number(require('os').release().split('.')[2]) || 0) >= 22000;
const CAPTURE = (() => { let m = 'auto'; try { m = settings.get().replay.captureMethod; } catch {} return m === 'wgc' || m === 'dxgi' ? m : (WIN11 ? 'wgc' : 'dxgi'); })();
// How the window is drawn. "Compatible" stops Chromium handing its frames to Windows as a flip-model surface,
// which on some fast or variable-refresh (G-Sync / FreeSync) monitors makes the screen flicker and the mouse lag.
// "Software" draws without the graphics card at all (slowest, last resort). Read at start-up only.
const GFX = (() => { let g = 'auto'; try { g = settings.get().ui.graphics; } catch {} return g === 'compat' || g === 'software' ? g : 'auto'; })();
const disabled = [];
if (process.platform === 'win32' && CAPTURE === 'dxgi') disabled.push('AllowWgcScreenCapturer');
if (GFX === 'compat') { app.commandLine.appendSwitch('disable-direct-composition'); disabled.push('DirectCompositionVideoOverlays'); }
if (GFX === 'software') app.disableHardwareAcceleration();
if (disabled.length) app.commandLine.appendSwitch('disable-features', disabled.join(','));   // one list: a second switch would replace the first
ipcMain.handle('gfx:info', () => { let hz = []; try { hz = screen.getAllDisplays().map(d => Math.round(d.displayFrequency || 0)).filter(Boolean); } catch {} return { active: GFX, hz }; });
ipcMain.handle('capture:method', () => ({ active: CAPTURE, win11: WIN11, windows: process.platform === 'win32' }));
ipcMain.handle('app:restart', () => { app.relaunch(); quitting = true; app.quit(); });
const { probe, compress } = require('./encoder');
const Plan = require('./plan');
const replay = require('./replay');

const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const ffmpeg = process.env.REWINDER_FFMPEG ||
  (app.isPackaged ? path.join(process.resourcesPath, 'bin', exe) : path.join(__dirname, '..', 'bin', exe));
const MEDIA = new Set([...Plan.EXTS.video, ...Plan.EXTS.audio]);
let win, job = null, tray = null, quitting = false;

/* ---------- errors never crash Rewinder: they are written to rewinder.log in the app's data folder ---------- */
function logError(kind, err) {
  try {
    const f = path.join(app.getPath('userData'), 'rewinder.log'), line = `${new Date().toISOString()} ${kind}: ${(err && (err.stack || err.message)) || err}\n`;
    try { if (fs.statSync(f).size > 512 * 1024) fs.renameSync(f, f + '.old'); } catch {}
    fs.appendFileSync(f, line);
  } catch {}
}
process.on('uncaughtException', e => logError('error', e));
process.on('unhandledRejection', e => logError('promise', e));
app.on('child-process-gone', (_, d) => { if (d.reason !== 'clean-exit') logError('process', `${d.type} ${d.reason} (${d.exitCode})`); });

/* ---------- UI size: scales with the screen (a 2560x1440 monitor gets about 135%), adjustable with Ctrl + / Ctrl - ---------- */
const STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.35, 1.5, 1.75, 2, 2.5, 3];
const autoZoomFor = display => Math.min(2, Math.max(1, Math.round(display.size.height / 1080 * 20) / 20));
// "Automatic" also shrinks back towards 100% in a small window, so the layout always gets about 1300 px to work with.
const DESIGN_WIDTH = 1300, DESIGN_HEIGHT = 880;
function zoomNow() {
  if (mini) return 1;   // the mini window is laid out for exactly 400 x 500
  const u = settings.get().ui; if (u.zoom !== 'auto') return u.zoom;
  try {
    const live = win && !win.isDestroyed(), byScreen = autoZoomFor(live ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay());
    if (!live) return byScreen;
    const cb = win.getContentBounds();
    const byWindow = Math.floor(Math.min(cb.width / DESIGN_WIDTH, cb.height / DESIGN_HEIGHT) * 20) / 20;
    return Math.max(1, Math.min(byScreen, byWindow));
  } catch { return 1; }
}
// Visual effects: blur and soft shadows cost the graphics card a redraw on every hover change, and a
// 240-280 Hz screen asks for that four times as often as 60 Hz. "auto" switches them off when the window
// sits on a screen faster than 144 Hz (and in Software drawing mode); "full"/"reduced" force either way.
const LITE_HZ = 144;
function windowHz() {
  if (process.env.REWINDER_FAKE_HZ) return +process.env.REWINDER_FAKE_HZ;
  try { const d = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay(); return Math.round(d.displayFrequency || 0); } catch { return 0; }
}
function effectsLite(u) {
  if (u.effects === 'reduced') return true;
  if (u.effects === 'full') return false;
  return GFX === 'software' || windowHz() > LITE_HZ;
}
function applyUi() {
  const u = settings.get().ui;
  if (win && !win.isDestroyed()) { win.webContents.setZoomFactor(zoomNow()); send('ui-state', { zoom: zoomNow(), auto: u.zoom === 'auto', launch: u.launch, effects: u.effects || 'auto', lite: effectsLite(u), hz: windowHz() }); }
  if (app.isPackaged) { try { app.setLoginItemSettings({ openAtLogin: u.launch, args: u.launch ? ['--hidden'] : [] }); } catch {} }
}
function stepZoom(dir) {
  const cur = zoomNow(); let next;
  if (dir === 0) next = 'auto';
  else if (dir > 0) next = STEPS.find(z => z > cur + 0.01) || STEPS[STEPS.length - 1];
  else next = [...STEPS].reverse().find(z => z < cur - 0.01) || STEPS[0];
  settings.set({ ui: { zoom: next } }); applyUi();
}

// Rewinder's own icon for the window, taskbar button and notifications (instead of Electron's).
const APP_ICON = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

function create(hidden) {
  const wa = screen.getPrimaryDisplay().workArea, z = zoomNow();
  win = new BrowserWindow({
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#151516', symbolColor: '#ceced2', height: 34 },
    width: Math.round(Math.min(1500, wa.width * 0.96)), height: Math.round(Math.min(950, wa.height * 0.96)), minWidth: 420, minHeight: 560,
    backgroundColor: '#111112', title: 'Rewinder', show: !hidden, icon: APP_ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), spellcheck: false, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', applyUi);
  let moved = 0; win.on('moved', () => { clearTimeout(moved); moved = setTimeout(applyUi, 200); });
  let lastZoom = 0; const onResize = () => { const z = zoomNow(); if (Math.abs(z - lastZoom) > 0.001) { lastZoom = z; applyUi(); } };
  let sized = 0, resizing = false;
  win.on('resize', () => shapeMini());
  win.on('maximize', () => shapeMini()); win.on('unmaximize', () => shapeMini());
  win.on('enter-full-screen', () => shapeMini()); win.on('leave-full-screen', () => shapeMini());
  win.once('ready-to-show', () => shapeMini()); setTimeout(shapeMini, 500);
  win.on('resize', () => {
    if (!resizing) { resizing = true; send('ui-resizing', true); }
    clearTimeout(sized); sized = setTimeout(() => { resizing = false; send('ui-resizing', false); onResize(); }, 160);
  });
  win.on('maximize', onResize); win.on('unmaximize', onResize);
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown' || !(i.control || i.meta) || i.alt) return;
    if (i.key === '=' || i.key === '+') { e.preventDefault(); stepZoom(1); }
    else if (i.key === '-' || i.key === '_') { e.preventDefault(); stepZoom(-1); }
    else if (i.key === '0') { e.preventDefault(); stepZoom(0); }
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.once('did-finish-load', () => sendArgs(process.argv.slice(app.isPackaged ? 1 : 2)));
  // While the replay buffer runs, closing the window keeps Rewinder alive in the tray.
  win.on('close', e => {
    if (quitting || !settings.get().replay.tray || !replay.isRunning()) return;
    e.preventDefault(); win.hide();
  });
  // If the window's page ever crashes or hangs, load it again instead of leaving a blank window.
  win.webContents.on('render-process-gone', (_, d) => { logError('window', d.reason); if (d.reason !== 'clean-exit' && !quitting) setTimeout(() => { try { if (win && !win.isDestroyed()) win.reload(); } catch {} }, 500); });
  win.on('unresponsive', () => logError('window', 'not responding'));
}
function showWindow() { if (!win || win.isDestroyed()) create(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
function makeTray() {
  try {
    tray = new Tray(path.join(__dirname, 'assets', process.platform === 'win32' ? 'tray.ico' : 'tray.png'));
    tray.setToolTip('Rewinder');
    const refresh = () => tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Rewinder', click: showWindow },
      { label: 'Save clip now', enabled: replay.isRunning(), click: () => replay.saveClip() },
      { label: replay.isRunning() ? 'Stop replay buffer' : 'Start replay buffer', click: () => (replay.isRunning() ? replay.stop() : replay.start()) },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit(); } }
    ]));
    refresh(); tray.on('click', showWindow); tray.on('double-click', showWindow);
    setInterval(refresh, 2000);
  } catch { tray = null; }
}

// Files given on the command line ("Open with", Send to, drag onto the exe).
function sendArgs(args) {
  if (!(app.isPackaged || process.env.REWINDER_ARGS)) return;
  const files = args.filter(a => !a.startsWith('--') && fs.existsSync(a)).map(a => path.resolve(a));
  if (files.length && win && !win.isDestroyed()) win.webContents.send('add-files', expand(files));
}

// Folders become the media files inside them (up to 3 levels deep, 300 files).
function expand(paths) {
  const out = [];
  const walk = (p, depth, explicit) => {
    if (out.length >= 300) return;
    let st; try { st = fs.statSync(p); } catch { return; }
    if (st.isFile()) {
      if (explicit || MEDIA.has(path.extname(p).slice(1).toLowerCase())) out.push(p);
    } else if (st.isDirectory() && depth < 3) {
      let names; try { names = fs.readdirSync(p).sort(); } catch { return; }
      for (const n of names) walk(path.join(p, n), depth + 1, false);
    }
  };
  for (const p of paths) walk(p, 0, true);
  return out;
}

ipcMain.handle('pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Video and audio', extensions: [...Plan.EXTS.video, ...Plan.EXTS.audio] },
      { name: 'Videos', extensions: Plan.EXTS.video },
      { name: 'Audio', extensions: Plan.EXTS.audio },
      { name: 'All files', extensions: ['*'] }
    ]
  });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? [] : expand(r.filePaths);
});
ipcMain.handle('expand', (_, paths) => expand(Array.isArray(paths) ? paths : []));
ipcMain.handle('folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('probe', async (_, file) => {
  try { return { ...(await probe(ffmpeg, file)), url: pathToFileURL(file).href }; }
  catch (e) { return { error: e.code === 'ENOENT' ? 'File or FFmpeg not found.' : e.message }; }
});
ipcMain.handle('compress', async (e, options) => {
  if (job) return { error: 'A file is already being processed.' };
  job = { cancelled: false };
  try {
    return await compress(ffmpeg, options, job, p => {
      if (!win.isDestroyed()) { win.setProgressBar(p.percent / 100); e.sender.send('progress', p); }
    });
  } catch (err) {
    return err.message === 'cancelled' ? { cancelled: true } : { error: err.message };
  } finally {
    job = null;
    if (!win.isDestroyed()) win.setProgressBar(-1);
  }
});
function cancel() { if (job) { job.cancelled = true; if (job.child) job.child.kill(); } }
ipcMain.handle('cancel', cancel);
ipcMain.handle('reveal', (_, file) => { if (typeof file === 'string' && fs.existsSync(file)) shell.showItemInFolder(file); });
ipcMain.handle('app:version', () => app.getVersion());
// The window buttons (minimise, maximise, close) are drawn by Windows in Rewinder's colours.
ipcMain.handle('ui:titlebar', (_, c) => {
  const ok = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  if (win && !win.isDestroyed() && c && ok(c.color) && ok(c.symbol)) try { win.setTitleBarOverlay({ color: c.color, symbolColor: c.symbol, height: 34 }); } catch {}
});
// Mini mode: a small always-on-top window (layout D). The normal size comes back when leaving it.
let normalBounds = null, wasMax = false, mini = false;
// Windows 11 rounds every window's corners itself. Windows 10 doesn't, so there the window is cut to a rounded shape
// (not while maximised or full screen, where corners should be square).
const ROUND_BY_HAND = process.platform === 'win32' && (Number(require('os').release().split('.')[2]) || 0) < 22000;
function roundedShape(w, h, r = 10) {
  const rects = [];
  for (let y = 0; y < r; y++) {
    const inset = Math.ceil(r - Math.sqrt(r * r - (r - y - 0.5) ** 2));
    rects.push({ x: inset, y, width: w - inset * 2, height: 1 }, { x: inset, y: h - 1 - y, width: w - inset * 2, height: 1 });
  }
  rects.push({ x: 0, y: r, width: w, height: h - r * 2 });
  return rects;
}
function shapeMini() {
  if (!ROUND_BY_HAND || !win || win.isDestroyed()) return;
  try {
    if (!win.isMaximized() && !win.isFullScreen()) { const [w, h] = win.getSize(); win.setShape(roundedShape(w, h, mini ? 10 : 8)); }
    else win.setShape([]);
  } catch {}
}
ipcMain.handle('ui:mini', (_, on) => {
  if (!win || win.isDestroyed()) return false;
  on = !!on; if (on === mini) return mini;
  if (on) {
    // Remember the normal (restored) size even when maximised, so un-maximising later never lands on the mini size.
    wasMax = win.isMaximized(); normalBounds = win.getNormalBounds(); if (wasMax) win.unmaximize();
    const wa = screen.getDisplayMatching(win.getBounds()).workArea, w = 400, h = 500;
    win.setMinimumSize(340, 440); win.setBounds({ x: wa.x + wa.width - w - 24, y: wa.y + wa.height - h - 24, width: w, height: h });
    win.setAlwaysOnTop(true, 'floating');
  } else {
    win.setAlwaysOnTop(false); win.setMinimumSize(420, 560);
    let b = normalBounds;
    if (!b || b.width < 600 || b.height < 500) {            // fall back to the default 1500 x 950, centred
      const wa = screen.getDisplayMatching(win.getBounds()).workArea, w = Math.min(1500, Math.round(wa.width * 0.96)), h = Math.min(950, Math.round(wa.height * 0.96));
      b = { x: wa.x + Math.round((wa.width - w) / 2), y: wa.y + Math.round((wa.height - h) / 2), width: w, height: h };
    }
    win.setBounds(b);
    if (wasMax) win.maximize();
  }
  mini = on; send('ui-mini', mini); applyUi(); shapeMini(); return mini;
});
ipcMain.handle('flash', () => { if (win && !win.isDestroyed() && !win.isFocused()) win.flashFrame(true); });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_, argv) => {
    if (win) { showWindow(); sendArgs(argv.slice(1)); }
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null); makeTray();
    create(process.argv.includes('--hidden') && !!tray && settings.get().ui.launch);
    screen.on('display-metrics-changed', applyUi);
    screen.on('display-added', applyUi); screen.on('display-removed', applyUi);
    replay.init({ ffmpeg, getWin: () => win, showWindow, send, applyUi });
    const deck = require('./streamdeck');   // local API for the Stream Deck plugin
    deck.init({ replay: replay.api, showWindow, send });
    if (settings.get().ui.streamdeck) deck.start();
    require('./updater').init({
      send,
      beforeInstall: async () => { try { replay.unregister(); await replay.shutdown(); } catch {} },
      quitNow: () => { quitting = true; cancel(); app.exit(0); }
    });
  });
  app.on('will-quit', () => { try { require('./streamdeck').stop(); } catch {} });
  app.on('before-quit', e => {
    quitting = true; cancel();
    if (replay.isRunning()) { e.preventDefault(); replay.unregister(); replay.shutdown().finally(() => app.exit(0)); }
  });
  app.on('window-all-closed', () => { if (quitting || !replay.isRunning()) { cancel(); app.quit(); } });
}
