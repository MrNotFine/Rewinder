// Shared by the encoder (Node) and the window (browser) so the estimate matches the real job.
(function (root) {
  const MB = 1000000; // decimal, so results also fit limits counted in 1024s

  const FORMATS = {
    mp4:  { label: 'MP4 · H.264 (works everywhere)', ext: 'mp4', video: true, gain: 1 },
    hevc: { label: 'MP4 · H.265 (smaller, fewer players)', ext: 'mp4', video: true, gain: 1.5 },
    webm: { label: 'WebM · VP9 (web, Discord, browsers)', ext: 'webm', video: true, gain: 1.35 },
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
    const audio = !o.hasAudio ? 0 : total > 700 ? 128 : total > 350 ? 96 : total > 160 ? 64 : 32;
    let video = Math.floor(total - audio);
    if (o.sourceKbps) video = Math.min(video, Math.ceil(o.sourceKbps)); // never inflate a file
    const eff = video * f.gain;
    let shortSide = eff >= 8000 ? 0 : eff >= 4000 ? 1080 : eff >= 1800 ? 720 : eff >= 700 ? 480 : eff >= 200 ? 360 : 240;
    if (o.maxShort) shortSide = shortSide ? Math.min(shortSide, o.maxShort) : o.maxShort;
    return { format, audioOnly: false, video, audio, shortSide, eff, ok: video >= 40 };
  }

  function quality(p) {
    const k = p.eff;
    if (p.audioOnly) return k >= 128 ? ['Great', 'good'] : k >= 96 ? ['Good', 'good'] : k >= 64 ? ['Fair', 'mid'] : k >= 32 ? ['Rough', 'bad'] : ['Very poor: trim more', 'bad'];
    return k >= 4000 ? ['Great', 'good'] : k >= 1800 ? ['Good', 'good'] : k >= 700 ? ['Fair', 'mid'] : k >= 200 ? ['Rough', 'bad'] : ['Very poor: trim more', 'bad'];
  }

  const api = { MB, FORMATS, EXTS, plan, quality };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Plan = api;
})(typeof window !== 'undefined' ? window : globalThis);
