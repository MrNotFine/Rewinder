// All media work happens here, on this computer, using the bundled FFmpeg.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Plan = require('./plan');
const MB = Plan.MB;

function run(ffmpeg, args, job, onTime, cwd) {
  return new Promise((resolve, reject) => {
    if (job && job.cancelled) return reject(new Error('cancelled'));
    const child = spawn(ffmpeg, args, { windowsHide: true, cwd });
    if (job) job.child = child;
    let log = '', buf = '';
    child.stderr.on('data', d => { log = (log + d).slice(-30000); });
    child.stdout.on('data', d => {
      buf += d;
      const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) {
        const m = l.match(/^out_time_us=(\d+)/);
        if (m && onTime) onTime(+m[1] / 1e6);
      }
    });
    child.on('error', reject);
    child.on('close', code => {
      if (job && job.cancelled) reject(new Error('cancelled'));
      else resolve({ code, log });
    });
  });
}

async function probe(ffmpeg, file) {
  const stat = await fs.promises.stat(file);
  if (!stat.isFile()) throw new Error('That is not a file.');
  const { log } = await run(ffmpeg, ['-hide_banner', '-i', file]);
  const lines = log.split('\n');
  const v = lines.find(l => /Stream #.*Video:/.test(l) && !/attached pic/.test(l));
  const audio = lines.filter(l => /Stream #.*Audio:/.test(l));
  if (!v && !audio.length) throw new Error('No readable video or audio was found in that file.');
  const d = log.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!d) throw new Error('The length of this file could not be read.');
  const dur = +d[1] * 3600 + +d[2] * 60 + +d[3];
  if (!(dur > 0)) throw new Error('This file has no length.');
  const dim = v && v.match(/, (\d{2,5})x(\d{2,5})/);
  const fps = v && v.match(/(\d+(?:\.\d+)?) fps/);
  return {
    path: file, name: path.basename(file), bytes: stat.size, dur,
    hasVideo: !!v, width: dim ? +dim[1] : 0, height: dim ? +dim[2] : 0, fps: fps ? +fps[1] : 0,
    hdr: !!v && /smpte2084|arib-std-b67/.test(v),
    audioTracks: audio.length
  };
}

function freeName(dir, base, targetMB, ext) {
  let out = path.join(dir, `${base}-${targetMB}MB.${ext}`);
  for (let i = 2; fs.existsSync(out); i++) out = path.join(dir, `${base}-${targetMB}MB (${i}).${ext}`);
  return out;
}

const TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';

// Returns { pre: [...filter_complex args], map: [...] } for the audio side.
function audioInput(info, mix) {
  if (mix && info.audioTracks > 1) {
    const ins = Array.from({ length: info.audioTracks }, (_, i) => `[0:a:${i}]`).join('');
    return {
      pre: ['-filter_complex', `${ins}amix=inputs=${info.audioTracks}:duration=longest:normalize=0,alimiter=limit=0.95[aout]`],
      map: ['-map', '[aout]']
    };
  }
  return { pre: [], map: ['-map', '0:a:0'] };
}

async function compress(ffmpeg, o, job, onProgress) {
  o = { ...o, input: path.resolve(o.input), outDir: o.outDir ? path.resolve(o.outDir) : undefined };
  const info = await probe(ffmpeg, o.input);
  const start = Math.max(0, Math.min(o.start || 0, info.dur));
  const end = Math.max(start, Math.min(o.end || info.dur, info.dur));
  const length = end - start;
  if (!(o.targetMB >= 1 && o.targetMB <= 4000)) throw new Error('Choose a size from 1 to 4000 MB.');
  if (length < 0.2) throw new Error('The selected part is too short.');
  const p = Plan.plan({
    format: o.format, targetMB: o.targetMB, length, hasVideo: info.hasVideo,
    hasAudio: info.audioTracks > 0 && !o.mute,
    sourceKbps: info.bytes * 8 / 1000 / info.dur, maxShort: o.maxShort || 0, sourceWidth: Math.max(info.width || 0, info.height || 0)
  });
  if (p.audioOnly && !info.audioTracks) throw new Error('This file has no audio to save as MP3.');
  if (!p.ok) throw new Error('This clip is too long for that size. Trim it or pick a larger size.');
  const ext = Plan.FORMATS[p.format].ext;

  const dir = o.outDir || path.dirname(o.input);
  const output = freeName(dir, path.parse(o.input).name, o.targetMB, ext);
  // An MP3 that already fits and is untouched: copy it instead of degrading it by re-encoding.
  if (p.audioOnly && ext === 'mp3' && path.extname(o.input).toLowerCase() === '.mp3' && start === 0 && length >= info.dur - 0.1 && info.bytes <= o.targetMB * MB) {
    await fs.promises.copyFile(o.input, output, fs.constants.COPYFILE_EXCL);
    return { output, bytes: info.bytes, format: 'mp3', unchanged: true };
  }
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rewinder-'));
  const partial = path.join(tmp, 'out.' + ext);
  const aud = audioInput(info, o.mixAudio);

  // Video filters.
  const vf = [];
  if (!p.audioOnly) {
    if (o.fps30 && info.fps > 30.5) vf.push('fps=30');
    if (p.shortSide) {
      const s = p.shortSide;
      vf.push(`scale=w='if(gt(iw,ih),-2,trunc(min(iw,${s})/2)*2)':h='if(gt(iw,ih),trunc(min(ih,${s})/2)*2,-2)'`);
    } else vf.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    if (info.hdr && o.tonemap) vf.push(TONEMAP);
  }
  const tonemapped = info.hdr && o.tonemap && !p.audioOnly;
  const q = !!o.extraQuality;
  const input = ['-ss', String(start), '-i', o.input, '-t', String(length)];
  const prog = ['-hide_banner', '-y', '-nostats', '-progress', 'pipe:1'];

  async function once(kbps, attempt) {
    const tag = attempt > 1 ? 'Tightening size · ' : '';
    if (p.audioOnly) {
      const ch = kbps < 64 ? '1' : '2';
      const args = [...prog, ...input, ...aud.pre, '-vn', ...aud.map, '-c:a', 'libmp3lame', '-b:a', kbps + 'k', '-ac', ch];
      if (kbps <= 24) args.push('-ar', '16000'); else if (kbps < 64) args.push('-ar', '22050');
      args.push(partial);
      const r = await run(ffmpeg, args, job, t => onProgress({ percent: Math.min(99, t / length * 100), text: tag + 'Converting audio' }), tmp);
      if (r.code !== 0) throw new Error('FFmpeg could not convert this file.\n' + r.log.trim().split('\n').slice(-4).join('\n'));
      return;
    }
    for (const pass of [1, 2]) {
      let venc;
      if (p.format === 'hevc') {
        venc = ['-c:v', 'libx265', '-preset', q ? 'medium' : 'veryfast', '-b:v', kbps + 'k', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1',
          '-x265-params', `pass=${pass}:stats=pass-x265.log:log-level=error`];
      } else if (p.format === 'webm') {
        venc = ['-c:v', 'libvpx-vp9', '-b:v', kbps + 'k', '-pix_fmt', 'yuv420p', '-row-mt', '1', '-tile-columns', '2', '-deadline', 'good',
          '-cpu-used', pass === 1 ? '4' : q ? '1' : '3', '-pass', String(pass), '-passlogfile', 'pass'];
      } else {
        venc = ['-c:v', 'libx264', '-preset', q ? 'slow' : 'veryfast', '-b:v', kbps + 'k', '-maxrate', Math.round(kbps * 1.5) + 'k',
          '-bufsize', kbps * 2 + 'k', '-pix_fmt', 'yuv420p', '-pass', String(pass), '-passlogfile', 'pass'];
      }
      const args = [...prog, ...input, ...(pass === 2 ? aud.pre : []), '-map', '0:V:0', '-vf', vf.join(','), ...venc];
      if (tonemapped) args.push('-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709');
      if (pass === 1) args.push('-an', '-f', 'null', '-');
      else {
        if (p.audio) args.push(...aud.map, '-c:a', p.format === 'webm' ? 'libopus' : 'aac', '-b:a', p.audio + 'k', '-ac', '2');
        else args.push('-an');
        if (ext === 'mp4') args.push('-movflags', '+faststart');
        args.push(partial);
      }
      const r = await run(ffmpeg, args, job, t => onProgress({
        percent: Math.min(99, ((pass - 1) + Math.min(1, t / length)) * 50), text: `${tag}Pass ${pass} of 2`
      }), tmp);
      if (r.code !== 0) throw new Error('FFmpeg could not convert this video.\n' + r.log.trim().split('\n').slice(-4).join('\n'));
    }
  }

  // GIF: one pass with its own colour palette (palettegen/paletteuse). If the file comes out too big, shrink the
  // picture (and later the frame rate) by the measured overshoot and try again.
  if (p.gif) {
    try {
      let width = p.width, fps = p.fps;
      for (let attempt = 1; attempt <= 5; attempt++) {
        const scale = `scale='if(gte(iw,ih),min(${width},iw),-2)':'if(gte(iw,ih),-2,min(${width},ih))':flags=lanczos`;
        const pre = [`fps=${fps}`, scale]; if (info.hdr && o.tonemap) pre.push(TONEMAP);
        const dither = q ? 'dither=sierra2_4a' : 'dither=bayer:bayer_scale=4';
        const graph = `[0:V:0]${pre.join(',')},split[a][b];[a]palettegen=max_colors=${q ? 256 : 192}:stats_mode=diff[p];[b][p]paletteuse=${dither}:diff_mode=rectangle`;
        const args = [...prog, ...input, '-filter_complex', graph, '-an', '-loop', '0', partial];
        const tag = attempt > 1 ? 'Tightening size · ' : '';
        const r = await run(ffmpeg, args, job, t => onProgress({ percent: Math.min(99, t / length * 100), text: tag + 'Making GIF' }), tmp);
        if (r.code !== 0) throw new Error('FFmpeg could not make a GIF from this video.\n' + r.log.trim().split('\n').slice(-4).join('\n'));
        const bytes = (await fs.promises.stat(partial)).size;
        if (bytes <= o.targetMB * MB) {
          try { await fs.promises.copyFile(partial, output, fs.constants.COPYFILE_EXCL); }
          catch (e) { throw new Error('Could not save the file to ' + dir + '. Pick another folder.'); }
          return { output, bytes, format: 'gif' };
        }
        const k = Math.sqrt(o.targetMB * MB / bytes) * 0.93;
        if (fps > 10 && k < 0.85) fps = Math.max(10, Math.round(fps * k)); else width = Math.floor(width * k);
        if (width < 96) break;
      }
      throw new Error('Could not get the GIF under that size. Trim the clip or pick a larger size.');
    } finally {
      await fs.promises.rm(tmp, { recursive: true, force: true });
    }
  }

  try {
    let kbps = p.audioOnly ? p.audio : p.video;
    const floor = p.audioOnly ? 8 : 20;
    for (let attempt = 1; attempt <= 3; attempt++) {
      await once(kbps, attempt);
      const bytes = (await fs.promises.stat(partial)).size;
      if (bytes <= o.targetMB * MB) {
        try { await fs.promises.copyFile(partial, output, fs.constants.COPYFILE_EXCL); }
        catch (e) { throw new Error('Could not save the file to ' + dir + '. Pick another folder.'); }
        return { output, bytes, format: p.format };
      }
      if (p.audioOnly && kbps <= 8) break;
      kbps = Math.floor(kbps * (o.targetMB * MB / bytes) * 0.94);
      if (kbps < floor) break;
    }
    throw new Error('Could not get under that size. Trim the clip or pick a larger size.');
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
}

module.exports = { probe, compress, run };
