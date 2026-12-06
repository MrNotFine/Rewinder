// Rolling per-sound recording. Every sound (game, Spotify, microphone...) is stored as its own
// 48 kHz stereo 16-bit stream with wall-clock timestamps, so a clip can cut each one to the same moment.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const RATE = 48000, FRAME = 4;            // stereo s16
const GAP_FILL_MS = 40;                  // gaps up to this long inside a stream are filled with silence
const NEW_FILE_GAP_MS = 1000;            // longer gaps start a new file (silent apps send nothing)
const FILE_MS = 10000;                   // rotate files so old audio can be deleted
const SILENT = 160;                      // peak (of 32768) below which a track counts as silent in a clip

let dir = '', tracks = new Map();        // id -> { id, label, kind, files: [{path,t0,n,fd}], cur }

function start(root) { stop(); dir = root; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); }
function stop() {
  for (const t of tracks.values()) for (const f of t.files) if (f.fd != null) { try { fs.closeSync(f.fd); } catch {} f.fd = null; }
  tracks = new Map();
  if (dir) fs.rm(dir, { recursive: true, force: true }, () => {});
  dir = '';
}
const safe = s => String(s).replace(/[^\w.-]+/g, '_').slice(0, 60);

function openFile(t, t0) {
  const f = { path: path.join(dir, `${safe(t.id)}.${Math.round(t0)}.pcm`), t0, n: 0, fd: fs.openSync(path.join(dir, `${safe(t.id)}.${Math.round(t0)}.pcm`), 'w') };
  t.files.push(f); t.cur = f; return f;
}
function closeCur(t) { if (t.cur && t.cur.fd != null) { try { fs.closeSync(t.cur.fd); } catch {} t.cur.fd = null; } t.cur = null; }

// buf: s16le stereo at 48 kHz. `wall` is when the last frame of buf was captured (Date.now()).
function feed(id, label, kind, buf, wall) {
  if (!dir || !buf || buf.length < FRAME) return;
  buf = buf.subarray(0, buf.length - (buf.length % FRAME));
  let t = tracks.get(id);
  if (!t) { t = { id, label, kind, files: [], cur: null }; tracks.set(id, t); }
  const frames = buf.length / FRAME, start = wall - frames / RATE * 1000;
  let f = t.cur;
  if (f) {
    const expected = f.t0 + f.n / RATE * 1000, gap = start - expected;
    if (gap > NEW_FILE_GAP_MS || f.n / RATE * 1000 >= FILE_MS) { closeCur(t); f = null; }
    else if (gap > GAP_FILL_MS) {
      const fill = Buffer.alloc(Math.round(gap / 1000 * RATE) * FRAME);
      fs.writeSync(f.fd, fill); f.n += fill.length / FRAME;
    }
  }
  if (!f) f = openFile(t, start);
  fs.writeSync(f.fd, buf); f.n += frames;
  // remember when this sound was last actually audible (checks every 8th sample, enough for a level)
  for (let i = 0; i + 1 < buf.length; i += FRAME * 8) if (Math.abs(buf.readInt16LE(i)) >= SILENT) { t.lastLoud = wall; break; }
}

function prune(keepMs) {
  const cutoff = Date.now() - keepMs;
  for (const [id, t] of tracks) {
    t.files = t.files.filter(f => {
      const end = f.t0 + f.n / RATE * 1000;
      if (f !== t.cur && end < cutoff) { if (f.fd != null) { try { fs.closeSync(f.fd); } catch {} } fs.rm(f.path, { force: true }, () => {}); return false; }
      return true;
    });
    if (!t.files.length) tracks.delete(id);
  }
}
const list = () => [...tracks.values()].map(t => ({ id: t.id, label: t.label, kind: t.kind }));

// Cut [a, b] (wall-clock ms) out of every track. Returns Buffers (silence where nothing was recorded).
function cut(a, b) {
  const frames = Math.max(1, Math.round((b - a) / 1000 * RATE)), out = [];
  for (const t of tracks.values()) {
    const pcm = Buffer.alloc(frames * FRAME); let any = false;
    for (const f of t.files) {
      const fEnd = f.t0 + f.n / RATE * 1000;
      if (fEnd <= a || f.t0 >= b) continue;
      let data; try { data = fs.readFileSync(f.path); } catch { continue; }
      const dstStart = Math.round((f.t0 - a) / 1000 * RATE);       // frame in pcm where the file begins (may be < 0)
      const srcFrom = Math.max(0, -dstStart), dstFrom = Math.max(0, dstStart);
      const count = Math.min(data.length / FRAME - srcFrom, frames - dstFrom);
      if (count > 0) { data.copy(pcm, dstFrom * FRAME, srcFrom * FRAME, (srcFrom + count) * FRAME); any = true; }
    }
    if (!any) continue;
    let peak = 0;
    for (let i = 0; i < pcm.length; i += 2) { const v = Math.abs(pcm.readInt16LE(i)); if (v > peak) peak = v; }
    out.push({ id: t.id, label: t.label, kind: t.kind, pcm, peak });
  }
  return out;
}

function encode(ffmpeg, pcm, outFile) {
  return new Promise(resolve => {
    const p = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', String(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'flac', outFile], { windowsHide: true });
    p.on('error', () => resolve(false)); p.stdin.on('error', () => {});
    p.on('exit', c => resolve(c === 0 && fs.existsSync(outFile)));
    p.stdin.end(pcm);
  });
}

// Writes one FLAC per sound that was actually audible and returns the metadata for tracks.json.
async function exportClip(ffmpeg, a, b, outDir) {
  let cuts = cut(a, b).filter(c => c.peak >= SILENT);
  // The whole-system track only stands in when no single app was heard (otherwise sounds would be counted twice).
  if (cuts.some(c => c.kind === 'app' || c.kind === 'game')) cuts = cuts.filter(c => c.kind !== 'system');
  fs.mkdirSync(outDir, { recursive: true });
  const done = [], used = new Set();
  for (const c of cuts) {
    let base = safe(c.label) || 'sound'; for (let i = 2; used.has(base); i++) base = `${safe(c.label)}-${i}`; used.add(base);
    const file = base + '.flac';
    if (await encode(ffmpeg, c.pcm, path.join(outDir, file))) done.push({ id: c.id, label: c.label, kind: c.kind, file, peak: Math.round(c.peak / 327.68) / 100 });
  }
  return done;
}

// Sounds that were audible within the last `ms` (what a clip saved now would contain).
function heard(ms) {
  const since = Date.now() - ms, out = [];
  for (const t of tracks.values()) if (t.kind !== 'system' && t.lastLoud && t.lastLoud >= since) out.push({ id: t.id, label: t.label, kind: t.kind });
  return out;
}
module.exports = { RATE, start, stop, feed, prune, list, cut, exportClip, heard, SILENT };
