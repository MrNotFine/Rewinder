// Clip editor: preview with one volume slider per recorded sound, trim, and "save as a new clip".
(() => {
  const $ = i => document.getElementById(i), api = window.rewinder;
  const video = $('edVideo');
  let clip = null, dur = 0, ac = null, tracks = [], nudge = 0, playing = false, raf = 0, token = 0, mediaGain = null, mediaAnalyser = null, mediaSrc = null;
  // One audio engine for the whole session: a <video> can only be wired into WebAudio once.
  const engine = () => { if (!ac) ac = new AudioContext({ sampleRate: 48000 }); return ac; };
  const fmt = s => { s = Math.max(0, s); return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
  const fmtPct = g => Math.round(g * 100) + '%';
  const say = (t, bad) => { $('edStatus').textContent = t; $('edStatus').className = 'note' + (bad ? ' err' : ''); };
  const range = () => ({ start: +$('edS').value, end: +$('edE').value });

  function stopSources() { for (const t of tracks) if (t.src) { try { t.src.stop(); } catch {} try { t.src.disconnect(); } catch {} t.src = null; } }
  function startSources(at) {
    stopSources(); if (!ac) return;
    for (const t of tracks) {
      const src = ac.createBufferSource(); src.buffer = t.buf; src.connect(t.gain); t.src = src;
      const off = at - nudge / 1000;
      if (off >= 0) src.start(0, off); else src.start(ac.currentTime - off, 0);
    }
  }
  function play() {
    const { start, end } = range();
    if (video.currentTime < start || video.currentTime >= end - 0.05) video.currentTime = start;
    if (ac) ac.resume();
    video.play();
  }
  function pause() { video.pause(); }
  video.onplay = () => { playing = true; $('edPlay').textContent = 'Pause'; startSources(video.currentTime); loop(); };
  video.onpause = () => { playing = false; $('edPlay').textContent = 'Play'; stopSources(); cancelAnimationFrame(raf); meters(true); };
  video.onseeked = () => { if (playing) startSources(video.currentTime); drawTime(); };
  $('edPlay').onclick = () => (video.paused ? play() : pause());
  video.onclick = () => (video.paused ? play() : pause());
  // Full screen takes the whole player (video + play button + seek bar + time). The bar floats over the bottom
  // of the picture and fades out after a moment without mouse movement; moving the mouse brings it back.
  const player = video.closest('.edplayer');
  const toggleFull = () => { if (document.fullscreenElement) document.exitFullscreen(); else player.requestFullscreen().catch(() => {}); };
  $('edFull').onclick = toggleFull;
  video.ondblclick = toggleFull;
  let idleT = 0;
  const wake = () => {
    player.classList.remove('idle'); clearTimeout(idleT);
    if (document.fullscreenElement === player) idleT = setTimeout(() => { if (!player.querySelector('.edbar:hover') && !dragging) player.classList.add('idle'); }, 2500);
  };
  player.addEventListener('pointermove', wake); player.addEventListener('pointerdown', wake);
  document.addEventListener('fullscreenchange', () => {
    const on = document.fullscreenElement === player;
    $('edFull').setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen'); $('edFull').dataset.ttl = on ? 'Exit full screen' : 'Full screen';
    if (on) wake(); else { clearTimeout(idleT); player.classList.remove('idle'); }
  });
  // Keys while full screen: Space plays/pauses, arrows skip 5 s, F or Esc leaves full screen.
  document.addEventListener('keydown', e => {
    if (document.fullscreenElement !== player || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); video.paused ? play() : pause(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (e.target === $('edSeek')) return; e.preventDefault(); video.currentTime = Math.max(0, Math.min(dur, video.currentTime + (e.key === 'ArrowLeft' ? -5 : 5))); drawTime(); }
    else if (e.key === 'f' || e.key === 'F' || e.key === 'Escape') { e.preventDefault(); document.exitFullscreen().catch(() => {}); return; }
    else return;
    wake();
  });
  // While the seek bar is being dragged it follows the mouse; afterwards it follows the video again.
  let dragging = false;
  $('edSeek').addEventListener('pointerdown', () => { dragging = true; });
  addEventListener('pointerup', () => { dragging = false; }); addEventListener('pointercancel', () => { dragging = false; });
  $('edSeek').oninput = () => { video.currentTime = +$('edSeek').value / 1000 * dur; drawTime(); };
  $('edSeek').onchange = () => { dragging = false; };
  function drawTime() { $('edTime').textContent = `${fmt(video.currentTime)} / ${fmt(dur)}`; if (!dragging) $('edSeek').value = dur ? video.currentTime / dur * 1000 : 0; }
  function loop() {
    const { start, end } = range();
    if (video.currentTime >= end) { video.pause(); video.currentTime = start; return; }
    drawTime(); meters(); raf = requestAnimationFrame(loop);
  }
  function meters(zero) {
    for (const t of [...tracks, ...(mediaAnalyser ? [{ an: mediaAnalyser, bar: $('edTracks').querySelector('.meter i') }] : [])]) {
      if (!t.an || !t.bar) continue;
      if (zero) { t.bar.style.width = '0'; continue; }
      const d = new Uint8Array(t.an.fftSize); t.an.getByteTimeDomainData(d);
      let p = 0; for (const v of d) p = Math.max(p, Math.abs(v - 128)); t.bar.style.width = Math.min(100, p / 128 * 140) + '%';
    }
  }

  /* ---------- trim ---------- */
  function drawTrim() {
    const { start, end } = range();
    $('edSOut').textContent = fmt(start); $('edEOut').textContent = fmt(end);
    $('edLen').textContent = fmt(end - start);
    // the thumbs are 18 px wide, so the fill runs between their centres
    dualEd.draw();
  }
  const dualEd = window.rewinderDual($('edDual'), $('edS'), $('edE'), $('edFill'));
  $('edS').oninput = () => { if (+$('edS').value > +$('edE').value - 0.5) $('edS').value = Math.max(0, +$('edE').value - 0.5); drawTrim(); video.currentTime = +$('edS').value; };
  $('edE').oninput = () => { if (+$('edE').value < +$('edS').value + 0.5) $('edE').value = Math.min(dur, +$('edS').value + 0.5); drawTrim(); video.currentTime = Math.max(+$('edS').value, +$('edE').value - 1); };
  $('edNudge').oninput = () => { nudge = +$('edNudge').value; $('edNudgeOut').textContent = (nudge > 0 ? '+' : '') + nudge + ' ms'; if (playing) startSources(video.currentTime); };

  /* ---------- sounds ---------- */
  const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor"/>';
  const SPK_ON = SPK + '<path d="M15.5 9a4 4 0 0 1 0 6M18.2 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
  const SPK_OFF = SPK + '<path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
  // Custom icons for each kind of sound
  const SI = p => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const SICON = {
    game: SI('<path d="M7.5 7h9a4.5 4.5 0 0 1 4.4 5.5l-.8 3.6a2.4 2.4 0 0 1-4.1 1.1L14.4 15H9.6L8 17.2a2.4 2.4 0 0 1-4.1-1.1l-.8-3.6A4.5 4.5 0 0 1 7.5 7z"/><path d="M8 10v3M6.5 11.5h3M15.5 11h.01M17.5 12.5h.01"/>'),
    mic: SI('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/>'),
    chat: SI('<path d="M20 12a7.5 7.5 0 0 1-10.9 6.7L4 20l1.3-4.4A7.5 7.5 0 1 1 20 12z"/><path d="M9 11h.01M12 11h.01M15 11h.01"/>'),
    web: SI('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 2.5 14.4 0 17M12 3.5c-2.5 2.6-2.5 14.4 0 17"/>'),
    music: SI('<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
    system: SI('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
    app: SI('<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 9h18M6.5 6.8h.01M9 6.8h.01"/>'),
    mix: SI('<path d="M4 12h2M8 8v8M12 5v14M16 9v6M20 12h0"/>')
  };
  const iconFor = (kind, label) => {
    const l = (label || '').toLowerCase();
    if (kind === 'mic' || /\bmic/.test(l)) return SICON.mic;
    if (kind === 'game') return SICON.game;
    if (/discord|teamspeak|skype|zoom|teams|slack|whatsapp|telegram|mumble/.test(l)) return SICON.chat;
    if (/chrome|firefox|edge|opera|brave|vivaldi|browser/.test(l)) return SICON.web;
    if (/spotify|music|vlc|foobar|winamp|tidal|deezer|itunes/.test(l)) return SICON.music;
    if (kind === 'system' || /system/.test(l)) return SICON.system;
    if (kind === 'mix') return SICON.mix;
    return SICON.app;
  };
  function row(label, sub, onGain, kind) {
    const el = document.createElement('div'); el.className = 'trk';
    el.innerHTML = '<div class="top"><span class="tic"></span><span class="nm"></span><span class="pc">100%</span></div><div class="ctl"><input type="range" min="0" max="200" step="5" value="100"><button class="sm mt" aria-pressed="false"></button></div><div class="meter"><i></i></div>';
    el.querySelector('.nm').textContent = label; el.querySelector('.nm').title = sub || label;
    el.querySelector('.tic').innerHTML = iconFor(kind, label);
    const sl = el.querySelector('input'), pc = el.querySelector('.pc'), mt = el.querySelector('.mt');
    let before = 100;
    mt.innerHTML = SPK_ON; mt.setAttribute('aria-label', 'Mute ' + label); mt.dataset.ttl = 'Mute';
    const set = v => { sl.value = v; pc.textContent = v + '%'; mt.setAttribute('aria-pressed', String(+v === 0)); mt.innerHTML = +v === 0 ? SPK_OFF : SPK_ON; mt.setAttribute('aria-label', (+v === 0 ? 'Unmute ' : 'Mute ') + label); mt.dataset.ttl = +v === 0 ? 'Unmute' : 'Mute'; sl.setAttribute('aria-label', label + ' volume'); onGain(v / 100); };
    sl.oninput = () => { if (+sl.value) before = +sl.value; set(+sl.value); };
    mt.onclick = () => set(+sl.value === 0 ? (before || 100) : 0);
    el.querySelector('input').setAttribute('aria-label', label + ' volume');
    return { el, bar: el.querySelector('.meter i'), get gain() { return +sl.value / 100; } };
  }
  const KIND = { game: 'Game', app: 'App', mic: 'Microphone', system: 'System sound' };

  async function open(c) {
    clip = c; const my = ++token;
    const fromCompress = c.from === 'compress';
    $('edBack').textContent = fromCompress ? '← Compress' : '← Clips';
    $('edTitle').dataset.norename = fromCompress ? '1' : '';
    $('edTitle').classList.toggle('renamable', !fromCompress); $('edTitle').title = fromCompress ? '' : 'Click to rename';
    $('edTitle').textContent = c.name; $('edSub').textContent = 'Loading…'; say('');
    $('edTracks').replaceChildren(); $('edNote').textContent = '';
    stopSources();
    for (const t of tracks) { try { t.gain && t.gain.disconnect(); t.an && t.an.disconnect(); } catch {} }
    tracks = [];
    try { if (mediaSrc) mediaSrc.disconnect(); if (mediaGain) mediaGain.disconnect(); if (mediaAnalyser) mediaAnalyser.disconnect(); } catch {}
    mediaGain = mediaAnalyser = null; video.pause();
    document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: 'edit' }));
    const info = await api.clipTracks(c.path);
    if (my !== token) return;
    if (!info) { say('That clip no longer exists.', true); return; }
    dur = info.dur || 0; nudge = 0; $('edNudge').value = 0; $('edNudgeOut').textContent = '0 ms';
    const m = await api.clipMeta(c.path);
    video.src = info.url;
    video.muted = true; video.currentTime = 0;
    for (const id of ['edS', 'edE']) { $(id).max = dur; }
    $('edS').value = 0; $('edE').value = dur; drawTrim(); drawTime();
    window.rewinderTicks($('edDual').querySelector('.dtrack'), m.marks, dur); window.rewinderTicks($('edSeekMarks'), m.marks, dur);
    drawDetails(c, info, m);
    drawMarks(m.marks || []);
    filmstrip(info.url, my);
    engine();
    if (info.tracks.length) {
      $('edSub').textContent = `${fmt(dur)} · ${info.tracks.length} sound${info.tracks.length > 1 ? 's' : ''} recorded separately. Move a slider to change how loud it is.`;
      $('edTimingCard').hidden = false;
      for (const t of info.tracks) {
        const r = row(t.label, KIND[t.kind] || '', v => { if (t.gain) t.gain.gain.value = v; }, t.kind);
        t.bar = r.bar; Object.defineProperty(t, 'level', { get: () => r.gain });
        $('edTracks').append(r.el); tracks.push(t);
      }
      await Promise.all(tracks.map(async t => {
        const data = await api.clipTrackData(c.path, t.file);
        if (my !== token) return;
        t.gain = ac.createGain(); t.gain.gain.value = t.level; t.an = ac.createAnalyser(); t.an.fftSize = 512; t.gain.connect(t.an); t.an.connect(ac.destination);
        try { t.buf = await ac.decodeAudioData(data.slice(0)); } catch { t.buf = ac.createBuffer(2, 48000, 48000); }
      }));
      $('edNote').textContent = 'Quiet programs are not listed.';
    } else {
      $('edTimingCard').hidden = true;
      $('edSub').textContent = `${fmt(dur)} · This clip has a single mixed sound.`;
      if (!mediaSrc) mediaSrc = ac.createMediaElementSource(video);
      const src = mediaSrc; mediaGain = ac.createGain(); mediaAnalyser = ac.createAnalyser(); mediaAnalyser.fftSize = 512;
      src.connect(mediaGain); mediaGain.connect(mediaAnalyser); mediaAnalyser.connect(ac.destination); video.muted = false;
      const r = row('All sound', 'Everything in the clip', v => { mediaGain.gain.value = v; }, 'mix'); r.gainRef = true;
      mediaAnalyser.bar = r.bar; $('edTracks').append(r.el); tracks.single = r;
      $('edNote').textContent = 'Record with separate sounds to mix them one by one.';
    }
    if (my === token) drawTime();
  }
  /* ---------- side panel: details, marked moments, export ---------- */
  const MB = b => b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : (b / 1e6).toFixed(1) + ' MB';
  function drawDetails(c, info, m) {
    const rows = [];
    if (c.game) rows.push(['Game', c.game]);
    if (info.mtimeMs) rows.push(['Saved', new Date(info.mtimeMs).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })]);
    rows.push(['Length', fmt(info.dur || 0)]);
    if (info.width) rows.push(['Picture', `${info.width} × ${info.height}${info.fps ? ' · ' + Math.round(info.fps) + ' fps' : ''}`]);
    if (info.bytes) rows.push(['Size', MB(info.bytes)]);
    rows.push(['Sound', info.tracks.length ? `${info.tracks.length} separate track${info.tracks.length > 1 ? 's' : ''}` : 'One mixed track']);
    $('edInfo').replaceChildren(...rows.flatMap(([k, v]) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; return [dt, dd]; }));
  }
  function drawMarks(ms) {
    $('edMarksCard').hidden = !ms.length;
    $('edMarks').replaceChildren(...ms.map((s, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'edmark';
      const n = document.createElement('b'); n.textContent = '#' + (i + 1); const t = document.createElement('span'); t.textContent = 'at ' + fmt(s);
      const go = document.createElement('i'); go.textContent = 'Jump';
      b.append(n, t, go); b.setAttribute('aria-label', `Jump to marked moment ${i + 1} at ${fmt(s)}`);
      b.onclick = () => { video.currentTime = Math.max(0, s - 2); drawTime(); };
      return b;
    }));
  }
  // Filmstrip behind the trim bar: a few frames from the clip, drawn once per clip.
  async function filmstrip(url, my) {
    const box = $('edDual').querySelector('.dtrack'); let strip = box.querySelector('.film');
    if (!strip) { strip = document.createElement('canvas'); strip.className = 'film'; box.prepend(strip); }
    const W = 960, H = 54, N = 12; strip.width = W; strip.height = H;
    const g = strip.getContext('2d'); g.clearRect(0, 0, W, H);
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = url;
    try {
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; setTimeout(rej, 8000); });
      const d = v.duration || dur; if (!d) return;
      for (let i = 0; i < N; i++) {
        if (my !== token) break;
        v.currentTime = Math.min(d - 0.05, (i + 0.5) * d / N);
        await new Promise(res => { v.onseeked = res; setTimeout(res, 1500); });
        const fw = W / N, ar = (v.videoWidth / v.videoHeight) || 16 / 9, sw = Math.min(v.videoWidth, v.videoHeight * fw / H), sx = (v.videoWidth - sw) / 2;
        try { g.drawImage(v, sx, 0, sw, v.videoHeight, i * fw, 0, fw + 1, H); } catch {}
        void ar;
      }
    } catch {} finally { v.removeAttribute('src'); v.load(); }
  }
  $('edDiscord').onclick = () => { if (clip) api.clipDiscord(clip.path); };
  $('edCopy').onclick = async () => { if (!clip) return; const ok = await api.clipCopy(clip.path); window.rewinderToast && window.rewinderToast(ok ? 'Clip copied' : 'Could not copy the clip', ok ? { sub: 'Paste it into a chat or folder with Ctrl+V.' } : { bad: true }); };
  $('edCompress').onclick = () => { if (!clip) return; const p = clip.path; document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: 'compress' })); document.dispatchEvent(new CustomEvent('rewinder-add', { detail: [p] })); };
  $('edGif').onclick = () => { if (!clip) return; const p = clip.path; document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: 'compress' })); document.dispatchEvent(new CustomEvent('rewinder-add', { detail: [p] })); setTimeout(() => document.dispatchEvent(new CustomEvent('rewinder-compress-fmt', { detail: 'gif' })), 600); };

  // Click the title to rename the clip. The preview lets go of the file first so Windows allows the rename.
  inlineRename($('edTitle'), {
    get: () => (clip ? clip.name : ''),
    save: async v => {
      if (!clip) return { error: 'No clip is open.' };
      const t = video.currentTime, was = video.src; video.pause(); video.removeAttribute('src'); video.load();
      const r = await api.clipRename(clip.path, v);
      if (r && !r.error) { clip.path = r.path; clip.name = r.name; clip.url = r.url; video.src = r.url; }
      else video.src = was;
      video.addEventListener('loadedmetadata', () => { video.currentTime = t; }, { once: true });
      return r;
    }
  });
  document.addEventListener('rewinder-edit', e => open(e.detail));
  document.addEventListener('rewinder-left-editor', () => { if (!video.paused) video.pause(); });
  $('edBack').onclick = () => document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: clip && clip.from === 'compress' ? 'compress' : 'gallery' }));
  $('edOpen').onclick = async () => { if (clip) { const err = await api.clipOpen(clip.path); if (err) say(err, true); } };

  $('edSave').onclick = async () => {
    if (!clip) return;
    const gains = {};
    if (tracks.length) for (const t of tracks) gains[t.file] = t.level;
    else if (tracks.single) gains[''] = tracks.single.gain;
    const { start, end } = range();
    $('edSave').disabled = true; say('Saving… this takes a few seconds.');
    const r = await api.clipEdit({ path: clip.path, start, end, gains, nudge });
    $('edSave').disabled = false;
    if (r.error) say('Could not save: ' + r.error, true);
    else {
      say('Saved as ' + r.path.split(/[\\/]/).pop());
      if (clip.from === 'compress') {
        document.dispatchEvent(new CustomEvent('rewinder-swap', { detail: { from: clip.path, to: r.path } }));
        document.dispatchEvent(new CustomEvent('rewinder-toast', { detail: { text: 'Edited copy saved and put in Compress instead of the original', opts: { action: 'Compress', run: () => document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: 'compress' })) } } }));
      } else document.dispatchEvent(new CustomEvent('rewinder-toast', { detail: { text: 'Edited clip saved', opts: { action: 'Gallery', run: () => document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: 'gallery' })) } } }));
    }
  };
})();
