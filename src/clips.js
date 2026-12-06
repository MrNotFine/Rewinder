// Sidebar navigation, the Clipping page and the Clip gallery.
(() => {
  const $ = i => document.getElementById(i), api = window.rewinder;
  let cfg = null, st = { running: false, starting: false, saving: false, error: '', buffered: 0, seconds: 30 }, capturing = false, toastTimer = 0, page = 'home';

  /* ---------- navigation ---------- */
  function show(p) {
    if (page !== p && window.rewinderKeys) window.rewinderKeys.cancel();   // leaving a screen stops waiting for a new keybind
    page = p;
    const navFor = p === 'edit' ? 'gallery' : p;
    for (const n of document.querySelectorAll('.nav[data-page]')) { if (n.dataset.page === navFor) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current'); }
    for (const id of ['home', 'games', 'compress', 'clip', 'gallery', 'edit']) $('page-' + id).hidden = id !== p;
    if (p !== 'edit') document.dispatchEvent(new CustomEvent('rewinder-left-editor'));
    document.dispatchEvent(new CustomEvent('rewinder-page', { detail: p }));
    scrollTo(0, 0);
    if (p === 'gallery') loadGallery();
    if (p === 'clip') { loadSources(); }
  }
  for (const n of document.querySelectorAll('.nav[data-page]')) n.onclick = () => show(n.dataset.page);
  api.onNavigate(p => show(p));
  document.addEventListener('rewinder-nav', e => show(e.detail));
  document.addEventListener('rewinder-toast', e => toast(e.detail.text, e.detail.opts));

  /* ---------- toast ---------- */
  // opts: sub (second line), busy (spinner), bad (problem), action + run (button), ms (how long it stays)
  function toast(text, opts = {}) {
    clearTimeout(toastTimer);
    const same = !$('toast').hidden && opts.keep;
    $('toastText').textContent = text; $('toast').className = opts.bad ? 'bad' : ''; $('toast').hidden = false;
    $('toastSub').textContent = opts.sub || ''; $('toastSub').hidden = !opts.sub; $('toastSpin').hidden = !opts.busy;
    if (!same) { $('toast').style.animation = 'none'; void $('toast').offsetWidth; $('toast').style.animation = ''; }
    const b = $('toastBtn'); b.hidden = !opts.action;
    if (opts.action) { b.textContent = opts.action; b.onclick = () => { $('toast').hidden = true; opts.run(); }; }
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, opts.ms || 6000);
  }
  $('toastX').onclick = () => { clearTimeout(toastTimer); $('toast').hidden = true; };
  const clipSnd = new Audio('assets/clip-sound.mp3'); clipSnd.preload = 'auto'; clipSnd.volume = 0.8;
  api.onClipSound(() => { try { clipSnd.currentTime = 0; clipSnd.play().catch(() => {}); } catch {} });
  api.onReplayEvent(ev => {
    const gname = st.game && (st.game.label || st.game.title || st.game.name);
    if (ev.type === 'saving') toast('Saving clip…', { busy: true, sub: gname ? 'From ' + gname : `Last ${cfg ? cfg.replay.seconds : 30} s`, ms: 20000 });
    else if (ev.type === 'info') toast(ev.title, { sub: ev.message, ms: 7000 });
    else if (ev.type === 'warn') toast('Heads up', { sub: ev.message, bad: true, ms: 9000 });
    else if (ev.type === 'open-clip') document.dispatchEvent(new CustomEvent('rewinder-edit', { detail: { path: ev.path, name: ev.name } }));
    else if (ev.type === 'settings') document.dispatchEvent(new CustomEvent('rewinder-cfg-changed'));
    else if (ev.type === 'clips-changed') { if (page === 'gallery') loadGallery(); }
    else if (ev.type === 'saved') {
      const name = ev.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
      const sub = `Last ${Math.round(ev.seconds)} s${ev.game ? ' of ' + ev.game : ''}${ev.sounds ? ` · ${ev.sounds} sound${ev.sounds > 1 ? 's' : ''}` : ''}` + (!ev.sounds && cfg && cfg.replay.tracks ? '. No separate sounds were heard.' : '');
      if (ev.notify !== undefined ? ev.notify : (!cfg || cfg.replay.notify)) toast('Clip saved', { keep: true, sub, action: 'Open clip', run: () => document.dispatchEvent(new CustomEvent('rewinder-edit', { detail: { path: ev.path, name } })) });
      else $('toast').hidden = true;
      if (page === 'gallery') loadGallery();
    } else if (ev.type === 'error') toast('Could not save the clip', { sub: ev.message, bad: true, ms: 9000 });
  });

  /* ---------- keybind ---------- */
  const KEYS = { Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Backquote: '`', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']' };
  function accel(e) {
    const k = e.code; let key = null;
    if (/^Key[A-Z]$/.test(k)) key = k.slice(3);
    else if (/^Digit\d$/.test(k)) key = k.slice(5);
    else if (/^F\d{1,2}$/.test(k)) key = k;
    else if (/^Numpad\d$/.test(k)) key = 'num' + k.slice(6);
    else if (KEYS[k]) key = KEYS[k];
    if (!key) return null;
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
    return { key, mods, text: [...mods, key].join('+') };
  }
  function drawKey(text) {
    $('keyShow').replaceChildren(...(text || 'Not set').split('+').flatMap((p, i) => { const k = document.createElement('kbd'); k.textContent = p; return i ? [document.createTextNode(' + '), k] : [k]; }));
  }
  $('keyChange').onclick = () => { if (capturing) { endCapture(); tell({ state: 'cancel' }); keyCb = null; } else beginCapture(); };
  function beginCapture() {
    const b = $('keyChange'); if (b.offsetWidth) b.style.minWidth = b.offsetWidth + 'px';   // grows sideways, never shrinks
    capturing = true; b.classList.add('listening'); const l = document.createElement('span'); l.className = 'kc-listen'; l.textContent = 'Press the keys…'; $('keyShow').replaceChildren(l); $('keyNote').textContent = 'Press the combination you want. Escape cancels.'; $('keyNote').className = 'note';
  };
  // Other screens (Home) can use the same recorder: start(cb) reports 'hint', 'cancel' or 'done'.
  let keyCb = null;
  const tell = d => { if (keyCb) try { keyCb(d); } catch {} };
  window.rewinderKeys = { start(cb) { keyCb = cb; beginCapture(); }, cancel() { if (capturing) { endCapture(); tell({ state: 'cancel' }); keyCb = null; } } };
  addEventListener('keydown', async e => {
    if (!capturing) return;
    e.preventDefault();
    if (e.key === 'Escape') { endCapture(); tell({ state: 'cancel' }); keyCb = null; return; }
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
    const a = accel(e);
    if (!a) { $('keyNote').textContent = 'That key cannot be used. Try a letter, number or F key.'; tell({ state: 'hint', msg: $('keyNote').textContent }); return; }
    if (!a.mods.length && !/^F\d+$/.test(a.key)) { $('keyNote').textContent = 'Add Ctrl, Alt or Shift so it does not interfere with typing.'; tell({ state: 'hint', msg: $('keyNote').textContent }); return; }
    endCapture();
    const r = await api.settingsSet({ replay: { hotkey: a.text } });
    cfg = r; drawKey(cfg.replay.hotkey); hotkeyNote(r.status);
    tell({ state: 'done', text: cfg.replay.hotkey, error: r.status && r.status.hotkeyOk === false ? r.status.hotkeyError : '' }); keyCb = null;
    document.dispatchEvent(new CustomEvent('rewinder-cfg-changed', { detail: 'self' }));
  }, true);
  function endCapture() { capturing = false; $('keyChange').classList.remove('listening'); $('keyChange').style.minWidth = ''; drawKey(cfg && cfg.replay.hotkey); $('keyNote').textContent = ''; }
  function hotkeyNote(s) {
    if (s && s.hotkeyOk === false) { $('keyNote').textContent = s.hotkeyError; $('keyNote').className = 'note err'; }
    else { $('keyNote').className = 'note'; $('keyNote').textContent = ''; }
  }
  $('keyReset').onclick = async () => { const r = await api.settingsSet({ replay: { hotkey: 'Ctrl+Alt+C' } }); cfg = r; drawKey(cfg.replay.hotkey); hotkeyNote(r.status); };

  /* ---------- buffer controls and status ---------- */
  $('bufToggle').onclick = async () => { $('bufToggle').disabled = true; await (st.running ? api.replayStop() : api.replayStart()); };
  $('saveNow').onclick = () => api.replaySave();
  function draw() {
    const on = st.running, wait = st.starting;
    $('dot').className = 'dot' + (on ? ' on' : wait ? ' wait' : ''); $('navDot').className = 'dot' + (on ? ' on' : wait ? ' wait' : '');
    $('bufState').textContent = wait ? 'Starting…' : on ? 'Recording' : 'Off';
    const key = cfg ? cfg.replay.hotkey : '';
    $('bufNote').textContent = on
      ? `Keeping the last ${st.seconds} s · ${st.buffered} s ready`
      : `Not recording. Start the buffer, then press ${key || 'your keybind'} to save a clip.`;
    $('bufBar').style.width = on ? Math.min(100, st.buffered / st.seconds * 100) + '%' : '0';
    $('bufToggle').textContent = on ? 'Stop replay buffer' : 'Start replay buffer'; $('bufToggle').disabled = wait;
    $('saveNow').disabled = !on || st.saving; $('saveNow').textContent = st.saving ? 'Saving…' : 'Save clip now';
    $('bufErr').hidden = !st.error; $('bufErr').textContent = st.error || '';
    if (cfg && !capturing) hotkeyNote(st);
    drawGame(); drawSounds();
  }
  function drawSounds() {
    const el = $('soundDiag'), si = st.soundInfo; let t = '';
    if (cfg && cfg.replay.tracks && cfg.caps && cfg.caps.perApp && st.running && si) {
      if (!si.helper) t = 'The sound helper file is missing (src\\vendor\\ApplicationLoopback.exe).';
      else {
        const heard = si.active.filter(a => a.heard).map(a => a.label);
        t = heard.length ? 'Hearing: ' + heard.join(', ') + '.' : si.active.length ? 'Watching ' + si.active.length + ' app' + (si.active.length > 1 ? 's' : '') + ' for sound. None has played anything yet.' : 'Looking for apps to listen to…';
        const f = si.failed[0];
        if (f) t += f.code === 3221225781 ? ' Windows reports a missing runtime file: install the "Microsoft Visual C++ Redistributable (x64)".' : ` The helper for ${f.label} stopped (code ${f.code}).`;
      }
    }
    if (cfg && cfg.replay.mic && st.running && st.micError) t += (t ? ' ' : '') + (/^The microphone is open/.test(st.micError) ? st.micError + '. Use "Test microphone" below to check it.' : micHelp(st.micError));
    el.textContent = t; el.hidden = !t;
  }
  function drawGame() {
    if (!cfg) return;
    const auto = cfg.replay.mode === 'auto', g = st.game;
    $('autoBox').hidden = !auto;
    $('modeNote').textContent = auto
      ? 'Rewinder detects your game and starts the replay buffer automatically.'
      : 'You start and stop the replay buffer yourself.';
    $('gameDot').className = 'dot' + (g ? ' game' : '');
    $('gameName').textContent = st.scanError ? 'Cannot look for games' : g ? (g.title || g.name) : 'Looking for a game…';
    $('gameNote').textContent = st.scanError ? st.scanError : g ? `${g.name}.exe · detected: ${g.reason}${st.running ? ` · recording “${st.sourceName}”` : ''}` : 'Open a game and it will be found within a few seconds.';
    $('notGame').hidden = !g;
    const dl = $('runList'); const names = (st.running_apps || []).join('|');
    if (dl.dataset.k !== names) { dl.dataset.k = names; dl.replaceChildren(...(st.running_apps || []).map(n => { const o = document.createElement('option'); o.value = n + '.exe'; return o; })); }
  }
  api.onReplayState(s => { st = s; draw(); });

  /* ---------- settings ---------- */
  const save = async patch => { cfg = await api.settingsSet({ replay: patch }); fill(); document.dispatchEvent(new CustomEvent('rewinder-cfg-changed', { detail: 'self' })); };
  document.addEventListener('rewinder-cfg-changed', async e => { if (e.detail === 'self') return; cfg = await api.settingsGet(); fill(); });
  function fill() {
    const r = cfg.replay;
    drawKey(r.hotkey);
    document.querySelectorAll('#lenChips button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.n === r.seconds && !$('lenCustom').value));
    if (![15, 30, 60, 120].includes(r.seconds)) $('lenCustom').value = r.seconds;
    $('qRes').value = String(r.maxHeight); $('qFps').value = String(r.fps); $('qMbps').value = String(r.mbps);
    document.querySelectorAll('#modeChips button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === r.mode));
    $('gameCap').value = r.gameCapture; $('aTracks').checked = r.tracks; $('aEmbed').checked = r.embed; $('rowEmbed').hidden = !r.tracks;
    $('uLaunch').checked = !!(cfg.ui && cfg.ui.launch);
    $('aTracksNote').textContent = !r.tracks ? 'Everything is mixed into one sound.'
      : cfg.caps && cfg.caps.perApp ? 'Records the game, Spotify, Discord, your browser and every other app with a window as separate sounds, plus your microphone. Adjust them in the clip editor.'
      : 'Records system sound and your microphone separately. Sound from single apps needs 64-bit Windows 10 or 11.';
    tags('alwaysTags', r.games, 'games'); tags('neverTags', r.notGames, 'notGames');
    $('aSys').checked = r.system; loadMics(); $('bAuto').checked = r.autostart; $('bSound').checked = r.sound; $('bNote').checked = r.notify; $('bTray').checked = r.tray; $('bOverlay').checked = r.overlay; $('bRecBadge').checked = r.recBadge;
    $('clipDir').textContent = cfg.dirResolved; $('dirDefault').hidden = !r.dir;
    document.querySelectorAll('.src').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === r.source));
    draw();
  }
  [15, 30, 60, 120].forEach(n => {
    const b = document.createElement('button'); b.textContent = n < 60 ? n + ' s' : n / 60 + ' min'; b.dataset.n = n;
    b.onclick = () => { $('lenCustom').value = ''; save({ seconds: n }); }; $('lenChips').append(b);
  });
  $('lenCustom').onchange = () => { const v = +$('lenCustom').value; if (v >= 5 && v <= 600) save({ seconds: v }); else { $('lenCustom').value = ''; fill(); } };
  $('qRes').onchange = () => save({ maxHeight: +$('qRes').value });
  $('qFps').onchange = () => save({ fps: +$('qFps').value });
  $('qMbps').onchange = () => save({ mbps: +$('qMbps').value });
  $('aSys').onchange = () => save({ system: $('aSys').checked });
  /* ---------- microphone picker and test ---------- */
  function micHelp(err) {
    const n = (String(err).match(/^(\w+)/) || [])[1] || '';
    if (n === 'NotFoundError') return 'No microphone was found. Plug one in or choose another device.';
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'Windows is blocking the microphone. Open Settings > Privacy & security > Microphone and switch on "Let desktop apps access your microphone".';
    if (n === 'NotReadableError' || n === 'AbortError') return 'The microphone is in use by another program or could not be opened. Close programs that lock it, or pick another device.';
    return `The microphone could not be opened (${err}).`;
  }
  let mic = null, labelsAsked = false;
  async function loadMics(ask) {
    try {
      let devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
      // Device names are hidden until the microphone has been opened once. Open it for an instant, then ask again.
      if (devs.length && devs.every(d => !d.label) && !labelsAsked && ask !== false) {
        labelsAsked = true;
        try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch {}
        devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
      }
      const sel = $('micDev'), r = cfg.replay, key = devs.map(d => d.deviceId + d.label).join('|');
      if (sel.dataset.k !== key) {
        sel.dataset.k = key; sel.replaceChildren(new Option("Off (don't record a microphone)", 'off'), new Option('Windows default', ''));
        devs.forEach((d, i) => sel.append(new Option(d.label || 'Microphone ' + (i + 1), d.deviceId)));
        sel.dataset.labels = JSON.stringify(Object.fromEntries(devs.map(d => [d.deviceId, d.label])));
      }
      const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
      const hit = window.rewinderMic.find(devs, r.micDevice, r.micLabel), def = window.rewinderMic.defaultName(all);
      if (sel.options[1]) sel.options[1].textContent = def ? `Windows default (${def})` : 'Windows default';
      sel.value = !r.mic ? 'off' : hit ? hit.deviceId : '';
      if (r.mic && !hit && r.micLabel) $('micNote').textContent = `“${r.micLabel}” is not connected. Using the Windows default.`;
      else if (!devs.length) $('micNote').textContent = 'No microphone found. Plug one in and Rewinder picks it up by itself.';
      else if ($('micNote').textContent.startsWith('No microphone') || / is not connected\./.test($('micNote').textContent)) $('micNote').textContent = '';
    } catch {}
  }
  $('micDev').onchange = () => {
    const v = $('micDev').value;
    if (v === 'off') return save({ mic: false });
    const labels = JSON.parse($('micDev').dataset.labels || '{}');
    save({ mic: true, micDevice: v, micLabel: v ? labels[v] || '' : '' });
  };
  $('micRefresh').onclick = () => { labelsAsked = false; $('micDev').dataset.k = ''; loadMics(); };
  navigator.mediaDevices && navigator.mediaDevices.addEventListener && navigator.mediaDevices.addEventListener('devicechange', () => loadMics(false));
  function stopMicTest() { if (mic) { cancelAnimationFrame(mic.raf); mic.stream.getTracks().forEach(t => t.stop()); mic.ctx.close().catch(() => {}); mic = null; } $('micMeter').style.width = '0'; $('micTest').textContent = 'Test microphone'; }
  $('micTest').onclick = async () => {
    if (mic) { stopMicTest(); $('micNote').textContent = ''; return; }
    $('micNote').className = 'note'; $('micNote').textContent = 'Opening…';
    try {
      const pick = cfg.replay.mic ? window.rewinderMic.find((await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'), cfg.replay.micDevice, cfg.replay.micLabel) : null;
      const id = pick ? pick.deviceId : '', stream = await navigator.mediaDevices.getUserMedia({ audio: id ? { deviceId: { exact: id } } : true });
      const ctx2 = new AudioContext(), an = ctx2.createAnalyser(); an.fftSize = 512; ctx2.createMediaStreamSource(stream).connect(an);
      const d = new Uint8Array(an.fftSize); mic = { stream, ctx: ctx2, raf: 0 }; let heard = false; const t0 = performance.now();
      const tick = () => {
        an.getByteTimeDomainData(d); let p = 0; for (const v of d) p = Math.max(p, Math.abs(v - 128));
        if (p > 0) heard = true; $('micMeter').style.width = Math.min(100, p / 128 * 220) + '%';
        $('micNote').textContent = heard || performance.now() - t0 < 2500 ? 'Say something. The bar should move.' : 'Complete silence. The microphone is muted, the wrong device is chosen, or Windows blocks it.';
        $('micNote').className = 'note' + (!heard && performance.now() - t0 >= 2500 ? ' err' : '');
        mic.raf = requestAnimationFrame(tick);
      };
      $('micTest').textContent = 'Stop test'; tick(); loadMics();
    } catch (e) {
      $('micNote').className = 'note err';
      $('micNote').textContent = micHelp(e.name + ': ' + e.message);
    }
  };
  addEventListener('beforeunload', stopMicTest);
  document.addEventListener('rewinder-page', e => { if (e.detail !== 'clip' && mic) { stopMicTest(); $('micNote').textContent = ''; } });   // never leave the microphone open
  $('bSound').onchange = () => save({ sound: $('bSound').checked });
  $('bSound').closest('label').querySelector('.sm').onclick = e => { e.preventDefault(); clipSnd.currentTime = 0; clipSnd.play().catch(() => {}); };
  $('aTracks').onchange = () => save({ tracks: $('aTracks').checked });
  $('aEmbed').onchange = () => save({ embed: $('aEmbed').checked });
  document.querySelectorAll('#modeChips button').forEach(b => { b.onclick = () => save({ mode: b.dataset.mode }); });
  $('gameCap').onchange = () => save({ gameCapture: $('gameCap').value });
  const nm = v => String(v).toLowerCase().trim();
  function tags(id, list, key) {
    $(id).replaceChildren(...(list.length ? list : []).map(v => {
      const t = document.createElement('span'); t.textContent = v;
      const x = document.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', 'Remove ' + v); x.onclick = () => save({ [key]: list.filter(i => i !== v) });
      t.append(x); return t;
    }));
    if (!list.length) { const e = document.createElement('span'); e.className = 'note'; e.textContent = 'None'; e.style.background = 'none'; $(id).append(e); }
  }
  $('alwaysAdd').onclick = () => { const v = nm($('alwaysIn').value); if (!v) return; $('alwaysIn').value = ''; save({ games: [...cfg.replay.games, v], notGames: cfg.replay.notGames.filter(i => i !== v) }); };
  $('alwaysIn').onkeydown = e => { if (e.key === 'Enter') $('alwaysAdd').click(); };
  $('notGame').onclick = () => { if (st.game) save({ notGames: [...cfg.replay.notGames, st.game.name], games: cfg.replay.games.filter(i => i !== st.game.name) }); };
  $('uLaunch').onchange = async () => { cfg = await api.settingsSet({ ui: { launch: $('uLaunch').checked } }); fill(); };

  /* interface size */
  const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.35, 1.5, 1.75, 2, 2.5, 3];
  function drawZoom(u) {
    const sel = $('uiZoom'); if (!sel.options.length) {
      sel.append(new Option('Automatic', 'auto')); for (const z of ZOOMS) sel.append(new Option(Math.round(z * 100) + '%', String(z)));
      sel.onchange = async () => { cfg = await api.settingsSet({ ui: { zoom: sel.value === 'auto' ? 'auto' : +sel.value } }); };
    }
    sel.options[0].textContent = u.auto ? `Automatic (${Math.round(u.zoom * 100)}%)` : 'Automatic';
    sel.value = u.auto ? 'auto' : String(ZOOMS.reduce((a, z) => Math.abs(z - u.zoom) < Math.abs(a - u.zoom) ? z : a));
    $('uLaunch').checked = !!u.launch;
  }
  api.onUi(drawZoom);
  $('bAuto').onchange = () => save({ autostart: $('bAuto').checked });
  $('bOverlay').onchange = () => save({ overlay: $('bOverlay').checked });
  $('bRecBadge').onchange = () => save({ recBadge: $('bRecBadge').checked });
  $('bNote').onchange = () => save({ notify: $('bNote').checked });
  $('bTray').onchange = () => save({ tray: $('bTray').checked });
  $('dirChange').onclick = async () => { const d = await api.pickClipsDir(); if (d) save({ dir: d }); };
  $('dirDefault').onclick = () => save({ dir: '' });
  $('dirOpen').onclick = () => api.clipsFolder();

  async function loadSources() {
    const list = await api.sources(), box = $('sources'); box.replaceChildren();
    for (const s of list) {
      const b = document.createElement('button'); b.className = 'src'; b.dataset.id = s.id;
      if (s.thumb) { const i = document.createElement('img'); i.src = s.thumb; i.alt = ''; b.append(i); }
      const n = document.createElement('span'); n.textContent = s.name; n.title = s.name; b.append(n);
      b.onclick = () => save({ source: s.id }); box.append(b);
    }
    if (cfg && !list.some(s => s.id === cfg.replay.source)) {
      const first = box.querySelector('.src'); if (first && !cfg.replay.source) first.setAttribute('aria-pressed', 'true');
    }
    fill();
  }
  $('srcRefresh').onclick = loadSources;

  /* ---------- settings tabs: click to scroll, highlight the section in view ---------- */
  const panel = $('cpanel'), tabBtns = [...document.querySelectorAll('.ctabs button')];
  let tabLock = 0;
  const markTab = id => tabBtns.forEach(b => b.setAttribute('aria-current', String(b.dataset.sec === id)));
  tabBtns.forEach(b => { b.onclick = () => { markTab(b.dataset.sec); tabLock = Date.now() + 900; const el = $(b.dataset.sec); el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    clearTimeout(el._fl); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); el._fl = setTimeout(() => el.classList.remove('flash'), 3100); }; });
  function onPanelScroll() {
    if (Date.now() < tabLock) return;
    const secs = tabBtns.map(b => $(b.dataset.sec)), top = panel.getBoundingClientRect().top + 60;
    let cur = secs[0].id; for (const el of secs) if (el.getBoundingClientRect().top <= top) cur = el.id;
    if (panel.scrollTop > 0 && panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 4) cur = secs[secs.length - 1].id;
    markTab(cur);
  }
  panel.addEventListener('scroll', onPanelScroll, { passive: true }); addEventListener('scroll', onPanelScroll, { passive: true });
  markTab('secLayout');

  /* ---------- compress: "Your files" grows smoothly when a file is added, shrinks when cleared ---------- */
  (() => {
    const card = $('inputCard'), loaded = $('loaded'); if (!card || !loaded) return;
    let lastH = card.getBoundingClientRect().height, anim = null;
    new ResizeObserver(() => { if (!anim) lastH = card.getBoundingClientRect().height; }).observe(card);
    new MutationObserver(() => {
      const from = lastH, to = card.getBoundingClientRect().height;
      if (anim) anim.cancel();
      if (!loaded.hidden) { loaded.classList.remove('enter'); void loaded.offsetWidth; loaded.classList.add('enter'); }
      if (Math.abs(to - from) < 4 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      anim = card.animate([{ height: from + 'px', flexGrow: 0, overflow: 'hidden' }, { height: to + 'px', flexGrow: 0, overflow: 'hidden' }], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' });
      anim.onfinish = anim.oncancel = () => { anim = null; lastH = card.getBoundingClientRect().height; };
    }).observe(loaded, { attributes: true, attributeFilter: ['hidden'] });
  })();

  /* ---------- in-app confirmation dialog ---------- */
  document.addEventListener('rewinder-settings', e => {
    show('clip');
    const b = tabBtns.find(x => x.dataset.sec === e.detail); if (b) setTimeout(() => b.click(), 60);
  });
  window.rewinderConfirm = (...a) => confirmBox(...a);
  function confirmBox({ title, name, text, ok }) {
    return new Promise(resolve => {
      const box = $('confirm'), back = document.activeElement;
      $('cfTitle').textContent = title; $('cfName').textContent = name || ''; $('cfText').textContent = text || ''; $('cfOk').textContent = ok || 'OK';
      box.hidden = false; box.classList.remove('closing'); requestAnimationFrame(() => $('cfCancel').focus());
      const done = v => { box.classList.add('closing'); document.removeEventListener('keydown', key, true); setTimeout(() => { box.hidden = true; box.classList.remove('closing'); if (back && back.focus) back.focus(); }, 160); resolve(v); };
      const key = e => { if (e.key === 'Escape') { e.preventDefault(); done(false); } else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === $('cfOk') ? $('cfCancel') : $('cfOk')).focus(); } };
      document.addEventListener('keydown', key, true);
      $('cfOk').onclick = () => done(true); $('cfCancel').onclick = () => done(false);
      box.onclick = e => { if (e.target === box) done(false); };
    });
  }

  /* ---------- gallery ---------- */
  const fmtDur = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const fmtSize = b => b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : (b / 1e6).toFixed(b < 1e7 ? 1 : 0) + ' MB';
  let galCards = [], galSort = 'new', galFavOnly = false;
  try { galSort = localStorage.getItem('rewinder-gal-sort') || 'new'; galFavOnly = localStorage.getItem('rewinder-gal-fav') === '1'; } catch {}
  const SORTS = { new: (a, b) => b.mtimeMs - a.mtimeMs, old: (a, b) => a.mtimeMs - b.mtimeMs, az: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }), za: (a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }),
    big: (a, b) => b.bytes - a.bytes, small: (a, b) => a.bytes - b.bytes };
  const STAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>';
  function applyGallery() {
    const q = $('galSearch').value.trim().toLowerCase(), grid = $('galGrid');
    const game = $('galGame').value;
    const shown = galCards.filter(({ c }) => (!galFavOnly || c.fav) && (!game || (game === '__none__' ? !c.game : c.game === game)) && (!q || c.name.toLowerCase().includes(q) || (c.game || '').toLowerCase().includes(q)))
      .sort((a, b) => SORTS[galSort](a.c, b.c));
    const set = new Set(shown);
    for (const x of galCards) if (!set.has(x)) x.card.hidden = true;
    for (const x of shown) { x.card.hidden = false; grid.append(x.card); }
    $('galFavOnly').setAttribute('aria-pressed', String(galFavOnly));
    $('galSort').value = galSort;
    const empty = $('galEmpty');
    empty.hidden = shown.length > 0;
    empty.textContent = !galCards.length ? 'No clips yet. Start the replay buffer and press your keybind.' : q ? `No clips match “${$('galSearch').value.trim()}”.` : galFavOnly ? 'No favourite clips here yet. Click the star on a clip to add it.' : 'No clips from this game.';
  }
  $('galSearch').addEventListener('input', applyGallery);
  // Back-to-top button: shows once the gallery has been scrolled down a bit.
  const galTop = $('galTop'); galTop.hidden = false; galTop.classList.add('out');
  const drawTop = () => galTop.classList.toggle('out', page !== 'gallery' || scrollY < 400);
  addEventListener('scroll', drawTop, { passive: true }); document.addEventListener('rewinder-page', drawTop);
  galTop.onclick = () => scrollTo({ top: 0, behavior: 'smooth' });
  $('galSearch').addEventListener('keydown', e => { if (e.key === 'Escape' && $('galSearch').value) { e.stopPropagation(); $('galSearch').value = ''; applyGallery(); } });
  $('galFavOnly').onclick = () => { galFavOnly = !galFavOnly; try { localStorage.setItem('rewinder-gal-fav', galFavOnly ? '1' : '0'); } catch {} applyGallery(); };
  $('galGame').onchange = applyGallery;
  function fillGames(list) {   // the game filter lists the games that have clips
    const sel = $('galGame'), keep = sel.value, names = [...new Set(list.map(c => c.game).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    sel.replaceChildren(new Option('All games', ''), ...names.map(n => new Option(n, n)));
    if (list.some(c => !c.game)) sel.append(new Option('Desktop & other', '__none__'));
    sel.value = [...sel.options].some(o => o.value === keep) ? keep : '';
    sel.closest('.galgame').hidden = sel.options.length < 3;
  }
  $('galSort').onchange = () => { galSort = SORTS[$('galSort').value] ? $('galSort').value : 'new'; try { localStorage.setItem('rewinder-gal-sort', galSort); } catch {} applyGallery(); };
  async function loadGallery() {
    const list = await api.clips(), grid = $('galGrid'); grid.replaceChildren(); galCards = []; fillGames(list);
    $('galSub').textContent = list.length ? `${list.length} clip${list.length > 1 ? 's' : ''} in ${cfg ? cfg.dirResolved : 'your clips folder'}` : '';
    const queue = [];
    for (const c of list) {
      const card = document.createElement('article'); card.className = 'clip' + (c.fav ? ' fav' : '');
      const star = document.createElement('button'); star.className = 'favbtn'; star.innerHTML = STAR;
      const drawStar = () => { star.setAttribute('aria-pressed', String(!!c.fav)); star.dataset.tip = c.fav ? 'Remove from favourites' : 'Add to favourites'; star.setAttribute('aria-label', star.dataset.tip + ' – ' + c.name); card.classList.toggle('fav', !!c.fav); };
      drawStar();
      star.onclick = async e => { e.stopPropagation(); star.blur(); c.fav = await api.clipFav(c.path, !c.fav); drawStar(); if (galFavOnly) applyGallery(); };
      const th = document.createElement('button'); th.className = 'th'; th.setAttribute('aria-label', 'Edit ' + c.name);
      const ph = document.createElement('div'); ph.className = 'ph'; ph.textContent = 'Loading preview…'; th.append(ph);
      th.onclick = () => document.dispatchEvent(new CustomEvent('rewinder-edit', { detail: c }));
      const body = document.createElement('div'); body.className = 'body';
      const nm = document.createElement('b'); nm.textContent = c.name;
      inlineRename(nm, { get: () => c.name, save: async v => { stopScrub(); const r = await api.clipRename(c.path, v); if (r && !r.error) { c.path = r.path; c.url = r.url; c.name = r.name; th.setAttribute('aria-label', 'Edit ' + r.name); } return r; } });
      const meta = document.createElement('span'); meta.className = 'note';
      meta.textContent = `${new Date(c.mtimeMs).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · ${fmtSize(c.bytes)}`;
      if (c.game) { const g = document.createElement('span'); g.className = 'cgame'; g.textContent = c.game; body.append(nm, g, meta); } else body.append(nm, meta);
      if (c.sounds) { const b = document.createElement('span'); b.className = 'snd'; b.textContent = `${c.sounds} sound${c.sounds > 1 ? 's' : ''}`; b.title = 'Separate sounds you can adjust in the editor'; meta.append(b); }
      const acts = document.createElement('div'); acts.className = 'acts';
      const ico = (label, svg, fn, cls) => { const b = document.createElement('button'); b.className = 'sm ico ' + (cls || ''); b.dataset.tip = label; b.setAttribute('aria-label', label + ' – ' + c.name); b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + svg + '</svg>'; b.onclick = fn; acts.append(b); return b; };
      // ⋯ holds everything except delete
      acts.append(window.rewinderMore(c.name, () => [
        { label: 'Edit clip', icon: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', run: () => document.dispatchEvent(new CustomEvent('rewinder-edit', { detail: c })) },
        { label: 'Trim / compress', icon: '<path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/>', run: () => { show('compress'); document.dispatchEvent(new CustomEvent('rewinder-add', { detail: [c.path] })); } },
        { label: 'Copy to clipboard', icon: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', run: async () => { const ok = await api.clipCopy(c.path); toast(ok ? 'Clip copied' : 'Could not copy the clip', ok ? { sub: 'Paste it into a chat or a folder.' } : { bad: true }); } },
        { label: 'Show in folder', icon: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5 12 16l2.5-2.5"/>', run: () => api.reveal(c.path) }
      ]));
      ico('Delete', '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>', async () => {
        stopScrub();
        if (!(await confirmBox({ title: 'Delete this clip?', name: c.name, text: 'It goes to the Recycle Bin, so you can still get it back.', ok: 'Move to Recycle Bin' }))) return;
        if (await api.clipDelete(c.path)) { card.classList.add('gone'); setTimeout(loadGallery, 220); } else toast('Could not delete the clip', { sub: 'It may be open in another program.', bad: true });
      }, 'bin');
      card.append(th, star, body, acts); grid.append(card); galCards.push({ c, card });

      // Hover the picture and move the mouse sideways to look through the clip.
      let dur = 0, vid = null, bar = null, tip = null, want = -1, busy = false;
      const seek = () => { if (!vid || busy || want < 0 || vid.readyState < 1) return; busy = true; vid.currentTime = want; want = -1; };
      function stopScrub() { if (vid) { vid.removeAttribute('src'); vid.load(); vid.remove(); vid = null; } if (bar) { bar.remove(); bar = null; } if (tip) { tip.remove(); tip = null; } busy = false; want = -1; th.classList.remove('scrubbing'); }
      // Start the preview only when the mouse rests on the card (not while cards slide past during scrolling).
      let hoverT = 0;
      const startScrub = () => {
        if (!dur || vid) return;
        vid = document.createElement('video'); vid.className = 'scrub'; vid.muted = true; vid.preload = 'auto'; vid.playsInline = true; vid.src = c.url;
        vid.onloadedmetadata = seek; vid.onseeked = () => { busy = false; if (vid) vid.classList.add('on'); seek(); };
        vid.onerror = stopScrub;
        bar = document.createElement('span'); bar.className = 'scrubbar'; tip = document.createElement('span'); tip.className = 'scrubtime';
        th.append(vid, bar, tip); th.classList.add('scrubbing');
      };
      const intend = () => { if (vid || hoverT || document.body.classList.contains('is-scrolling')) return; hoverT = setTimeout(() => { hoverT = 0; if (th.matches(':hover') && !document.body.classList.contains('is-scrolling')) startScrub(); }, 140); };
      th.addEventListener('mouseenter', intend); th.addEventListener('mousemove', intend);
      th.addEventListener('mouseleave', () => { clearTimeout(hoverT); hoverT = 0; });
      th.addEventListener('mousemove', e => {
        if (!vid) return;
        const r = th.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        want = f * dur * 0.995; bar.style.width = f * 100 + '%'; tip.textContent = fmtDur(f * dur) + ' / ' + fmtDur(dur); seek();
      });
      th.addEventListener('mouseleave', stopScrub);
      queue.push(async () => {
        const m = await api.clipMeta(c.path); dur = m.dur || 0;
        th.replaceChildren();
        if (m.thumb) { const im = document.createElement('img'); im.src = m.thumb; im.alt = ''; th.append(im); }
        else { const p = document.createElement('div'); p.className = 'ph'; p.textContent = 'No preview'; th.append(p); }
        if (m.dur) { const d = document.createElement('i'); d.textContent = fmtDur(m.dur); th.append(d); }
      });
    }
    applyGallery();
    grid.classList.remove('enter'); void grid.offsetWidth; grid.classList.add('enter'); setTimeout(() => grid.classList.remove('enter'), 450);
    for (let w = 0; w < 2; w++) (async () => { while (queue.length) await queue.shift()(); })();
  }
  let gsize = 'm'; try { gsize = localStorage.getItem('rewinder-gal') || 'm'; } catch {}
  const drawSize = () => { if (!['s', 'm', 'l', 'xl'].includes(gsize)) gsize = 'm'; $('galGrid').dataset.s = gsize; document.querySelectorAll('#galSize button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.s === gsize))); };
  document.querySelectorAll('#galSize button').forEach(b => { b.onclick = () => { gsize = b.dataset.s; try { localStorage.setItem('rewinder-gal', gsize); } catch {} drawSize(); }; });
  drawSize();
  $('galFolder').onclick = () => api.clipsFolder();
  $('galRefresh').onclick = loadGallery;

  /* ---------- start ---------- */
  (async () => { cfg = await api.settingsGet(); st = await api.replayState(); fill(); })();

  /* ---------- drawing mode ---------- */
  (async () => {
    const g = api.gfxInfo ? await api.gfxInfo().catch(() => null) : null; if (!g) return;
    const draw = () => {
      const want = $('gfxMode').value;
      $('gfxRestartRow').hidden = want === g.active;
      const fast = g.hz.length ? `Your screens: ${g.hz.map(x => x + ' Hz').join(', ')}. ` : '';
      $('gfxNote').textContent = fast + (want !== g.active ? 'Applies after Rewinder restarts.' : 'Try Compatible if the screen flickers or the mouse lags while Rewinder is open, which can happen on fast or G-Sync / FreeSync monitors.');
    };
    const sync = () => { if (cfg) { $('gfxMode').value = cfg.ui.graphics || 'auto'; draw(); } };
    $('gfxMode').onchange = async () => { cfg = await api.settingsSet({ ui: { graphics: $('gfxMode').value } }); draw(); };
    $('gfxRestart').onclick = () => api.restart();
    document.addEventListener('rewinder-cfg-changed', sync);
    setTimeout(sync, 600);
  })();

  /* ---------- visual effects ---------- */
  (() => {
    let last = null;
    const draw = () => {
      if (!last) return;
      document.documentElement.classList.toggle('fx-lite', !!last.lite);
      if (document.activeElement !== $('fxMode')) $('fxMode').value = last.effects || 'auto';
      const now = last.lite ? 'Reduced' : 'Full', hz = last.hz ? ` on this ${last.hz} Hz screen` : '';
      $('fxNote').textContent = (last.effects === 'auto' ? `Now: ${now}${hz}. ` : '') + 'Reduced turns off blur and soft shadows so the app redraws less. Automatic does this on screens faster than 144 Hz.';
    };
    api.onUi(u => { if (u && 'lite' in u) { last = u; draw(); } });
    $('fxMode').onchange = async () => { cfg = await api.settingsSet({ ui: { effects: $('fxMode').value } }); };
  })();

  /* ---------- capture method (Windows) ---------- */
  (async () => {
    const m = api.captureMethod ? await api.captureMethod().catch(() => null) : null;
    if (!m || !m.windows) return;
    $('capBox').hidden = false;
    const name = v => v === 'wgc' ? 'Windows Graphics Capture' : 'Desktop Duplication';
    const draw = () => {
      const want = $('capMethod').value, eff = want === 'auto' ? (m.win11 ? 'wgc' : 'dxgi') : want;
      $('capNote').textContent = `Now using ${name(m.active)}. ` + (eff !== m.active ? `${name(eff)} is used after Rewinder restarts.` :
        m.active === 'wgc' ? 'Best on high refresh-rate monitors. On Windows 10 it shows a yellow border around what is recorded.' : 'No yellow border, but on fast monitors (144 Hz and up) the mouse can stutter or flicker while recording. Switch to Graphics Capture if that happens.');
      $('capRestartRow').hidden = eff === m.active;
    };
    const sync = () => { if (cfg) { $('capMethod').value = cfg.replay.captureMethod || 'auto'; draw(); } };
    $('capMethod').onchange = async () => { cfg = await api.settingsSet({ replay: { captureMethod: $('capMethod').value } }); draw(); };
    $('capRestart').onclick = () => api.restart();
    document.addEventListener('rewinder-cfg-changed', sync);
    setTimeout(sync, 600);
  })();

  /* ---------- Stream Deck ---------- */
  async function drawDeck(state) {
    const s = state || (api.deckState ? await api.deckState().catch(() => null) : null); if (!s) return;
    $('sdOn').checked = !!(cfg && cfg.ui.streamdeck);
    $('sdState').textContent = !s.app ? 'The Stream Deck app was not found on this PC. Install it from Elgato first, then install the plugin.'
      : s.plugin ? `Plugin installed${s.running ? ' and connected on this PC.' : '. Turn the switch on to use it.'}`
      : 'Stream Deck app found. Install the plugin to add Rewinder keys.';
    $('sdInstall').textContent = s.plugin ? 'Reinstall the plugin' : 'Install the Stream Deck plugin';
    $('sdInstall').disabled = !s.file;
  }
  $('sdOn').onchange = async () => {
    cfg = await api.settingsSet({ ui: { streamdeck: $('sdOn').checked } });
    drawDeck(await api.deckEnable($('sdOn').checked));
  };
  $('sdInstall').onclick = async () => {
    const r = await api.deckInstall();
    if (r && r.error) toast('Could not open the plugin', { sub: r.error, bad: true });
    else { toast('Opening the plugin in Stream Deck', { sub: 'Click Install in the Stream Deck app.' }); setTimeout(drawDeck, 6000); }
  };
  document.addEventListener('rewinder-page', e => { if (e.detail === 'clip') drawDeck(); });
  setTimeout(drawDeck, 800);
  setTimeout(() => { if (page === 'home') show('home'); }, 0);
  api.version().then(v => { $('appVer').textContent = 'v' + v; $('appVer').title = 'Rewinder v' + v; }).catch(() => {});
  $('miniBtn').onclick = () => api.setMini(true);
  // Title bar colours follow the theme.
  const hex = c => { const m = c.match(/\d+(\.\d+)?/g); return m ? '#' + m.slice(0, 3).map(n => Math.round(+n).toString(16).padStart(2, '0')).join('') : '#151516'; };
  const paintTitle = () => { const cs = getComputedStyle(document.querySelector('.titlebar')); api.setTitleBar({ color: hex(cs.backgroundColor), symbol: hex(cs.color) }); };
  new MutationObserver(paintTitle).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintTitle); setTimeout(paintTitle, 50);
  document.addEventListener('rewinder-page', e => { const n = { home: 'Home', games: 'Games', gallery: 'Clip gallery', compress: 'Compress', clip: 'Settings', edit: 'Edit clip' }[e.detail]; $('tbPage').textContent = n || ''; });

  /* ---------- updates: a card when a newer Rewinder-update zip is found ---------- */
  let upd = null;
  function showUpdate(u) {
    upd = u; if (!u) { $('upd').hidden = true; return; }
    $('updTitle').textContent = `Rewinder ${u.version} is ready to install`;
    const where = u.path.split(/[\\/]/).slice(-2, -1)[0] || '';
    $('updSub').textContent = u.source === 'github' ? 'A new version is out. Rewinder downloads it, then restarts to finish.' : `Found ${u.path.split(/[\\/]/).pop()}${where ? ' in ' + where : ''}. Rewinder restarts to finish.`;
    $('updGo').disabled = false; $('updGo').textContent = 'Install and restart'; $('upd').hidden = false;
    if ($('updState')) $('updState').textContent = `· ${u.version} available`;
  }
  api.onUpdate(showUpdate);
  // In case the launch check finished before this page was listening.
  if (api.updateInfo) for (const ms of [3000, 9000]) setTimeout(async () => { if (upd) return; const i = await api.updateInfo().catch(() => null); if (i && i.pending && !upd) showUpdate(i.pending); }, ms);
  $('updLater').onclick = () => { $('upd').hidden = true; };
  $('updGo').onclick = async () => {
    $('updGo').disabled = true; $('updGo').textContent = upd && upd.source === 'github' ? 'Downloading…' : 'Installing…';
    const r = await api.updateInstall();
    if (r && r.error) { $('updGo').disabled = false; $('updGo').textContent = 'Install and restart'; toast('Could not install the update', { sub: r.error, bad: true }); }
    else $('updSub').textContent = 'Installed. Restarting…';
  };
  async function checkNow(btn) {
    if (btn) { btn.disabled = true; }
    if ($('updState')) $('updState').textContent = '· checking…';
    const u = await api.updateCheck().catch(() => null);
    if (btn) btn.disabled = false;
    if (u) showUpdate(u);
    else {
      const info = api.updateInfo ? await api.updateInfo().catch(() => ({})) : {};
      if (info.error) { if ($('updState')) $('updState').textContent = '· could not check'; toast('Could not check for updates', { sub: `${/limiting/.test(info.error) ? info.error + '.' : 'GitHub could not be reached (' + info.error + ').'} Rewinder tries again next time it starts.`, bad: true }); }
      else { if ($('updState')) $('updState').textContent = '· you have the newest version'; toast('Rewinder is up to date', { sub: info.repo ? 'You have the newest version.' : 'Save a newer Rewinder-update zip to your Downloads to update.' }); }
    }
  }
  $('updCheck').onclick = () => checkNow($('updCheck'));
  $('appVer').onclick = () => checkNow();
})();
