// In-game overlay: a short "clip saved" card and an optional small REC badge, drawn in click-through,
// always-on-top windows. They show over games in borderless or windowed mode, and over "full screen" games that
// Windows runs with full-screen optimisations (most DirectX 11/12 games today). True exclusive full screen hides them.
const { BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');

let card = null, badge = null, hideTimer = null;

// The page reports the size of what it drew; the window takes exactly that size (no see-through margin).
const sized = new Map();
ipcMain.on('overlay-size', (e, w, h) => {
  const win = BrowserWindow.fromWebContents(e.sender); if (!win || win.isDestroyed()) return;
  w = Math.max(20, Math.min(600, Math.round(+w || 0))); h = Math.max(20, Math.min(300, Math.round(+h || 0)));
  try { win.setContentSize(w, h); } catch {}
  const r = sized.get(win.id); if (r) { sized.delete(win.id); r(); }
});
function draw(win, data) {
  return new Promise(res => { const t = setTimeout(() => { sized.delete(win.id); res(); }, 400); sized.set(win.id, () => { clearTimeout(t); res(); }); win.webContents.send('overlay', data); });
}

function make(w, h) {
  const win = new BrowserWindow({
    width: w, height: h, frame: false, transparent: true, resizable: false, movable: false, focusable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'overlay-preload.js'), backgroundThrottling: false, spellcheck: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.setVisibleOnAllWorkspaces(true);
  win.loadFile(path.join(__dirname, 'overlay.html'));
  return win;
}
// Top-left corner of the screen the mouse is on (where the game usually is).
function corner(win, dy) {
  try {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    win.setPosition(Math.round(d.x + 24), Math.round(d.y + 24 + (dy || 0)));
  } catch {}
}
// Games often claim the top spot themselves when they go full screen: take it back each time we show.
function raise(win) { try { win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); } catch {} }
let keepTimer = null;
function keepOnTop() {
  clearInterval(keepTimer);
  keepTimer = setInterval(() => {
    const live = [card, badge].filter(w => w && !w.isDestroyed() && w.isVisible());
    if (!live.length) { clearInterval(keepTimer); keepTimer = null; return; }
    live.forEach(raise);
  }, 6000);
}
function ready(win) { return new Promise(r => { if (!win.webContents.isLoading()) r(); else win.webContents.once('did-finish-load', r); }); }

async function showCard(data, ms) {
  if (!card || card.isDestroyed()) card = make(420, 120);
  await ready(card);
  await draw(card, { kind: 'card', ...data });
  corner(card, badge && !badge.isDestroyed() && badge.isVisible() ? badge.getContentBounds().height + 8 : 0);
  if (!card.isVisible()) card.showInactive();
  raise(card); keepOnTop();
  clearTimeout(hideTimer);
  if (ms) hideTimer = setTimeout(() => { if (card && !card.isDestroyed()) card.hide(); }, ms);
}
async function setBadge(on, text) {
  if (!on) { if (badge && !badge.isDestroyed()) badge.hide(); return; }
  if (!badge || badge.isDestroyed()) badge = make(170, 36);
  await ready(badge);
  await draw(badge, { kind: 'badge', text });
  corner(badge, 0);
  if (!badge.isVisible()) badge.showInactive();
  raise(badge); keepOnTop();
}
function destroy() { clearInterval(keepTimer); keepTimer = null; for (const w of [card, badge]) if (w && !w.isDestroyed()) w.destroy(); card = badge = null; }

module.exports = { showCard, setBadge, destroy };
