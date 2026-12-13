// Replay buffer: a hidden window captures the screen, FFmpeg cuts it into short rolling files,
// and "save clip" joins the newest ones into an MP4. Nothing leaves this computer.
const { app, BrowserWindow, desktopCapturer, session, ipcMain, shell, dialog, globalShortcut, screen, clipboard } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const settings = require('./settings');
const { run, probe, compress } = require('./encoder');
const tracks = require('./tracks');
const apps = require('./apps');
const games = require('./games');
const editor = require('./editor');
const overlay = require('./overlay');

/* ---------- which game each clip came from (kept in <clips>/.rewinder/clips.json) ---------- */
const infoFile = dir => path.join(dir, '.rewinder', 'clips.json');
function readInfo(dir) { try { return JSON.parse(fs.readFileSync(infoFile(dir), 'utf8')) || {}; } catch { return {}; } }
function writeInfo(dir, info) { try { fs.mkdirSync(path.dirname(infoFile(dir)), { recursive: true }); fs.writeFileSync(infoFile(dir), JSON.stringify(info, null, 1)); } catch {} }
function setInfo(file, patch) { const dir = path.dirname(file), info = readInfo(dir), k = path.basename(file); if (patch) info[k] = { ...(info[k] || {}), ...patch }; else delete info[k]; writeInfo(dir, info); }
function moveInfo(from, to) { const dir = path.dirname(from), info = readInfo(dir), a = path.basename(from); if (info[a]) { info[path.basename(to)] = info[a]; delete info[a]; writeInfo(dir, info); } }
/* ---------- game -> .exe (for game icons) ---------- */
const exeFile = () => path.join(app.getPath('userData'), 'rewinder-games.json');
let exeMap = null;
const loadExes = () => { if (!exeMap) { try { exeMap = JSON.parse(fs.readFileSync(exeFile(), 'utf8')) || {}; } catch { exeMap = {}; } } return exeMap; };
// The game's own folder: <library>\steamapps\common\<Game> (or the exe's folder for other stores).
function gameRoot(exe) { const m = /^(.*?[\\/]steamapps[\\/]common[\\/][^\\/]+)/i.exec(exe); return m ? m[1] : path.dirname(exe); }
function rememberExe(label, exe) {
  label = tidy(label); if (!label || !exe) return;
  // an anti-cheat starter or launcher window: use the game's real .exe from the same folder instead
  if (SKIP_EXE.test(path.basename(exe)) || /launcher/i.test(path.basename(exe))) { const real = bestExe(gameRoot(exe), label); if (!real) return; exe = real; }
  const m = loadExes(); if (m[label] === exe) return;
  m[label] = exe; try { fs.writeFileSync(exeFile(), JSON.stringify(m, null, 1)); } catch {}
}
const squash = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
let steamLibs = null, steamHome = '';
function steamLibraries() {
  if (process.env.REWINDER_STEAM_DIRS) return process.env.REWINDER_STEAM_DIRS.split(path.delimiter);   // tests
  if (steamLibs) return steamLibs;
  const roots = new Set(), pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean);
  for (const p of pf) roots.add(path.join(p, 'Steam'));
  try {   // where Steam is installed, from the registry
    const out = require('child_process').execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const m = /SteamPath\s+REG_SZ\s+(.+)/i.exec(out); if (m) { steamHome = m[1].trim().replace(/\//g, '\\'); roots.add(steamHome); }
  } catch {}
  for (const d of 'CDEFGHIJKLMN') for (const sub of ['Steam', 'SteamLibrary', 'Games\\Steam', 'Games\\SteamLibrary', 'Program Files (x86)\\Steam', 'Program Files\\Steam']) { const p = d + ':\\' + sub; try { if (fs.statSync(p).isDirectory()) roots.add(p); } catch {} }
  for (const exe of Object.values(loadExes())) { const m = /^(.*?)[\\/]steamapps[\\/]common[\\/]/i.exec(exe || ''); if (m) roots.add(m[1]); }
  for (const r of [...roots]) {
    try {
      const vdf = fs.readFileSync(path.join(r, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) roots.add(m[1].replace(/\\\\/g, '\\'));
    } catch {}
  }
  steamLibs = [...new Set([...roots].map(r => path.join(r, 'steamapps', 'common')))].filter(p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } });
  return steamLibs;
}
/* ---------- banner art for the Games page, from Steam ---------- */
// The app id comes from the game's Steam folder (appmanifest_<id>.acf names its install folder). Steam keeps the
// artwork of installed games on disk; otherwise the same pictures are on Steam's image server.
const artCache = new Map();
function steamAppId(exe) {
  const m = /^(.*?[\\/]steamapps)[\\/]common[\\/]([^\\/]+)/i.exec(exe || ''); if (!m) return '';
  try {
    for (const f of fs.readdirSync(m[1])) {
      if (!/^appmanifest_\d+\.acf$/i.test(f)) continue;
      const t = fs.readFileSync(path.join(m[1], f), 'utf8');
      const dir = /"installdir"\s+"([^"]+)"/i.exec(t), id = /"appid"\s+"(\d+)"/i.exec(t);
      if (dir && id && dir[1].toLowerCase() === m[2].toLowerCase()) return id[1];
    }
  } catch {}
  return '';
}
function localArt(id) {
  const homes = new Set([steamHome, ...steamLibraries().map(c => path.resolve(c, '..', '..'))].filter(Boolean));
  for (const h of homes) {
    const cache = path.join(h, 'appcache', 'librarycache');
    for (const name of ['library_hero.jpg', 'header.jpg']) {
      const flat = path.join(cache, `${id}_${name}`);
      if (fs.existsSync(flat)) return flat;
      const dir = path.join(cache, id);
      try {
        if (fs.existsSync(path.join(dir, name))) return path.join(dir, name);
        for (const sub of fs.readdirSync(dir, { withFileTypes: true })) if (sub.isDirectory() && fs.existsSync(path.join(dir, sub.name, name))) return path.join(dir, sub.name, name);
      } catch {}
    }
  }
  return '';
}
async function gameArt(label, exe) {
  const key = label + '|' + (exe || '');
  if (artCache.has(key)) return artCache.get(key);
  let file = exe && fs.existsSync(exe) ? exe : '';
  if (!file && label) file = await findExe(label);
  const id = steamAppId(file);
  const out = id ? { id, local: (() => { const f = localArt(id); return f ? pathToFileURL(f).href : ''; })(),
    remote: [`https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero.jpg`, `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`] } : null;
  artCache.set(key, out);
  return out;
}
const SKIP_EXE = /(crash|unins|setup|install|redist|vc_?redist|dxsetup|helper|prereq|easyanticheat|eac|battleye|be_|launcher_?helper|report|update|start_?protected|anticheat)/i;
function bestExe(dir, label) {
  const want = squash(label), found = [];
  const walk = (d, depth) => {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isFile() && /\.exe$/i.test(e.name) && !SKIP_EXE.test(e.name)) { try { found.push({ p, n: squash(e.name.replace(/\.exe$/i, '')), size: fs.statSync(p).size }); } catch {} }
      else if (e.isDirectory() && depth > 0 && !/^(_commonredist|redist|directx|support|engine)$/i.test(e.name)) walk(p, depth - 1);
    }
  };
  walk(dir, 4);
  if (!found.length) return '';
  const score = f => (f.n === want ? 3 : f.n.startsWith(want) || want.startsWith(f.n) ? 2 : f.n.includes(want) ? 1 : 0) * 1e12 + f.size - (/shipping/i.test(f.p) ? 0 : 0);
  return found.sort((a, b) => score(b) - score(a))[0].p;
}
const exeLookups = new Map();
async function findExe(label) {
  label = tidy(label); const m = loadExes(); if (m[label] && fs.existsSync(m[label])) return m[label];
  if (process.platform !== 'win32' && !process.env.REWINDER_STEAM_DIRS) return '';
  if (exeLookups.has(label)) return exeLookups.get(label);
  const want = squash(label); let exe = '';
  if (want.length >= 3) {
    for (const lib of steamLibraries()) {
      let dirs = []; try { dirs = fs.readdirSync(lib, { withFileTypes: true }).filter(d => d.isDirectory()); } catch {}
      const hit = dirs.find(d => squash(d.name) === want) || dirs.find(d => squash(d.name).includes(want) || (squash(d.name).length >= 4 && want.includes(squash(d.name))));
      if (hit) { exe = bestExe(path.join(lib, hit.name), label); if (exe) break; }
    }
  }
  exeLookups.set(label, exe); if (exe) rememberExe(label, exe);
  return exe;
}
const tidy = s => String(s || '').replace(/[\s\u00a0\u200b]+/g, ' ').trim();
const gameLabel = g => { if (!g) return ''; const t = tidy(g.title); return t && t.length <= 32 && !/[\\/]/.test(t) ? t : tidy(games.pretty(g.name)); };

// Where the video timeline sits on the wall clock, relative to when the recorder reported it started.
// Measured with the self-test (see e2e8.js). Users can still nudge sound against the picture in the editor.
const SYNC_MS = -30;

const CLIP_EXT = new Set(['.mp4', '.mkv', '.webm', '.mov']);
let ctx = null;            // { ffmpeg, getWin, showWindow, send }
let rec = null;            // the running capture
let source = null;         // chosen capture source (used by the display-media handler)
const status = { running: false, starting: false, saving: false, error: '', buffered: 0, width: 0, height: 0, hotkeyOk: true, hotkeyError: '',
  perApp: false, sounds: 0, soundInfo: null, micError: '', micName: '', sourceName: '', game: null, waiting: false, scanError: '', running_apps: [], autoStarted: false };
let tick = null;
const GRACE_MS = process.env.REWINDER_FAKE_SCAN ? 4000 : 25000;
let gameSince = 0, gameKey = '';   // when the current game was first seen (kept across a launcher -> game hand-over)
let lostAt = 0, lastScan = null, candidate = null, seen = 0, gone = 0, current = null, autoStarted = false, suppress = 0;

// 2.1 — a play session (game opened -> closed) and the clips saved during it, for the recap card
let sessionNow = null, recapAt = 0;
// marked moments: the mark key notes "something happened"; the buffer keeps a few extra minutes so it can be saved later
let marks = [], markSeq = 0;
const MARK_AFTER = 5;   // a saved mark ends this many seconds after the key was pressed
const markOn = () => { const r = settings.get().replay; return !!r.markKey && r.markKeep > 0; };
const keepSeconds = () => { const r = settings.get().replay; return Math.max(r.seconds, markOn() ? r.markKeep * 60 : 0); };
const marksOut = () => marks.map(m => ({ id: m.id, at: m.at, game: m.game }));

let badgeText = '';
function push() {
  const r = settings.get().replay;
  ctx.send('replay-state', { ...status, autoStarted, seconds: r.seconds });
  const want = r.recBadge && status.running ? `REC · ${r.seconds} s` : '';
  if (want !== badgeText) { badgeText = want; overlay.setBadge(!!want, want).catch(() => {}); }
}
const card = (d, ms) => { if (settings.get().replay.overlay) overlay.showCard(d, ms).catch(() => {}); };
const emit = ev => ctx.send('replay-event', ev);
// Messages are shown inside Rewinder (and over the game when the keybind is used); no Windows notifications.
function notify(title, body) {
  try { ctx.send('replay-event', { type: 'info', title, message: body }); } catch {}
}

/* ---------- buffer files ---------- */
function readList(dir) {
  let text = ''; try { text = fs.readFileSync(path.join(dir, 'buf.csv'), 'utf8'); } catch { return []; }
  return text.split('\n').map(l => l.trim().split(',')).filter(p => p.length >= 3 && /^seg\d+\.mkv$/.test(p[0]))
    .map(p => ({ name: p[0], start: +p[1], end: +p[2] })).filter(x => x.end >= x.start);
}
function housekeeping() {
  if (!rec) return;
  const list = readList(rec.dir), keep = keepSeconds() + 20;
  const markMs = settings.get().replay.markKeep * 60000;
  if (marks.length) { const n = marks.length; marks = marks.filter(m => Date.now() - m.at < markMs); if (marks.length !== n) status.marks = marksOut(); }
  if (status.saves && status.saves.length) { const keepMs = Math.max(markMs, settings.get().replay.seconds * 1000) + 600000; status.saves = status.saves.filter(x => Date.now() - x.at - x.len * 1000 < keepMs); }
  const last = list.length ? list[list.length - 1].end : 0;
  for (const s of list) if (s.end < last - keep) fs.rm(path.join(rec.dir, s.name), { force: true }, () => {});
  const window = list.filter(s => s.end >= last - keep);
  status.buffered = Math.min(settings.get().replay.seconds, Math.round(window.reduce((a, s) => a + s.end - s.start, 0)));
  tracks.prune((keep + 5) * 1000); status.sounds = tracks.list().length; status.soundInfo = apps.diag();
  status.heard = tracks.heard(settings.get().replay.seconds * 1000);
  push();
}

/* ---------- start / stop ---------- */
// Windows draws a yellow border around a window while it is captured on its own. To avoid it, a window is
// recorded by capturing the screen it is on and cutting the window's area out of that picture.
let crop = null, cropName = '';
function screenWithCrop(all, rect, name) {
  const d = displayFor(rect); if (!d) return null;
  const scr = all.find(s => s.id.startsWith('screen:') && String(s.display_id) === String(d.id)); if (!scr) return null;
  const b = process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds) : d.bounds;
  const l = Math.max(rect.l, b.x), t = Math.max(rect.t, b.y), r = Math.min(rect.r, b.x + b.width), btm = Math.min(rect.b, b.y + b.height);
  if (r - l < 64 || btm - t < 64) return null;
  const c = { x: (l - b.x) / b.width, y: (t - b.y) / b.height, w: (r - l) / b.width, h: (btm - t) / b.height };
  crop = c.w > 0.985 && c.h > 0.985 ? null : c;   // a full-screen window needs no cutting
  cropName = name || '';
  return scr;
}
function rectOfWindow(hwnd) {
  const p = lastScan && (lastScan.procs || []).find(x => String(x.hwnd) === String(hwnd));
  return p ? games.parseRect(p.rect) : null;
}
async function pickSource() {
  const all = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } });
  const want = settings.get().replay.source;
  const chosen = all.find(s => s.id === want) || all.find(s => s.id.startsWith('screen:')) || all[0] || null;
  if (chosen && chosen.id.startsWith('window:')) {
    const rect = rectOfWindow(chosen.id.split(':')[1]);
    const viaScreen = rect && screenWithCrop(all, rect, chosen.name);
    if (viaScreen) return viaScreen;
  }
  return chosen;
}
// The window of the detected game, or the screen it is on. Never guesses silently: the choice is shown in the UI.
function displayFor(rect) {
  const all = screen.getAllDisplays();
  if (rect) {
    let best = null, area = 0;
    for (const d of all) {
      const b = process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds) : d.bounds;   // game coordinates are physical pixels
      const w = Math.min(rect.r, b.x + b.width) - Math.max(rect.l, b.x), h = Math.min(rect.b, b.y + b.height) - Math.max(rect.t, b.y);
      if (w > 0 && h > 0 && w * h > area) { area = w * h; best = d; }
    }
    if (best) return best;
  }
  try { return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()); } catch { return all[0]; }
}
async function sourceForGame(g) {
  const all = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } });
  if (settings.get().replay.gameCapture === 'window') {
    const viaScreen = g.rect && screenWithCrop(all, g.rect, g.title);
    if (viaScreen) return viaScreen;
    const w = (g.hwnd && all.find(s => s.id.startsWith(`window:${g.hwnd}:`))) || (g.title && all.find(s => s.id.startsWith('window:') && s.name === g.title));
    if (w) return w;
  }
  const d = displayFor(g.rect);
  return (d && all.find(s => s.id.startsWith('screen:') && String(s.display_id) === String(d.id))) || all.find(s => s.id.startsWith('screen:')) || all[0] || null;
}
async function start(opts = {}) {
  if (rec || status.starting) return;
  status.starting = true; status.error = ''; push();
  const cfg = settings.get().replay;
  try {
    const test = !!process.env.REWINDER_TEST_CAPTURE;
    crop = null; cropName = '';
    source = test ? null : (opts.game ? await sourceForGame(opts.game) : await pickSource());
    if (!test && !source) throw new Error('No screen was found to capture.');
    status.micError = ''; status.micName = ''; status.sourceName = source ? (crop && cropName) || source.name : 'Test picture';
    const dir = path.join(app.getPath('userData'), 'replay-buffer');
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const perApp = cfg.tracks && apps.supported();
    if (cfg.tracks) tracks.start(path.join(app.getPath('userData'), 'replay-tracks'));
    const proc = spawn(ctx.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'matroska', '-i', 'pipe:0', '-map', '0', '-c', 'copy',
      '-f', 'segment', '-segment_time', '2', '-reset_timestamps', '1', '-segment_format', 'matroska',
      '-segment_format_options', 'cluster_time_limit=500:flush_packets=1',
      '-segment_list', 'buf.csv', '-segment_list_type', 'csv', '-segment_list_flags', 'live', 'seg%05d.mkv'],
      { cwd: dir, windowsHide: true });
    try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    const win = new BrowserWindow({ show: false, width: 320, height: 240, webPreferences: { preload: path.join(__dirname, 'recorder-preload.js'), backgroundThrottling: false } });
    rec = { win, proc, dir, stopping: false, log: '', done: null, wall0: 0, audio: false, perApp };
    proc.stderr.on('data', d => { rec && (rec.log = (rec.log + d).slice(-2000)); });
    proc.stdin.on('error', () => {});
    proc.on('exit', code => {
      if (rec && rec.proc === proc && !rec.stopping) crashed('The recording engine stopped' + (rec.log ? ': ' + rec.log.trim().split('\n').pop() : '.'));
    });
    proc.on('error', e => { if (rec && rec.proc === proc && !rec.stopping) crashed('The recording engine could not run: ' + e.message); });
    const ready = new Promise((resolve, reject) => { rec.ready = { resolve, reject }; });
    win.webContents.on('render-process-gone', (_, d) => {
      if (!rec || rec.win !== win || rec.stopping) return;
      if (status.starting && rec.ready) rec.ready.reject(new Error('The screen recorder closed unexpectedly.'));
      else crashed('The screen recorder closed unexpectedly (' + d.reason + ').');
    });
    win.loadFile(path.join(__dirname, 'recorder.html'));
    await Promise.race([new Promise(r => win.webContents.once('did-finish-load', r)), new Promise((_, rej) => setTimeout(() => rej(new Error('The screen recorder did not load.')), 15000))]);
    win.webContents.send('rec-start', { crop, fps: cfg.fps, maxHeight: cfg.maxHeight, mbps: cfg.mbps, system: cfg.system && (process.platform === 'win32' || test), mic: cfg.mic, micDevice: cfg.micDevice, micLabel: cfg.micLabel, test, tracks: cfg.tracks, perApp });
    const info = await Promise.race([ready, new Promise((_, rej) => setTimeout(() => rej(new Error('Screen capture did not start.')), 20000))]);
    rec.wall0 = info.wall || Date.now(); rec.audio = !!info.audio;
    status.running = true; status.startedAt = Date.now(); status.starting = false; status.width = info.width; status.height = info.height; status.perApp = perApp;
    if (cfg.tracks) { apps.startFake(); if (lastScan) apps.sync(lastScan, current); }
    wantScanner();
    tick = setInterval(housekeeping, 1000); push();
  } catch (e) {
    status.starting = false; await teardown(); fail(e.message || String(e), true);
  }
}
// Something broke while recording (not the user's doing): start again once by itself, then give up and say why.
let lastCrash = 0;
function crashed(message) {
  const again = Date.now() - lastCrash > 60000, wasAuto = autoStarted, g = current;
  lastCrash = Date.now();
  fail(message);
  if (again) setTimeout(() => {
    if (rec || status.starting) return;
    if (wasAuto) { if (g && current && current.pid === g.pid) { suppress = 0; autoStarted = true; start({ game: current }).then(() => { if (!rec) autoStarted = false; }); } }
    else start({});
  }, 3000);
}
function fail(message, already) {
  if (!already) teardown();
  if (autoStarted && current && !/window was closed/.test(message)) suppress = current.pid;
  autoStarted = false;
  status.running = false; status.starting = false; status.error = message; status.buffered = 0; push();
  notify('Replay buffer stopped', message);
}
async function teardown() {
  clearInterval(tick); tick = null;
  marks = []; status.marks = []; status.saves = [];
  const r = rec; rec = null; status.running = false; status.heard = []; status.buffered = 0; status.sounds = 0; status.perApp = false;
  apps.stopApps(); tracks.stop(); wantScanner();
  if (!r) return;
  r.stopping = true;
  try { if (!r.win.isDestroyed()) r.win.webContents.send('rec-stop'); } catch {}
  await new Promise(res => setTimeout(res, 400));
  try { r.proc.stdin.end(); } catch {}
  await new Promise(res => { const t = setTimeout(() => { try { r.proc.kill(); } catch {} res(); }, 2500); r.proc.once('exit', () => { clearTimeout(t); res(); }); });
  try { if (!r.win.isDestroyed()) r.win.destroy(); } catch {}
  fs.rm(r.dir, { recursive: true, force: true }, () => {});
}
async function stop(byUser) {
  status.error = ''; if (byUser && (current || candidate)) suppress = (current || candidate).pid;   // stopped by hand: don't auto-start again for this game
  autoStarted = false; await teardown(); push();
}

/* ---------- saving a clip ---------- */
const pad = n => String(n).padStart(2, '0');
function clipName(d = new Date()) {
  return `Clip ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}
async function tailSeconds(dir, name) {
  let last = 0;
  try { await run(ctx.ffmpeg, ['-v', 'error', '-nostats', '-progress', 'pipe:1', '-i', name, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'], null, t => { last = t; }, dir); } catch {}
  return last;
}
// want: seconds to save (a Stream Deck key can ask for its own length); otherwise the clip length setting.
// Returns { path, seconds } or { error }.
let lastClip = '';
async function saveClip(fromKey, want, opt = {}) {
  if (!rec || !status.running) {
    if (fromKey) card({ title: 'Replay buffer is off', sub: 'Start it in Rewinder, then press the key again.', bad: true }, 3500);

    emit({ type: 'error', message: 'The replay buffer is off. Start it first.' }); return { error: 'off' };
  }
  if (status.saving) return { error: 'busy' };
  status.saving = true; push(); emit({ type: 'saving' });
  const label = gameLabel(current);
  if (fromKey) card({ title: 'Saving clip…', sub: label ? 'From ' + label : 'Last ' + settings.get().replay.seconds + ' s', busy: true }, 15000);
  const dir = rec.dir, seconds = want > 0 ? Math.min(600, Math.round(want)) : settings.get().replay.seconds, wall0 = rec.wall0, hasMix = rec.audio, cfg = settings.get().replay;
  try {
    const parsed = readList(dir), known = new Set(parsed.map(x => x.name));
    const segs = parsed.map(x => ({ name: x.name, dur: x.end - x.start, start: x.start }));
    const open = fs.readdirSync(dir).filter(f => /^seg\d+\.mkv$/.test(f) && !known.has(f)).sort();
    for (const f of open) { const d = await tailSeconds(dir, f); if (d > 0.05) segs.push({ name: f, dur: d, start: null }); }
    segs.sort((a, b) => a.name < b.name ? -1 : 1);
    if (!segs.length) throw new Error('Nothing has been recorded yet. Try again in a few seconds.');
    let prevEnd = 0; for (const sg of segs) { if (sg.start == null) sg.start = prevEnd; prevEnd = sg.start + sg.dur; }
    // The clip ends now, or (a marked moment) a little after the mark. Timeline seconds: wall = wall0 + tl*1000 + SYNC_MS.
    const lastEnd = segs[segs.length - 1].start + segs[segs.length - 1].dur;
    let endTL = lastEnd;
    if (opt.endWall && wall0) endTL = Math.min(lastEnd, Math.max(segs[0].start + 1, (opt.endWall - wall0 - SYNC_MS) / 1000));
    const startTL = Math.max(segs[0].start, endTL - seconds);
    const pick = segs.filter(s => s.start + s.dur > startTL && s.start < endTL);
    const skip = Math.max(0, startTL - pick[0].start), clipLen = endTL - startTL;
    // `duration` pins each piece to its real length, so the joined clip keeps the same pace as the wall clock (no drift at the joins)
    fs.writeFileSync(path.join(dir, 'clip-list.txt'), pick.map(s => `file '${s.name}'\nduration ${s.dur.toFixed(3)}`).join('\n') + '\n');
    const out = settings.clipsDir(); fs.mkdirSync(out, { recursive: true });
    const base = clipName(opt.at ? new Date(opt.at) : new Date()) + (opt.at ? ' marked' : '');
    let file = path.join(out, base + '.mp4');
    for (let i = 2; fs.existsSync(file); i++) file = path.join(out, `${base} (${i}).mp4`);
    const tmp = path.join(dir, 'clip-out.mp4');
    const r = await run(ctx.ffmpeg, ['-hide_banner', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', 'clip-list.txt',
      '-ss', skip.toFixed(3), '-t', clipLen.toFixed(3), '-map', '0:v:0', '-map', '0:a:0?', '-af', 'aresample=async=1:first_pts=0', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '60', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart', tmp], null, null, dir);
    if (r.code !== 0 || !fs.existsSync(tmp) || fs.statSync(tmp).size < 1000) throw new Error('Could not build the clip. ' + r.log.trim().split('\n').slice(-2).join(' '));
    fs.copyFileSync(tmp, file); fs.rmSync(tmp, { force: true });
    // marked moments inside this clip (seconds from its start) for the green ticks on trim and preview bars
    const inside = [...marks.map(m => m.at), ...(opt.at ? [opt.at] : [])].map(at => (at - wall0 - SYNC_MS) / 1000 - startTL)
      .filter(x => x > 0.05 && x < clipLen - 0.05).map(x => Math.round(x * 10) / 10);
    setInfo(file, { marks: [...new Set(inside)].sort((a, b) => a - b), game: label || null, exe: (current && current.path && !SKIP_EXE.test(path.basename(current.path)) ? current.path : '') || (label ? await findExe(label) : '') || null, seconds: Math.round(clipLen * 10) / 10 });

    // Each sound that was audible in this moment, saved on its own next to the clip (for the editor).
    let sounds = 0;
    if (cfg.tracks && wall0 && tracks.list().length) {
      try {
        const wall = tl => wall0 + tl * 1000 + SYNC_MS;
        sounds = await editor.saveTracks(ctx.ffmpeg, file, tracks, wall(endTL - clipLen), wall(endTL), clipLen, { embed: cfg.embed, hasMix });
      } catch (e) { emit({ type: 'warn', message: 'The clip was saved, but its separate sounds could not be: ' + (e.message || e) }); }
    }
    // the saved range on the home timeline (it slides left like the marks)
    const endWall = wall0 ? wall0 + endTL * 1000 + SYNC_MS : Date.now();
    status.saves = [...(status.saves || []), { at: Math.round(endWall), len: Math.round(clipLen * 10) / 10, mark: !!opt.at }].slice(-12);
    emit({ type: 'saved', path: file, seconds: clipLen, sounds, game: label || null, notify: settings.get().replay.notify });
    if (fromKey) card({ title: 'Clip saved', sub: `Last ${Math.round(clipLen)} s${label ? ' of ' + label : ''}`, hint: `${settings.get().replay.hotkey.replace(/\+/g, ' + ')} again for another` }, 3200);
    lastClip = file;
    if (sessionNow && (label || '') === sessionNow.game) sessionNow.clips.push(file);
    return { path: file, seconds: clipLen };
  } catch (e) {
    emit({ type: 'error', message: e.message || String(e) });
    if (fromKey) card({ title: 'Could not save the clip', sub: String(e.message || e).slice(0, 90), bad: true }, 4500);
    return { error: e.message || String(e) };
  } finally { status.saving = false; push(); }
}

// Copy the clip file itself, so it can be pasted into a chat or a folder.
async function copyClip(f) {
  if (!inClips(f) || !fs.existsSync(f)) return false;
  return copyFileToClipboard(f);
}
function copyFileToClipboard(f) {
  if (process.platform !== 'win32') { clipboard.writeText(f); return true; }
  try { clipboard.writeBuffer('FileNameW', Buffer.from(path.resolve(f) + '\0', 'ucs2')); } catch {}   // pastes in Explorer at once
  // and a full file list (what chat apps read). Runs hidden: no window opens.
  return new Promise(res => {
    let done = false; const end = ok => { if (!done) { done = true; res(ok); } };
    try {
      const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', 'Set-Clipboard -LiteralPath $env:RW_FILE'], { windowsHide: true, env: { ...process.env, RW_FILE: path.resolve(f) } });
      p.on('exit', () => end(true)); p.on('error', () => end(true));
    } catch { end(true); }
    setTimeout(() => end(true), 5000);
  });
  }

/* ---------- game detection ---------- */
const wantsScan = () => settings.get().replay.mode === 'auto' || (!!rec && status.running && settings.get().replay.tracks && apps.supported() && !process.env.REWINDER_FAKE_APPS);
function wantScanner() {
  const want = wantsScan() && apps.scanSupported();
  if (want && !apps.scanning()) apps.startScan(onScan);
  else if (!want && apps.scanning()) { apps.stopScan(); lastScan = null; candidate = null; current = null; seen = gone = 0; status.game = null; status.waiting = false; status.running_apps = []; }
  status.scanError = settings.get().replay.mode === 'auto' && !apps.scanSupported() ? 'Game detection works on Windows only.' : apps.scanError();
}
function onScan(scan) {
  lastScan = scan; const cfg = settings.get().replay;
  status.running_apps = [...new Set((scan.procs || []).map(p => games.norm(p.name)).filter(n => n && !games.NO_AUDIO.has(n)))].sort().slice(0, 60);
  const g = games.pickGame(scan, cfg);
  if (g) { gone = 0; if (candidate && candidate.pid === g.pid) seen++; else seen = 1; candidate = g; } else { candidate = null; seen = 0; gone++; }
  if (g && seen >= 2) { current = g; lostAt = 0; }   // the same program in two scans in a row: a game is running
  else if (!g && gone >= 3 && current) {
    // Launchers and anti-cheat windows close before the game itself opens, and games blank out while loading:
    // keep an automatic recording going for a while before deciding the game has closed.
    if (rec && autoStarted && status.running) { if (!lostAt) lostAt = Date.now(); if (Date.now() - lostAt > GRACE_MS) { current = null; suppress = 0; lostAt = 0; } }
    else { current = null; suppress = 0; lostAt = 0; }
  }
  else if (!g && gone >= 3) suppress = 0;
  if (current && g && current.pid === g.pid) current = g;
  if (current && current.path) rememberExe(gameLabel(current), current.path);
  if (current) { const k = gameLabel(current) || current.name; if (k !== gameKey) { endSession(); gameKey = k; gameSince = Date.now(); sessionNow = { game: gameLabel(current) || '', exe: current.path || '', start: gameSince, clips: [] }; } }
  else { if (gameKey) endSession(); gameKey = ''; gameSince = 0; }
  status.game = current ? { name: current.name, title: current.title, reason: current.reason, pid: current.pid, label: gameLabel(current), exe: current.path || '', since: gameSince } : null;
  status.waiting = cfg.mode === 'auto' && !current && !rec;
  status.scanError = apps.scanError();
  if (rec && status.running && cfg.tracks) apps.sync(scan, current);
  if (cfg.mode === 'auto') {
    if (current && !rec && !status.starting && suppress !== current.pid) { autoStarted = true; start({ game: current }).then(() => { if (!rec) autoStarted = false; }); }
    else if (!current && rec && autoStarted && status.running) { autoStarted = false; stop(); if (Date.now() - recapAt > 5000) notify('Game closed', 'The replay buffer was turned off. Your clips are in the gallery.'); }
  }
  push();
}

// The game closed (or another one took over): show what happened in that session.
function endSession() {
  const s = sessionNow; sessionNow = null;
  if (!s || !settings.get().replay.recap) return;
  const end = Date.now(), clips = s.clips.filter(f => fs.existsSync(f));
  if (end - s.start < (process.env.REWINDER_FAKE_SCAN ? 1000 : 60000) && !clips.length) return;   // a quick open/close is not a session
  emit({ type: 'session', game: s.game, exe: s.exe, start: s.start, end, clips }); recapAt = Date.now();
}

/* ---------- marked moments ---------- */
function addMark(fromKey) {
  if (!rec || !status.running) {
    if (fromKey) card({ title: 'Replay buffer is off', sub: 'Start it in Rewinder to mark moments.', bad: true }, 3000);
    return null;
  }
  const m = { id: ++markSeq, at: Date.now(), game: gameLabel(current) || '' };
  marks.push(m); if (marks.length > 40) marks.shift();
  status.marks = marksOut(); push();
  if (fromKey) card({ title: 'Moment marked', sub: `Save it from Rewinder within ${settings.get().replay.markKeep} min`, hint: `${marks.length} marked` }, 2200);
  emit({ type: 'marked', id: m.id });
  return m;
}
async function saveMark(id) {
  const m = marks.find(x => x.id === id); if (!m) return { error: 'That moment is no longer in the buffer.' };
  const r = await saveClip(false, 0, { endWall: m.at + MARK_AFTER * 1000, at: m.at });
  if (r && r.path) { marks = marks.filter(x => x.id !== id); status.marks = marksOut(); push(); }
  return r;
}
async function saveAllMarks() {
  const ids = marks.map(m => m.id); let n = 0;
  for (const id of ids) { const r = await saveMark(id); if (r && r.path) n++; }
  return { saved: n };
}
function dropMark(id) { marks = marks.filter(x => x.id !== id); status.marks = marksOut(); push(); return true; }

/* ---------- storage ---------- */
let diskTimer = null;
async function checkDisk() {
  let free = 0;
  try { const d = settings.clipsDir(); fs.mkdirSync(d, { recursive: true }); const s = await fs.promises.statfs(d); free = s.bavail * s.bsize; } catch { return; }
  if (process.env.REWINDER_FAKE_FREE) free = +process.env.REWINDER_FAKE_FREE;
  const low = free > 0 && free < 5e9;
  if (status.diskFree !== free) { const was = status.lowDisk; status.diskFree = free; status.lowDisk = low; if (was !== low) push(); }
}
function storageInfo() {
  const clips = listClips(), by = new Map();
  for (const c of clips) { const k = c.game || 'Desktop & other'; const g = by.get(k) || { game: k, bytes: 0, count: 0, favs: 0 }; g.bytes += c.bytes; g.count++; if (c.fav) g.favs++; by.set(k, g); }
  return { total: clips.reduce((a, c) => a + c.bytes, 0), count: clips.length, games: [...by.values()].sort((a, b) => b.bytes - a.bytes), free: status.diskFree || 0, dir: settings.clipsDir() };
}
// Clips older than `days` that are not favourites go to the Recycle Bin. dry: only count them.
async function cleanOld(days, dry) {
  days = +days; if (![7, 14, 30, 60, 90].includes(days)) return { count: 0, bytes: 0 };
  const cut = Date.now() - days * 86400000;
  const old = listClips().filter(c => !c.fav && c.mtimeMs < cut);
  if (dry) return { count: old.length, bytes: old.reduce((a, c) => a + c.bytes, 0) };
  let count = 0, bytes = 0;
  for (const c of old) { try { await shell.trashItem(c.path); editor.removeSidecar(c.path); setInfo(c.path, null); count++; bytes += c.bytes; } catch {} }
  if (count) { emit({ type: 'clips-changed' }); emit({ type: 'info', title: 'Old clips cleaned up', message: `${count} clip${count > 1 ? 's' : ''} older than ${days} days moved to the Recycle Bin (${(bytes / 1e9).toFixed(2)} GB). Favourites were kept.` }); }
  checkDisk();
  return { count, bytes };
}
function autoClean() { const d = settings.get().replay.cleanDays; if (d) cleanOld(d, false).catch(() => {}); }

/* ---------- share to Discord: shrink under the upload limit, then copy the file ---------- */
let shareJob = null;
async function shareDiscord(f) {
  if (!inClips(f)) return { error: 'That clip no longer exists.' };
  if (shareJob) return { error: 'Another clip is being prepared. Try again in a moment.' };
  const lim = settings.get().replay.discordMB, dir = path.join(app.getPath('userData'), 'share');
  fs.mkdirSync(dir, { recursive: true });
  for (const n of fs.readdirSync(dir)) fs.rm(path.join(dir, n), { force: true, recursive: true }, () => {});
  const base = path.parse(f).name, out = path.join(dir, base + '.mp4');
  shareJob = { cancelled: false };
  try {
    const size = fs.statSync(f).size;
    if (size <= lim * 1e6 * 0.97 && /\.mp4$/i.test(f)) await fs.promises.copyFile(f, out);
    else {
      emit({ type: 'share', state: 'work', path: f, percent: 0, limit: lim });
      const r = await compress(ctx.ffmpeg, { input: f, format: 'mp4', targetMB: Math.max(1, Math.floor(lim * 0.94 * 10) / 10), outDir: dir, mixAudio: true, extraQuality: false, maxShort: 0, tonemap: true },
        shareJob, pr => emit({ type: 'share', state: 'work', path: f, percent: Math.round(pr.percent || 0), limit: lim }));
      await fs.promises.rename(r.output, out);
    }
    await copyFileToClipboard(out);
    const bytes = fs.statSync(out).size;
    emit({ type: 'share', state: 'done', path: f, out, bytes, limit: lim });
    return { path: out, bytes, limit: lim };
  } catch (e) {
    emit({ type: 'share', state: 'error', path: f, message: e.message || String(e) });
    return { error: e.message || String(e) };
  } finally { shareJob = null; }
}

/* ---------- montage: several clips joined into one video ---------- */
let montageBusy = false;
async function montage(o) {
  const files = (Array.isArray(o && o.files) ? o.files : []).filter(inClips).slice(0, 40);
  if (files.length < 2) return { error: 'Pick at least two clips.' };
  if (montageBusy) return { error: 'A montage is already being made.' };
  montageBusy = true;
  try {
    const infos = [];
    for (const f of files) infos.push(await probe(ctx.ffmpeg, f));
    const H = [720, 1080, 1440].includes(+o.height) ? +o.height : Math.min(1080, Math.max(...infos.map(i => Math.min(i.width || 0, i.height || 0) || 720)));
    const W = Math.round(H * 16 / 9 / 2) * 2, FPS = infos.some(i => (i.fps || 30) > 45) ? 60 : 30;
    const fade = o.fade ? 0.5 : 0;
    const args = ['-hide_banner', '-y', '-v', 'error', '-nostats', '-progress', 'pipe:1'];
    files.forEach(f => args.push('-i', f));
    const parts = [];
    infos.forEach((inf, i) => {
      parts.push(`[${i}:v:0]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,fps=${FPS},setsar=1,format=yuv420p,settb=AVTB[v${i}]`);
      if (inf.audioTracks > 0) parts.push(`[${i}:a:0]aresample=48000:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${inf.dur.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
      else parts.push(`anullsrc=r=48000:cl=stereo,atrim=0:${inf.dur.toFixed(3)},aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
    });
    let total = infos.reduce((a, i) => a + i.dur, 0);
    if (fade && files.length > 1) {
      let v = 'v0', a = 'a0', off = 0;
      for (let i = 1; i < files.length; i++) {
        off += infos[i - 1].dur - fade;
        const vo = i === files.length - 1 ? 'vout' : `vx${i}`, ao = i === files.length - 1 ? 'aout' : `ax${i}`;
        parts.push(`[${v}][v${i}]xfade=transition=fade:duration=${fade}:offset=${off.toFixed(3)}[${vo}]`);
        parts.push(`[${a}][a${i}]acrossfade=d=${fade}[${ao}]`);
        v = vo; a = ao;
      }
      total -= fade * (files.length - 1);
    } else {
      parts.push(files.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${files.length}:v=1:a=1[vout][aout]`);
    }
    const out = settings.clipsDir(); fs.mkdirSync(out, { recursive: true });
    let file = path.join(out, clipName().replace(/^Clip/, 'Montage') + '.mp4');
    for (let i = 2; fs.existsSync(file); i++) file = path.join(out, clipName().replace(/^Clip/, 'Montage') + ` (${i}).mp4`);
    const tmp = path.join(app.getPath('userData'), 'montage-out.mp4');
    args.push('-filter_complex', parts.join(';'), '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', tmp);
    emit({ type: 'montage', state: 'work', percent: 0 });
    const r = await run(ctx.ffmpeg, args, null, t => emit({ type: 'montage', state: 'work', percent: Math.min(99, Math.round(t / total * 100)) }));
    if (r.code !== 0 || !fs.existsSync(tmp)) throw new Error('FFmpeg could not join these clips. ' + r.log.trim().split('\n').slice(-2).join(' '));
    await fs.promises.copyFile(tmp, file); fs.rm(tmp, { force: true }, () => {});
    const gamesIn = [...new Set(files.map(f => (readInfo(path.dirname(f))[path.basename(f)] || {}).game).filter(Boolean))];
    setInfo(file, { game: gamesIn.length === 1 ? gamesIn[0] : null, seconds: Math.round(total * 10) / 10, montage: files.length });
    emit({ type: 'montage', state: 'done', path: file, seconds: total, count: files.length });
    emit({ type: 'clips-changed' });
    return { path: file, seconds: total };
  } catch (e) {
    emit({ type: 'montage', state: 'error', message: e.message || String(e) });
    return { error: e.message || String(e) };
  } finally { montageBusy = false; }
}

// Short "clip taken" sound for the keybind, played by the main window (it stays alive in the tray).
function clipSound() {
  if (!settings.get().replay.sound || !status.running || status.saving) return;
  const w = ctx.getWin(); if (w && !w.isDestroyed()) w.webContents.send('clip-sound');
}
/* ---------- hotkey ---------- */
function registerHotkey() {
  globalShortcut.unregisterAll();
  status.hotkeyOk = true; status.hotkeyError = '';
  const acc = settings.get().replay.hotkey;
  if (acc) {
    try {
      if (!globalShortcut.register(acc, () => { clipSound(); saveClip(true); })) { status.hotkeyOk = false; status.hotkeyError = 'That key combination is already used by another program.'; }
    } catch { status.hotkeyOk = false; status.hotkeyError = 'That is not a valid key combination.'; }
  }
  status.markKeyOk = true; status.markKeyError = '';
  const mk = settings.get().replay.markKey;
  if (markOn() && mk && mk !== acc) {
    try { if (!globalShortcut.register(mk, () => addMark(true))) { status.markKeyOk = false; status.markKeyError = 'That key combination is already used by another program.'; } }
    catch { status.markKeyOk = false; status.markKeyError = 'That is not a valid key combination.'; }
  } else if (markOn() && mk === acc) { status.markKeyOk = false; status.markKeyError = 'The mark key must be different from the clip key.'; }
  push();
}

/* ---------- gallery ---------- */
const metaCache = new Map();
function marksOf(f) { const i = readInfo(path.dirname(f))[path.basename(f)]; return i && Array.isArray(i.marks) ? i.marks : []; }
function listClips() {
  const dir = settings.clipsDir(); fs.mkdirSync(dir, { recursive: true });
  const info = readInfo(dir);
  return fs.readdirSync(dir).filter(n => CLIP_EXT.has(path.extname(n).toLowerCase())).map(n => {
    const p = path.join(dir, n); const st = fs.statSync(p);
    const side = editor.readSidecar(p);
    return { path: p, url: pathToFileURL(p).href, name: path.parse(n).name, file: n, game: (info[n] && tidy(info[n].game)) || null, exe: (info[n] && info[n].exe) || null, fav: !!(info[n] && info[n].fav), marks: (info[n] && Array.isArray(info[n].marks)) ? info[n].marks : [], bytes: st.size, mtimeMs: st.mtimeMs, sounds: side ? side.tracks.length : 0 };
  }).filter(c => c.bytes > 0).sort((a, b) => b.mtimeMs - a.mtimeMs);
}
async function clipMeta(file) {
  const st = fs.statSync(file), key = `${file}|${st.mtimeMs}|${st.size}|t960`;
  if (metaCache.has(key)) return metaCache.get(key);
  const dir = path.join(app.getPath('userData'), 'thumbs'); fs.mkdirSync(dir, { recursive: true });
  const thumb = path.join(dir, Buffer.from(key).toString('base64url').slice(-80) + '.jpg');
  let dur = 0;
  try { dur = (await probe(ctx.ffmpeg, file)).dur; } catch {}
  if (!fs.existsSync(thumb)) {
    try { await run(ctx.ffmpeg, ['-hide_banner', '-v', 'error', '-y', '-ss', String(Math.min(1, dur / 2)), '-i', file, '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '3', thumb]); } catch {}
  }
  const meta = { dur, thumb: fs.existsSync(thumb) ? pathToFileURL(thumb).href : '' };
  metaCache.set(key, meta); return meta;
}
const inClips = p => typeof p === 'string' && path.resolve(path.dirname(p)) === path.resolve(settings.clipsDir()) && fs.existsSync(p);

/* ---------- wiring ---------- */
const caps = () => ({ perApp: apps.supported(), scan: apps.scanSupported(), platform: process.platform });
// Change settings and apply what needs applying (restart the buffer, keybind, game detection).
async function applySettings(patch) {
  const before = settings.get().replay, uiBefore = settings.get().ui;
  const after = settings.set(patch).replay;
  if (before.hotkey !== after.hotkey || before.markKey !== after.markKey || (before.markKeep > 0) !== (after.markKeep > 0)) registerHotkey();
  if (before.cleanDays !== after.cleanDays && after.cleanDays) autoClean();
  if (before.dir !== after.dir) checkDisk();
  if (before.mode !== after.mode) { suppress = 0; if (after.mode !== 'auto') autoStarted = false; }
  const captureChanged = ['source', 'fps', 'maxHeight', 'mbps', 'system', 'mic', 'micDevice', 'micLabel', 'tracks'].some(k => before[k] !== after[k]) || (autoStarted && before.gameCapture !== after.gameCapture);
  if (captureChanged && status.running) { const g = autoStarted ? current : null; const was = autoStarted; await stop(); autoStarted = was && !!g; await start(g ? { game: g } : {}); }
  wantScanner();
  if (JSON.stringify(uiBefore) !== JSON.stringify(settings.get().ui) && ctx.applyUi) ctx.applyUi();
  push();
  return { ...settings.get(), dirResolved: settings.clipsDir(), caps: caps(), status: { ...status } };
}
function init(c) {
  ctx = c;
  if (process.env.REWINDER_TEST_CAPTURE) global.__rewinderTest = { saveClip, overlay, addMark, endSession, cleanOld };
  app.setAppUserModelId('com.rewinder.app');
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    if (!source) return cb({});
    const grant = { video: source };
    if (settings.get().replay.system && process.platform === 'win32') grant.audio = 'loopback';
    cb(grant);
  }, { useSystemPicker: false });
  // The recorder window may use screen/mic; the main window may only listen to the microphone (for the "Test microphone" button).
  const mainWc = () => { const w = ctx.getWin(); return w && !w.isDestroyed() ? w.webContents : null; };
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    if (perm === 'fullscreen') return cb(wc === mainWc());          // video full-screen buttons
    if (perm !== 'media') return cb(false);
    if (rec && wc === rec.win.webContents) return cb(true);
    const types = (details && details.mediaTypes) || [];
    cb(wc === mainWc() && types.length > 0 && types.every(t => t === 'audio'));
  });
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin, details) => {
    if (perm === 'fullscreen') return !!wc && wc === mainWc();
    if (perm !== 'media' || !wc) return false;
    if (rec && wc === rec.win.webContents) return true;
    return wc === mainWc() && (!details || !details.mediaType || details.mediaType === 'audio');
  });

  ipcMain.on('rec:chunk', (e, ab) => { if (rec && e.sender === rec.win.webContents && rec.proc.stdin.writable) rec.proc.stdin.write(Buffer.from(ab)); });
  ipcMain.on('rec:track', (e, id, label, kind, ab) => {
    if (rec && e.sender === rec.win.webContents && typeof id === 'string') tracks.feed(id.slice(0, 80), String(label).slice(0, 60), kind === 'mic' ? 'mic' : 'system', Buffer.from(ab), Date.now());
  });
  ipcMain.on('rec:warn', async (e, kind, msg) => {
    if (!rec || e.sender !== rec.win.webContents) return;
    if (kind === 'mic') { status.micError = String(msg).slice(0, 200); push(); }
    else if (kind === 'micname') { status.micName = String(msg).slice(0, 120); push(); }
    else if (kind === 'micback' && status.running && status.micError && settings.get().replay.mic) {   // a microphone appeared: restart so it is recorded
      const g = autoStarted ? current : null; const was = autoStarted; await stop(); autoStarted = was && !!g; await start(g ? { game: g } : {});
    }
  });
  ipcMain.on('rec:started', (e, info) => { if (rec && e.sender === rec.win.webContents && rec.ready) rec.ready.resolve(info); });
  ipcMain.on('rec:error', (e, msg) => {
    if (!rec || e.sender !== rec.win.webContents) return;
    if (rec.ready && status.starting) rec.ready.reject(new Error(msg)); else fail(msg);
  });

  ipcMain.handle('replay:state', () => ({ ...status, autoStarted, seconds: settings.get().replay.seconds }));
  ipcMain.handle('replay:start', () => { suppress = 0; return start(current && settings.get().replay.mode === 'auto' ? { game: current } : {}); });
  ipcMain.handle('replay:stop', () => stop(true));
  ipcMain.handle('replay:save', () => saveClip());
  ipcMain.handle('replay:mark', () => addMark(false));
  ipcMain.handle('replay:markSave', (_, id) => (id === 'all' ? saveAllMarks() : saveMark(+id)));
  ipcMain.handle('replay:markDrop', (_, id) => dropMark(+id));
  ipcMain.handle('storage:info', () => storageInfo());
  ipcMain.handle('storage:clean', (_, days, dry) => cleanOld(days, !!dry));
  ipcMain.handle('clips:discord', (_, f) => shareDiscord(f));
  ipcMain.handle('clips:montage', (_, o) => montage(o));
  ipcMain.handle('settings:get', () => ({ ...settings.get(), dirResolved: settings.clipsDir(), caps: caps() }));
  ipcMain.handle('settings:set', (_, patch) => applySettings(patch));
  ipcMain.handle('sources', async () => {
    const all = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 240, height: 135 }, fetchWindowIcons: false });
    return all.filter(s => !s.thumbnail.isEmpty() || s.id.startsWith('screen:')).slice(0, 24)
      .map(s => ({ id: s.id, name: s.name, screen: s.id.startsWith('screen:'), thumb: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL() }));
  });
  ipcMain.handle('clips:list', () => listClips());
  ipcMain.handle('clips:meta', async (_, f) => (inClips(f) ? { ...(await clipMeta(f)), marks: marksOf(f) } : { dur: 0, thumb: '', marks: [] }));
  ipcMain.handle('clips:open', async (_, f) => { if (!inClips(f)) return 'That clip no longer exists.'; return shell.openPath(f); });
  ipcMain.handle('clips:folder', async () => { const d = settings.clipsDir(); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });
  ipcMain.handle('clips:delete', async (_, f) => {
    if (!inClips(f)) return false;
    try { await shell.trashItem(f); editor.removeSidecar(f); setInfo(f, null); return true; } catch { return false; }
  });
  // A game's own icon, read from its .exe by Windows (cached for the session).
  const icons = new Map();
  ipcMain.handle('games:icon', async (_, exe) => {
    if (typeof exe !== 'string' || !/\.exe$/i.test(exe) || exe.length > 400) return '';
    if (icons.has(exe)) return icons.get(exe);
    let url = '';
    try { if (fs.existsSync(exe)) { const img = await app.getFileIcon(exe, { size: 'large' }); if (!img.isEmpty()) url = img.toDataURL(); } } catch {}
    icons.set(exe, url); return url;
  });
  // Which .exe a game is, for its icon: remembered from detection, else looked up in the Steam libraries.
  // Copy the clip file itself, so it can be pasted into a chat or a folder.
  ipcMain.handle('clips:copy', (_, f) => copyClip(f));
  ipcMain.handle('clips:fav', (_, f, on) => { if (!inClips(f)) return false; setInfo(f, { fav: !!on }); return !!on; });
  ipcMain.handle('games:art', async (_, label, exe) => (typeof label === 'string' && label.length < 120 ? gameArt(label, typeof exe === 'string' ? exe : '').catch(() => null) : null));
  ipcMain.handle('games:exe', async (_, label) => (typeof label === 'string' && label.length < 120 ? findExe(label) : ''));
  // Rename a clip (and its separate sounds folder). Names keep their extension and must be valid on Windows.
  ipcMain.handle('clips:rename', async (_, f, name) => {
    if (!inClips(f)) return { error: 'That clip no longer exists.' };
    const namesFile = path.join(path.dirname(f), '.rewinder', 'names.json');
    let names = {}; try { names = JSON.parse(fs.readFileSync(namesFile, 'utf8')) || {}; } catch {}
    const curName = path.parse(f).name, original = typeof names[curName] === 'string' ? names[curName] : curName;
    if (!String(name || '').trim()) name = original;
    name = String(name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().replace(/[. ]+$/, '').slice(0, 120);
    if (!name) return { error: 'Type a name for the clip.' };
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) return { error: 'Windows does not allow that name.' };
    const to = path.join(path.dirname(f), name + path.extname(f));
    if (to === f) return { path: f, url: pathToFileURL(f).href, name };
    if (fs.existsSync(to) && to.toLowerCase() !== f.toLowerCase()) return { error: 'Another clip already has that name.' };
    try { fs.renameSync(f, to); }
    catch (e) { return { error: e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES' ? 'The clip is open in another program. Close it and try again.' : 'Could not rename: ' + e.message }; }
    try { const a = editor.sideDir(f), b = editor.sideDir(to); if (fs.existsSync(a)) fs.renameSync(a, b); } catch {}
    moveInfo(f, to);
    try { delete names[curName]; if (name !== original) names[name] = original; fs.mkdirSync(path.dirname(namesFile), { recursive: true }); fs.writeFileSync(namesFile, JSON.stringify(names, null, 1)); } catch {}
    return { path: to, url: pathToFileURL(to).href, name };
  });
  editor.init(ctx, { inClips, probe: f => probe(ctx.ffmpeg, f), marksOf, setInfo });
  ipcMain.handle('clips:setfolder', async () => {
    const r = await dialog.showOpenDialog(ctx.getWin(), { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  registerHotkey();
  wantScanner();
  checkDisk(); diskTimer = setInterval(checkDisk, 60000);
  setTimeout(autoClean, process.env.REWINDER_TEST_CAPTURE ? 1500 : 20000); setInterval(autoClean, 6 * 3600000);
  if (settings.get().replay.autostart && settings.get().replay.mode !== 'auto') start();
}

// newest clip: the one saved last in this session, else the newest file in the clips folder
function newestClip() {
  if (lastClip && fs.existsSync(lastClip)) return lastClip;
  try { const l = listClips(); return l.length ? l[0].path : ''; } catch { return ''; }
}
const api = {
  status: () => ({ running: !!rec && status.running, starting: status.starting, saving: status.saving, buffered: status.buffered || 0, startedAt: status.startedAt || 0, seconds: settings.get().replay.seconds,
    mic: !!settings.get().replay.mic, game: gameLabel(current) || '', hotkey: settings.get().replay.hotkey, mode: settings.get().replay.mode }),
  startBuffer: () => { suppress = 0; return start(current && settings.get().replay.mode === 'auto' ? { game: current } : {}); },
  stopBuffer: () => stop(true),
  save: seconds => saveClip(true, seconds),
  newestClip,
  fav(f) { if (!f || !inClips(f)) return null; const info = readInfo(path.dirname(f))[path.basename(f)] || {}; const on = !info.fav; setInfo(f, { fav: on }); emit({ type: 'clips-changed' }); return on; },
  copy: f => copyClip(f),
  mark: () => addMark(true),
  marks: () => marksOut(),
  async set(patch) { const r = await applySettings(patch); emit({ type: 'settings' }); return r; }
};
module.exports = { init, api, start: () => { suppress = 0; return start(); }, stop: () => stop(true), saveClip, status: () => ({ ...status }), isRunning: () => !!rec && status.running, shutdown: () => { overlay.destroy(); return teardown(); }, unregister: () => globalShortcut.unregisterAll() };
