// App frame for the 2.2 design: title-bar recording pill + Save button, the status bar along the bottom,
// Library shortcuts with counts in the sidebar, and the storage meter.
(() => {
  const api = window.rewinder, $ = id => document.getElementById(id);
  let st = { running: false }, cfg = null;
  const GB = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(0, b / 1e6).toFixed(0) + ' MB';
  const keyText = () => (cfg && cfg.replay.hotkey ? cfg.replay.hotkey.split('+').join(' ') : '');

  function drawState() {
    const on = !!st.running, wait = !!st.starting;
    const pill = $('tbRec'); pill.hidden = !on && !wait;
    pill.classList.toggle('wait', wait && !on);
    $('tbRecT').textContent = on ? `REC · ${st.buffered || 0} s ready` : 'Starting…';
    const save = $('tbSave'); save.disabled = !on || !!st.saving;
    save.firstChild.textContent = st.saving ? 'Saving…' : 'Save clip';
    $('tbSaveKey').textContent = keyText(); $('tbSaveKey').hidden = !keyText();
    const g = st.game && (st.game.label || st.game.name);
    const rec = $('sbRec'); rec.className = on ? 'on' : wait ? 'wait' : '';
    rec.lastChild.textContent = on ? (g ? `Recording · ${g}` : 'Recording your screen') : wait ? 'Starting the buffer…' : 'Buffer off';
    if (cfg) { const r = cfg.replay; $('sbBuf').textContent = `Clip ${r.seconds < 60 ? r.seconds + ' s' : Math.round(r.seconds / 6) / 10 + ' min'} · ${r.maxHeight ? r.maxHeight + 'p' : 'Full size'}${r.fps} · ${r.mbps} Mbps`; }
    $('sbDisk').textContent = st.diskFree ? `${GB(st.diskFree)} free` : '';
    $('sbDisk').classList.toggle('low', !!st.lowDisk);
  }
  api.onReplayState(s => { st = s || st; drawState(); });
  api.replayState().then(s => { st = s || st; drawState(); }).catch(() => {});
  async function loadCfg() { try { cfg = await api.settingsGet(); drawState(); } catch {} }
  loadCfg();
  document.addEventListener('rewinder-cfg-changed', loadCfg);
  $('tbSave').onclick = () => api.replaySave();

  // Library counts and the storage meter
  let countT = 0;
  async function counts() {
    clearTimeout(countT);
    countT = setTimeout(async () => {
      try {
        const list = await api.clips();
        const n = (id, v) => { $(id).textContent = v ? String(v) : ''; };
        n('ncAll', list.length); n('ncFav', list.filter(c => c.fav).length); n('ncMarked', list.filter(c => c.marks && c.marks.length).length);
        n('ncMont', list.filter(c => /^Montage /.test(c.name)).length);
        const s = await api.storageInfo();
        const used = s.total || 0, free = s.free || 0;
        $('nStoreBar').style.width = Math.max(2, Math.min(100, used / Math.max(1, used + free) * 100)) + '%';
        $('nStoreTxt').textContent = free ? `${GB(used)} used · ${GB(free)} free` : `${GB(used)} used`;
      } catch {}
    }, 200);
  }
  counts();
  document.addEventListener('rewinder-clips-changed', counts);
  api.onReplayEvent(ev => { if (ev && (ev.type === 'saved' || ev.type === 'clips-changed' || ev.type === 'montage' && ev.state === 'done')) counts(); });
  document.addEventListener('rewinder-page', e => { if (e.detail === 'gallery' || e.detail === 'home') counts(); });
  const goStorage = () => { document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: 'clip' })); setTimeout(() => { const s = $('secSave'); if (s) s.scrollIntoView({ block: 'start' }); }, 60); };
  $('nStore').onclick = goStorage; $('nStore').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goStorage(); } };

  // Library shortcuts open the gallery with a filter
  document.querySelectorAll('.nav.lib').forEach(b => {
    b.onclick = () => { document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: 'gallery' })); document.dispatchEvent(new CustomEvent('rewinder-galfilter', { detail: b.dataset.lib })); };
  });

  // Status bar: Stream Deck and version
  async function deck() { try { const d = await api.deckState(); $('sbDeck').textContent = d.running ? (d.plugin ? 'Stream Deck ready' : 'Stream Deck: plugin not installed') : ''; } catch {} }
  deck(); setInterval(deck, 30000);
  api.version().then(v => { $('sbVer').textContent = 'v' + v; }).catch(() => {});
  $('sbVer').onclick = () => $('appVer').click();
  $('sbVer').dataset.ttl = 'Check for updates';
})();

// Sidebar: Light/Dark mode switch (label says what a click does) and the Desktop widget on/off
(() => {
  const api = window.rewinder, $ = id => document.getElementById(id), T = window.rewinderTheme;
  function drawTheme() {
    const dark = T.isDark(), b = $('theme'); if (!b) return;
    $('themeNl').textContent = dark ? 'Light mode' : 'Dark mode';
    b.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    b.classList.toggle('isdark', dark);
  }
  document.addEventListener('rewinder-theme', drawTheme);
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawTheme); } catch {}
  drawTheme();
  const w = $('widgetNav'); if (!w) return;
  const draw = on => { w.setAttribute('aria-pressed', String(!!on)); };
  const load = async () => { try { const c = await api.settingsGet(); draw(c.ui && c.ui.widget); } catch {} };
  w.onclick = async () => { const on = w.getAttribute('aria-pressed') !== 'true'; draw(on); try { await api.setWidget(on); } catch { load(); } };
  document.addEventListener('rewinder-cfg-changed', load);
  load();
})();
