// Runs in a hidden window. Captures the screen and streams WebM chunks to the main process.
// Microphone (and system sound when no per-app capture exists) are also sent as separate sound tracks.
const api = window.recorder;
let mr = null, tracks = [], queue = Promise.resolve(), ctx = null, raf = 0;

async function tapper(cfg) {
  if (!ctx) ctx = new AudioContext({ sampleRate: 48000 });
  if (!cfg.tracks) return () => {};
  await ctx.audioWorklet.addModule('tap-worklet.js');
  return (node, id, label, kind) => {
    const tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
    tap.port.onmessage = e => api.track(id, label, kind, e.data);
    const mute = ctx.createGain(); mute.gain.value = 0;
    node.connect(tap); tap.connect(mute); mute.connect(ctx.destination);
  };
}

async function testStream(cfg) {
  // Animated stand-in for a screen, used only by automated tests. Flashes white on a 2-second wall-clock beat.
  const c = document.createElement('canvas'); c.width = 960; c.height = 540;
  const g = c.getContext('2d'), t0 = performance.now(); window.__t0 = t0;
  const draw = () => {
    const ms = performance.now() - t0, flash = (Date.now() % 2000) < 100;
    g.fillStyle = flash ? '#fff' : `hsl(${(ms / 20) % 360},70%,40%)`; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = flash ? '#000' : '#fff'; g.font = 'bold 120px sans-serif'; g.fillText('T=' + (ms / 1000).toFixed(1), 60, 300);
    raf = setTimeout(draw, 1000 / cfg.fps);
  };
  draw();
  const stream = c.captureStream(cfg.fps);
  const tap = await tapper(cfg), dest = ctx.createMediaStreamDestination();
  const tone = (freq, gated) => {
    const o = ctx.createOscillator(), gn = ctx.createGain(); o.frequency.value = freq; gn.gain.value = gated ? 0 : 0.2;
    o.connect(gn); o.start();
    if (gated) { const tc = ctx.currentTime + (2000 - (Date.now() % 2000)) / 1000; for (let k = 0; k < 900; k++) { gn.gain.setValueAtTime(0.5, tc + 2 * k); gn.gain.setValueAtTime(0, tc + 2 * k + 0.1); } }
    gn.connect(dest); return gn;
  };
  const sys = tone(440, true), mic = tone(880, false);
  tap(sys, 'system', 'System sound', 'system');
  tap(mic, 'mic', 'Microphone', 'mic');
  return new MediaStream([...stream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
}

// A microphone that is open but sends nothing at all (digital silence for 5 s) is usually muted or blocked by Windows.
function watchSilence(stream) {
  try {
    const ac2 = new AudioContext(), an = ac2.createAnalyser(); an.fftSize = 512; ac2.createMediaStreamSource(stream).connect(an);
    const d = new Uint8Array(an.fftSize); let heard = false, n = 0;
    const iv = setInterval(() => {
      an.getByteTimeDomainData(d); if (d.some(v => v !== 128)) heard = true;
      if (heard || ++n >= 20) { clearInterval(iv); ac2.close().catch(() => {}); if (!heard) api.warn('mic', 'The microphone is open but sends complete silence (muted, wrong device, or blocked by Windows)'); }
    }, 250);
  } catch {}
}

// A microphone plugged in after the buffer started without one: ask for a restart so it is recorded.
let micMissing = false;
navigator.mediaDevices.addEventListener('devicechange', async () => {
  if (!micMissing) return;
  try { if ((await navigator.mediaDevices.enumerateDevices()).some(d => d.kind === 'audioinput')) { micMissing = false; api.warn('micback', ''); } } catch {}
});
// Cut a part out of the captured screen (a window, without Windows' yellow capture border). Frames are only
// re-labelled with a smaller visible area, so this costs next to nothing.
function cropped(track, c) {
  if (!c || typeof MediaStreamTrackProcessor !== 'function' || typeof MediaStreamTrackGenerator !== 'function') return track;
  const proc = new MediaStreamTrackProcessor({ track }), gen = new MediaStreamTrackGenerator({ kind: 'video' });
  const even = v => Math.max(0, Math.floor(v / 2) * 2);
  proc.readable.pipeThrough(new TransformStream({
    transform(frame, out) {
      try {
        const vr = frame.visibleRect || { x: 0, y: 0, width: frame.codedWidth, height: frame.codedHeight };
        const x = even(vr.x + c.x * vr.width), y = even(vr.y + c.y * vr.height);
        const w = even(Math.min(c.w * vr.width, vr.x + vr.width - x)), h = even(Math.min(c.h * vr.height, vr.y + vr.height - y));
        out.enqueue(w >= 16 && h >= 16 ? new VideoFrame(frame, { visibleRect: { x, y, width: w, height: h }, displayWidth: w, displayHeight: h }) : frame.clone());
      } catch { try { out.enqueue(frame.clone()); } catch {} }
      finally { frame.close(); }
    }
  })).pipeTo(gen.writable).catch(() => {});
  track.addEventListener('ended', () => { try { gen.stop(); } catch {} api.error('The captured screen or window was closed.'); });
  return gen;
}
async function realStream(cfg) {
  micMissing = false;
  const video = { frameRate: { ideal: cfg.fps, max: cfg.fps } };
  if (cfg.maxHeight) { video.height = { max: cfg.maxHeight }; video.width = { max: Math.round(cfg.maxHeight * 16 / 9 * 1.34) }; }
  const disp = await navigator.mediaDevices.getDisplayMedia({ video, audio: !!cfg.system });
  const out = disp.getVideoTracks().map(t => cropped(t, cfg.crop));
  const sources = [];
  if (cfg.system && disp.getAudioTracks().length) sources.push({ id: 'system', label: 'System sound', kind: 'system', stream: new MediaStream(disp.getAudioTracks()) });
  if (cfg.mic) {
    let stream = null, err = null;
    const tries = [];
    // The list the user picked from was made in another window, so the device id may differ here: match by name too.
    let id = '', name = '';
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
      const hit = window.rewinderMic.find(devs, cfg.micDevice, cfg.micLabel);
      if (hit) { id = hit.deviceId; name = hit.label; } else name = window.rewinderMic.defaultName(devs);
    } catch {}
    if (id) tries.push({ deviceId: { exact: id }, echoCancellation: false, noiseSuppression: true });
    tries.push({ echoCancellation: false, noiseSuppression: true }, true);
    for (const audio of tries) {
      try { stream = await navigator.mediaDevices.getUserMedia({ audio }); break; } catch (e) { err = e; }
    }
    if (stream) {
      sources.push({ id: 'mic', label: 'Microphone', kind: 'mic', stream });
      const t = stream.getAudioTracks()[0]; api.warn('micname', (t && t.label) || name || '');
      watchSilence(stream);
    } else { micMissing = true; api.warn('mic', `${err && err.name || 'Error'}${err && err.message ? ': ' + err.message : ''}`); }   // carry on without it, but say why
  }
  if (sources.length === 1 && !cfg.tracks) out.push(sources[0].stream.getAudioTracks()[0]);
  else if (sources.length) {
    const tap = await tapper(cfg), dest = ctx.createMediaStreamDestination();
    for (const s of sources) {
      const node = ctx.createMediaStreamSource(s.stream); node.connect(dest);
      tap(node, s.id, s.label, s.kind);
    }
    out.push(dest.stream.getAudioTracks()[0]);
  }
  return new MediaStream(out);
}

api.onStart(async cfg => {
  try {
    const stream = cfg.test ? await testStream(cfg) : await realStream(cfg);
    tracks = stream.getTracks();
    const vt = stream.getVideoTracks()[0];
    if (!vt) throw new Error('No video was captured.');
    vt.onended = () => api.error('The captured screen or window was closed.');
    const mime = ['video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm']
      .find(m => MediaRecorder.isTypeSupported(m));
    mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: cfg.mbps * 1e6, audioBitsPerSecond: 128000 });
    mr.ondataavailable = e => {
      if (e.data && e.data.size) queue = queue.then(() => e.data.arrayBuffer()).then(b => api.chunk(b));
    };
    mr.onerror = e => api.error((e.error && e.error.message) || 'The recorder failed.');
    mr.onstop = () => { queue.then(() => api.stopped()); };
    mr.start(500);
    const wall = Date.now(), s = vt.getSettings();
    api.started({ width: s.width || 0, height: s.height || 0, mime, audio: stream.getAudioTracks().length > 0, wall });
  } catch (e) {
    api.error(e && e.name === 'NotAllowedError' ? 'Screen capture was not allowed.' : (e && e.message) || e);
  }
});
api.onStop(() => {
  clearTimeout(raf);
  if (mr && mr.state !== 'inactive') mr.stop(); else api.stopped();
  for (const t of tracks) t.stop();
  if (ctx) ctx.close().catch(() => {});
});
