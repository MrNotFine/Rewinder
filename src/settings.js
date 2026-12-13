const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  replay: {
    autostart: false, hotkey: 'Ctrl+Alt+C', seconds: 30, source: '', fps: 30, maxHeight: 1080, mbps: 8,
    system: true, mic: true, dir: '', notify: true, tray: true,
    // 1.3: separate sound tracks and game detection
    tracks: true, embed: false, micDevice: '', micLabel: '', sound: true, overlay: true, recBadge: false, mode: 'manual', gameCapture: 'screen', captureMethod: 'auto', games: [], notGames: [],
    // 2.1: session recap, marked moments, storage clean-up, Discord sharing
    recap: true, markKey: 'Ctrl+Alt+M', markKeep: 5, cleanDays: 0, discordMB: 10
  },
  ui: { zoom: 'auto', launch: false, streamdeck: true, widget: false, widgetX: null, widgetY: null }
};
let cache = null;
const file = () => path.join(app.getPath('userData'), 'rewinder-settings.json');
const clampInt = (v, lo, hi, d) => { v = Math.round(+v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
// Executable names only: "game.exe", lower case, no folders.
const exeList = v => [...new Set((Array.isArray(v) ? v : []).map(x => String(x).toLowerCase().trim()).filter(x => /^[\w .()\-+]{1,80}$/.test(x)))].slice(0, 100);

function cleanReplay(r) {
  const d = DEFAULTS.replay;
  return {
    autostart: !!r.autostart, hotkey: typeof r.hotkey === 'string' ? r.hotkey.slice(0, 40) : d.hotkey,
    seconds: clampInt(r.seconds, 5, 600, d.seconds), source: typeof r.source === 'string' ? r.source : '',
    fps: +r.fps === 60 ? 60 : 30, maxHeight: [0, 1080, 720, 480].includes(+r.maxHeight) ? +r.maxHeight : d.maxHeight,
    mbps: clampInt(r.mbps, 1, 50, d.mbps), system: !!r.system, mic: !!r.mic,
    dir: typeof r.dir === 'string' ? r.dir : '', notify: !!r.notify, tray: !!r.tray,
    tracks: !!r.tracks, sound: r.sound !== false, overlay: r.overlay !== false, recBadge: !!r.recBadge, embed: !!r.embed, micDevice: typeof r.micDevice === 'string' ? r.micDevice.slice(0, 300) : '', micLabel: typeof r.micLabel === 'string' ? r.micLabel.slice(0, 200) : '', mode: r.mode === 'auto' ? 'auto' : 'manual',
    gameCapture: r.gameCapture === 'window' ? 'window' : 'screen', captureMethod: ['auto', 'wgc', 'dxgi'].includes(r.captureMethod) ? r.captureMethod : 'auto', games: exeList(r.games), notGames: exeList(r.notGames),
    recap: r.recap !== false, markKey: typeof r.markKey === 'string' ? r.markKey.slice(0, 40) : d.markKey,
    markKeep: [0, 2, 5, 10, 15].includes(+r.markKeep) ? +r.markKeep : d.markKeep,
    cleanDays: [0, 7, 14, 30, 60, 90].includes(+r.cleanDays) ? +r.cleanDays : 0,
    discordMB: [10, 50, 500].includes(+r.discordMB) ? +r.discordMB : d.discordMB
  };
}
function cleanUi(u) {
  const z = +u.zoom;
  return { zoom: u.zoom === 'auto' || !Number.isFinite(z) ? 'auto' : Math.min(3, Math.max(0.6, Math.round(z * 100) / 100)), launch: !!u.launch, streamdeck: u.streamdeck !== false, widget: !!u.widget,
    widgetX: Number.isFinite(+u.widgetX) && u.widgetX !== null ? Math.round(+u.widgetX) : null, widgetY: Number.isFinite(+u.widgetY) && u.widgetY !== null ? Math.round(+u.widgetY) : null };
}
const build = (r, u) => ({ replay: cleanReplay({ ...DEFAULTS.replay, ...(r || {}) }), ui: cleanUi({ ...DEFAULTS.ui, ...(u || {}) }) });
function get() {
  if (!cache) {
    let raw = {};
    try { raw = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch {}
    cache = build(raw.replay, raw.ui);
  }
  return cache;
}
function set(patch) {
  const cur = get();
  cache = build({ ...cur.replay, ...((patch && patch.replay) || {}) }, { ...cur.ui, ...((patch && patch.ui) || {}) });
  try { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(cache, null, 2)); } catch {}
  return cache;
}
const clipsDir = () => get().replay.dir || path.join(app.getPath('videos'), 'Rewinder Clips');

module.exports = { get, set, clipsDir };
