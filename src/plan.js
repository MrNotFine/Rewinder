// Shared by the encoder (Node) and the window (browser) so the estimate matches the real job.
(function (root) {
  const MB = 1000000; // decimal, so results also fit limits counted in 1024s

  const FORMATS = {
    mp4:  { label: 'MP4 · H.264 (works everywhere)', ext: 'mp4', video: true, gain: 1 },
    hevc: { label: 'MP4 · H.265 (smaller, fewer players)', ext: 'mp4', video: true, gain: 1.5 },
    webm: { label: 'WebM · VP9 (web, Discord, browsers)', ext: 'webm', video: true, gain: 1.35 },
    gif:  { label: 'GIF · animation, no sound', ext: 'gif', video: true, gif: true, gain: 1 },
    mp3:  { label: 'MP3 · audio only', ext: 'mp3', video: false, gain: 1 }
  };

  const EXTS = {
    video: ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'flv', 'f4v', 'ts', 'mts', 'm2ts', 'mpg', 'mpeg', 'vob', '3gp', '3g2', 'ogv', 'asf', 'mxf', 'divx', 'dv', 'rm', 'rmvb', 'gif'],
    audio: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'aif', 'amr', 'ac3', 'mka']
  };

  // o: { format, targetMB, length, hasVideo, hasAudio, sourceKbps, maxShort }
  function plan(o) {
    const format = o.hasVideo ? (FORMATS[o.format] ? o.format : 'mp4') : 'mp3';
    const f = FORMATS[format];
    const total = o.targetMB * MB * 8 / 1000 * 0.96 / o.length;
    if (!f.video) {
      let a = Math.min(320, Math.floor(total));
      if (o.sourceKbps) a = Math.min(a, Math.max(8, Math.ceil(o.sourceKbps)));
      return { format, audioOnly: true, video: 0, audio: a, shortSide: 0, eff: a, ok: a >= 8 };
    }
    if (f.gif) return planGif(o);
    const audio = !o.hasAudio ? 0 : total > 700 ? 128 : total > 350 ? 96 : total > 160 ? 64 : 32;
    let video = Math.floor(total - audio);
    if (o.sourceKbps) video = Math.min(video, Math.ceil(o.sourceKbps)); // never inflate a file
    const eff = video * f.gain;
    let shortSide = eff >= 8000 ? 0 : eff >= 4000 ? 1080 : eff >= 1800 ? 720 : eff >= 700 ? 480 : eff >= 200 ? 360 : 240;
    if (o.maxShort) shortSide = shortSide ? Math.min(shortSide, o.maxShort) : o.maxShort;
    return { format, audioOnly: false, video, audio, shortSide, eff, ok: video >= 40 };
  }

  // GIFs have no bitrate: size comes from picture size x frame rate x length. Pick the largest width and
  // frame rate whose estimate fits; the encoder measures the real file and shrinks further if needed.
  const GIF_BPP = 0.11; // bytes per pixel per frame for palette + ordered dither, measured on game footage
  const GIF_STEPS = [[20, 640], [15, 640], [15, 540], [15, 480], [12, 480], [12, 400], [12, 360], [10, 360], [10, 320], [10, 280], [8, 240], [8, 200], [6, 160]];
  function gifBytes(width, fps, length) { return width * Math.round(width * 9 / 16) * fps * length * GIF_BPP; }
  function planGif(o) {
    const budget = o.targetMB * MB * 0.92;
    let cap = o.maxShort ? Math.round(o.maxShort * 16 / 9) : 0;
    if (o.sourceWidth) cap = cap ? Math.min(cap, o.sourceWidth) : o.sourceWidth;
    const steps = GIF_STEPS.map(([fps, w]) => [fps, cap ? Math.min(w, cap) : w]);
    let pick = steps.find(([fps, w]) => gifBytes(w, fps, o.length) <= budget);
    const ok = !!pick || gifBytes(160, 6, o.length) <= budget * 2;
    if (!pick) pick = steps[steps.length - 1];
    const [fps, width] = pick;
    return { format: 'gif', gif: true, audioOnly: false, video: 0, audio: 0, fps, width, shortSide: Math.round(width * 9 / 16), eff: width, ok };
  }

  function quality(p) {
    const k = p.eff;
    if (p.gif) return k >= 540 ? ['Good', 'good'] : k >= 400 ? ['Fair', 'mid'] : k >= 280 ? ['Small', 'mid'] : ['Tiny: trim more', 'bad'];
    if (p.audioOnly) return k >= 128 ? ['Great', 'good'] : k >= 96 ? ['Good', 'good'] : k >= 64 ? ['Fair', 'mid'] : k >= 32 ? ['Rough', 'bad'] : ['Very poor: trim more', 'bad'];
    return k >= 4000 ? ['Great', 'good'] : k >= 1800 ? ['Good', 'good'] : k >= 700 ? ['Fair', 'mid'] : k >= 200 ? ['Rough', 'bad'] : ['Very poor: trim more', 'bad'];
  }

  const api = { MB, FORMATS, EXTS, plan, quality, gifBytes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Plan = api;
})(typeof window !== 'undefined' ? window : globalThis);
