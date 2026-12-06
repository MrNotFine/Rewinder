// Watches which programs are open (Windows PowerShell scan) and records the sound of single apps
// with the bundled ApplicationLoopback helper. Everything stays on this PC.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const tracks = require('./tracks');
const games = require('./games');

const HELPER = process.env.REWINDER_HELPER || path.join(__dirname, 'vendor', 'ApplicationLoopback.exe');
const MAX_APPS = 14;
const fake = () => !!process.env.REWINDER_FAKE_APPS;
const fakeScan = () => process.env.REWINDER_FAKE_SCAN || '';

let scanner = null, onScan = null, lastError = '', scanTimer = null;
let caps = new Map();              // name -> { child, pid, rem }
let cooldown = new Map();          // name -> time we may try again
let fakeTimers = [];
let failed = new Map();            // name -> { code, bytes } for helpers that quit

const supported = () => fake() || (fs.existsSync(HELPER) && (!!process.env.REWINDER_HELPER || (process.platform === 'win32' && process.arch === 'x64')));
const scanSupported = () => !!fakeScan() || process.platform === 'win32';

/* ---------- process scan ---------- */
let restarts = 0, restartTimer = null;
function startScan(cb) {
  stopScan(); onScan = cb; lastError = '';
  if (fakeScan()) {
    const read = () => { try { cb(JSON.parse(fs.readFileSync(fakeScan(), 'utf8'))); } catch {} };
    scanTimer = setInterval(read, 600); read(); return;
  }
  if (process.platform !== 'win32') { lastError = 'Game detection works on Windows only.'; return; }
  try {
    const script = path.join(app.getPath('userData'), 'rewinder-scan.ps1');
    fs.copyFileSync(path.join(__dirname, 'scan.ps1'), script);          // works from inside an asar archive too
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    scanner = child; let buf = '', err = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', d => {
      buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) {
        if (!l.startsWith('{')) continue;
        try { const j = JSON.parse(l); j.procs = Array.isArray(j.procs) ? j.procs : j.procs ? [j.procs] : []; lastError = ''; cb(j); } catch {}
      }
    });
    child.stderr.on('data', d => { err = (err + d).slice(-400); });
    child.on('error', e => { lastError = 'Could not start PowerShell: ' + e.message; });
    child.on('exit', code => {
      if (scanner !== child) return;
      scanner = null; if (code) lastError = 'The program scan stopped. ' + err.trim().split('\n')[0];
      // PowerShell can be closed by other programs: start the scan again (waiting longer each time it keeps failing).
      const cb2 = onScan; restarts = Math.min(restarts + 1, 6);
      clearTimeout(restartTimer); restartTimer = setTimeout(() => { if (!scanner && onScan === cb2 && cb2) startScan(cb2); }, 2000 * restarts);
    });
    child.stdout.once('data', () => { restarts = 0; });
  } catch (e) { lastError = 'Could not start the program scan: ' + e.message; }
}
function stopScan() {
  clearInterval(scanTimer); scanTimer = null; clearTimeout(restartTimer); restartTimer = null;
  if (scanner) { try { scanner.kill(); } catch {} scanner = null; }
  onScan = null;
}
const scanError = () => lastError;
const scanning = () => !!scanner || !!scanTimer;

/* ---------- per-app sound ---------- */
function captureApp(p, label, kind) {
  const name = games.norm(p.name);
  // The helper keeps recording until it can read a key from its input (its getchar call). An input that is
  // closed ('ignore') makes it stop at once and crash, so keep a pipe open and never write to it.
  const child = spawn(HELPER, [String(p.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  child.stdin.on('error', () => {});
  const c = { child, pid: p.pid, rem: Buffer.alloc(0), bytes: 0, label };
  caps.set(name, c);
  child.stdout.on('data', d => {
    const all = c.rem.length ? Buffer.concat([c.rem, d]) : d, usable = all.length - (all.length % 4);
    c.rem = all.subarray(usable); c.bytes += usable;
    if (usable) tracks.feed('app:' + name, label, kind, all.subarray(0, usable), Date.now());
  });
  child.on('error', e => { failed.set(name, { code: e.code || 'error', bytes: c.bytes, label }); if (caps.get(name) === c) caps.delete(name); cooldown.set(name, Date.now() + 30000); });
  child.on('exit', code => { if (caps.get(name) === c) { caps.delete(name); cooldown.set(name, Date.now() + 15000); if (code) failed.set(name, { code, bytes: c.bytes, label }); } });
}
function dropApp(name) { const c = caps.get(name); if (c) { try { c.child.kill(); } catch {} caps.delete(name); } failed.delete(name); }

// Called with every scan while recording: start/stop one helper per program that has a window.
function sync(scan, game) {
  if (!supported() || fake()) return;
  const wanted = new Map();
  for (const p of scan.procs || []) {
    const n = games.norm(p.name);
    if (!n || p.pid === process.pid || games.NO_AUDIO.has(n) || wanted.has(n)) continue;
    wanted.set(n, p);
  }
  if (game && !wanted.has(game.name)) wanted.set(game.name, { pid: game.pid, name: game.name, title: game.title });
  const order = [...wanted.keys()].sort((a, b) => (b === (game && game.name)) - (a === (game && game.name)));
  for (const [n, c] of caps) if (!wanted.has(n) || wanted.get(n).pid !== c.pid) dropApp(n);
  for (const n of order) {
    if (caps.size >= MAX_APPS) break;
    if (caps.has(n) || (cooldown.get(n) || 0) > Date.now()) continue;
    const isGame = !!game && game.name === n;
    captureApp(wanted.get(n), isGame ? `Game · ${games.pretty(n)}` : games.pretty(n), isGame ? 'game' : 'app');
  }
}
function stopApps() {
  for (const n of [...caps.keys()]) dropApp(n);
  cooldown.clear(); failed.clear();
  for (const t of fakeTimers) clearInterval(t);
  fakeTimers = [];
}

/* ---------- test double: two synthetic apps, beeping on the same wall-clock beat as the test video ---------- */
function startFake() {
  if (!fake()) return;
  const mk = (id, label, kind, freq, gated) => {
    let last = Date.now();
    fakeTimers.push(setInterval(() => {
      const now = Date.now(), frames = Math.round((now - last) / 1000 * 48000); if (frames < 1) return;
      const t0 = last; last = now;
      const buf = Buffer.alloc(frames * 4);
      for (let i = 0; i < frames; i++) {
        const w = t0 + i / 48, on = !gated || (w % 2000) < 100;
        const v = on ? Math.round(Math.sin(2 * Math.PI * freq * (w / 1000)) * 9000) : 0;
        buf.writeInt16LE(v, i * 4); buf.writeInt16LE(v, i * 4 + 2);
      }
      tracks.feed(id, label, kind, buf, now);
    }, 20));
  };
  mk('app:game', 'Game · Fake Quest', 'game', 330, true);
  mk('app:spotify', 'Spotify', 'app', 660, false);
}

// What the sound helper is doing, shown on the Clipping page so problems are visible.
function diag() {
  return {
    helper: fs.existsSync(HELPER),
    active: [...caps.values()].map(c => ({ label: c.label, heard: c.bytes > 0 })),
    failed: [...failed.values()].slice(0, 4).map(f => ({ label: f.label, code: f.code, bytes: f.bytes }))
  };
}

module.exports = { diag, supported, scanSupported, startScan, stopScan, scanError, scanning, sync, stopApps, startFake, HELPER };
