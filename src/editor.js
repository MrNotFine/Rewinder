// Clip editor, main side: the separate sounds saved next to each clip, and "save an edited copy".
const { ipcMain, app } = require('electron');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { run } = require('./encoder');
const settings = require('./settings');

const sideDir = clip => path.join(path.dirname(clip), '.rewinder', path.parse(clip).name);
function readSidecar(clip) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(sideDir(clip), 'tracks.json'), 'utf8'));
    const tr = (j.tracks || []).filter(t => t && typeof t.file === 'string' && t.file === path.basename(t.file) && fs.existsSync(path.join(sideDir(clip), t.file)));
    return tr.length ? { ...j, tracks: tr } : null;
  } catch { return null; }
}
function removeSidecar(clip) { try { fs.rmSync(sideDir(clip), { recursive: true, force: true }); } catch {} }

// Writes the FLAC files + tracks.json for a clip that was just saved. Optionally embeds them in the MP4.
async function saveTracks(ffmpeg, clip, tracks, a, b, length, opts) {
  const dir = sideDir(clip);
  const done = await tracks.exportClip(ffmpeg, a, b, dir);
  if (!done.length) { removeSidecar(clip); return 0; }
  fs.writeFileSync(path.join(dir, 'tracks.json'), JSON.stringify({ version: 1, length, tracks: done }, null, 2));
  if (process.platform === 'win32') { try { spawn('attrib', ['+h', path.dirname(dir)], { windowsHide: true }).on('error', () => {}); } catch {} }
  if (opts && opts.embed) {
    const tmp = clip + '.tmp.mp4';
    const args = ['-hide_banner', '-y', '-v', 'error', '-i', clip, ...done.flatMap(t => ['-i', path.join(dir, t.file)]),
      '-map', '0:v:0', '-map', '0:a?', ...done.flatMap((t, i) => ['-map', `${i + 1}:a`]),
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k'];
    let k = 0;
    if (opts.hasMix) { args.push('-c:a:0', 'copy', '-metadata:s:a:0', 'title=Mix (everything)', '-metadata:s:a:0', 'handler_name=Mix (everything)'); k = 1; }
    done.forEach((t, i) => args.push(`-metadata:s:a:${k + i}`, 'title=' + t.label, `-metadata:s:a:${k + i}`, 'handler_name=' + t.label));
    args.push('-movflags', '+faststart', '-f', 'mp4', tmp);
    const r = await run(ffmpeg, args);
    if (r.code === 0 && fs.existsSync(tmp) && fs.statSync(tmp).size > 1000) fs.renameSync(tmp, clip); else fs.rmSync(tmp, { force: true });
  }
  return done.length;
}

/* ---------- files opened from Compress: no sidecar, so separate audio tracks inside the file are pulled out ---------- */
const MEDIA = /\.(mp4|mov|m4v|mkv|webm|avi|wmv|flv|ts|mts|m2ts|3gp|mpg|mpeg|ogv|mp3|wav|flac|m4a|aac|ogg|opus|wma)$/i;
const extracted = new Map();   // key -> { dir, tracks }
async function audioStreams(ffmpeg, f) {
  const { log } = await run(ffmpeg, ['-hide_banner', '-i', f]);
  const out = []; let cur = null;
  for (const l of log.split('\n')) {
    if (/^\s*Stream #/.test(l)) { cur = /Audio:/.test(l) ? { title: '' } : null; if (cur) out.push(cur); continue; }
    const m = cur && l.match(/^\s*(title|handler_name)\s*:\s*(.+)$/);
    if (m && (m[1] === 'title' || !cur.title) && !/^(SoundHandler|ISO Media file)/i.test(m[2])) cur.title = m[2].trim();
  }
  return out;
}
async function extractTracks(ffmpeg, f) {
  const st = fs.statSync(f), key = `${f}|${st.mtimeMs}|${st.size}`;
  if (extracted.has(key)) return extracted.get(key);
  const streams = await audioStreams(ffmpeg, f);
  if (streams.length < 2) { extracted.set(key, null); return null; }
  const dir = path.join(app.getPath('temp'), 'rewinder-edit', crypto.createHash('sha1').update(key).digest('hex').slice(0, 16));
  fs.mkdirSync(dir, { recursive: true });
  const tracks = [];
  for (let i = 0; i < streams.length; i++) {
    const label = streams[i].title || `Audio track ${i + 1}`;
    if (/^mix \(everything\)$/i.test(label)) continue;            // Rewinder's own mixed copy would double every sound
    const file = `a${i}.flac`, out = path.join(dir, file);
    if (!fs.existsSync(out)) { const r = await run(ffmpeg, ['-hide_banner', '-v', 'error', '-y', '-i', f, '-map', `0:a:${i}`, '-vn', '-c:a', 'flac', '-ar', '48000', out]); if (r.code !== 0) continue; }
    tracks.push({ id: 'a' + i, label, kind: /mic/i.test(label) ? 'mic' : 'app', file });
  }
  const res = tracks.length ? { dir, tracks } : null;
  extracted.set(key, res); return res;
}

function init(ctx, h) {
  const allowed = f => h.inClips(f) || (typeof f === 'string' && MEDIA.test(f) && fs.existsSync(f));
  // The separate sounds for a file: saved next to a clip, or pulled out of a multi-track file.
  async function sounds(f) {
    const side = readSidecar(f); if (side) return { dir: sideDir(f), tracks: side.tracks };
    if (h.inClips(f) && !/\.(mkv|mov|mp4)$/i.test(f)) return null;
    try { return await extractTracks(ctx.ffmpeg, f); } catch { return null; }
  }
  ipcMain.handle('clips:tracks', async (_, f) => {
    if (!allowed(f)) return null;
    const side = await sounds(f); let dur = 0, pr = {};
    try { pr = await h.probe(f); dur = pr.dur; } catch {}
    let st = null; try { st = fs.statSync(f); } catch {}
    return { url: pathToFileURL(f).href, dur, width: pr.width || 0, height: pr.height || 0, fps: pr.fps || 0, bytes: st ? st.size : 0, mtimeMs: st ? st.mtimeMs : 0, nudge: side && side.nudge || 0, tracks: side ? side.tracks.map(t => ({ id: t.id, label: t.label, kind: t.kind, file: t.file, peak: t.peak })) : [] };
  });
  ipcMain.handle('clips:trackdata', async (_, f, file) => {
    if (!allowed(f) || typeof file !== 'string' || file !== path.basename(file)) return null;
    const side = await sounds(f); if (!side || !side.tracks.some(t => t.file === file)) return null;
    try { const b = fs.readFileSync(path.join(side.dir, file)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } catch { return null; }
  });
  // p = { path, start, end, gains: { [file]: 0..2, '': gain for the original sound }, nudge (ms) }
  ipcMain.handle('clips:edit', async (_, p) => {
    if (!p || !allowed(p.path)) return { error: 'That file no longer exists.' };
    try {
      const dur = (await h.probe(p.path)).dur;
      const start = Math.max(0, Math.min(dur - 0.2, +p.start || 0)), end = Math.max(start + 0.2, Math.min(dur, +p.end || dur)), len = end - start;
      const whole = start < 0.05 && end > dur - 0.05;
      const side = await sounds(p.path), dir = side ? side.dir : '';
      const nudge = Math.max(-1000, Math.min(1000, Math.round(+p.nudge || 0)));
      const g = k => { const v = +((p.gains || {})[k]); return Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : 1; };
      // Clips stay in the clips folder; other files get their edited copy next to the original.
      const isClip = h.inClips(p.path), out = isClip ? settings.clipsDir() : path.dirname(p.path);
      const ext = isClip || /\.(mp4|mov|m4v)$/i.test(p.path) ? '.mp4' : '.mkv', muxer = ext === '.mp4' ? 'mp4' : 'matroska';
      let file = path.join(out, path.parse(p.path).name + ' (edited)' + ext);
      for (let i = 2; fs.existsSync(file); i++) file = path.join(out, `${path.parse(p.path).name} (edited ${i})${ext}`);
      const tmp = file + '.part' + ext;
      const args = ['-hide_banner', '-y', '-v', 'error', '-ss', start.toFixed(3), '-t', len.toFixed(3), '-i', p.path];
      let filter = '', map = [], an = false;
      if (side) {
        const use = side.tracks.filter(t => g(t.file) > 0.01);
        use.forEach(t => args.push('-ss', start.toFixed(3), '-t', len.toFixed(3), '-i', path.join(dir, t.file)));
        if (!use.length) an = true;
        else {
          const parts = use.map((t, i) => `[${i + 1}:a]aresample=48000,volume=${g(t.file).toFixed(3)}${nudge > 0 ? `,adelay=${nudge}:all=1` : nudge < 0 ? `,atrim=start=${(-nudge / 1000).toFixed(3)},asetpts=PTS-STARTPTS` : ''}[s${i}]`);
          filter = parts.join(';') + ';' + use.map((_, i) => `[s${i}]`).join('') + (use.length > 1 ? `amix=inputs=${use.length}:duration=longest:normalize=0,` : '') + 'alimiter=limit=0.95[aout]';
          map = ['-map', '[aout]'];
        }
      } else if (g('') <= 0.01) an = true;
      else if (Math.abs(g('') - 1) > 0.01) { filter = `[0:a:0]volume=${g('').toFixed(3)}[aout]`; map = ['-map', '[aout]']; }
      else map = ['-map', '0:a:0?'];
      if (filter) args.push('-filter_complex', filter);
      args.push('-map', '0:v:0?', ...map);
      if (an) args.push('-an');
      if (whole) args.push('-c:v', 'copy');
      else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '60', '-pix_fmt', 'yuv420p');
      if (!an) args.push('-c:a', 'aac', '-b:a', '192k');
      args.push('-t', len.toFixed(3), ...(muxer === 'mp4' ? ['-movflags', '+faststart'] : []), '-f', muxer, tmp);
      const r = await run(ctx.ffmpeg, args);
      if (r.code !== 0 || !fs.existsSync(tmp) || fs.statSync(tmp).size < 1000) { fs.rmSync(tmp, { force: true }); throw new Error(r.log.trim().split('\n').slice(-2).join(' ') || 'FFmpeg stopped.'); }
      fs.renameSync(tmp, file);
      // marks move with the trim
      if (isClip && h.marksOf) { const mk = h.marksOf(p.path).filter(x => x > start && x < end).map(x => Math.round((x - start) * 10) / 10); if (mk.length) h.setInfo(file, { marks: mk }); }
      return { path: file };
    } catch (e) { return { error: e.message || String(e) }; }
  });
}

module.exports = { sideDir, readSidecar, removeSidecar, saveTracks, init };
