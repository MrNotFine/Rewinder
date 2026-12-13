// Home screen with four switchable layouts: command centre, library, game launcher and mini mode.
(() => {
  const api = window.rewinder, homeRoot = document.getElementById('home'), gamesRoot = document.getElementById('games');
  let cfg = null, st = { running: false, buffered: 0, seconds: 30 }, clips = [], mini = false;
  let recentRO = null;
  let updaters = [], selPath = '', libFilter = 'all', libQuery = '', gameSel = null, gameSort = 'new';
  const onGames = () => !document.getElementById('page-games').hidden;
  const isVisible = () => !document.getElementById('page-home').hidden || onGames();

  /* ---------- small helpers ---------- */
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }
  const svg = (s, cls) => { const t = document.createElement('span'); t.className = 'h-ico' + (cls ? ' ' + cls : ''); t.setAttribute('aria-hidden', 'true'); t.innerHTML = s; return t; };
  const I = {
    theme: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg>',
    lock: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    rec: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>',
    gear: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    pop: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="3"/><rect x="12" y="12" width="7" height="7" rx="1.5" fill="currentColor"/></svg>',
    grow: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
    edit: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    squeeze: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>',
    star: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
    folder: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5 12 16l2.5-2.5"/></svg>',
    bin: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
    flag: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
    wave: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2"/></svg>',
    spk: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16.5 9a4 4 0 0 1 0 6"/></svg>',
    mic: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    pad: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h12a4 4 0 0 1 4 4v1a3 3 0 0 1-5.5 1.7L15 13H9l-1.5 1.7A3 3 0 0 1 2 13v-1a4 4 0 0 1 4-4z"/><path d="M7 10.5v3M5.5 12h3"/><circle cx="16" cy="11" r=".6" fill="currentColor"/><circle cx="18" cy="13" r=".6" fill="currentColor"/></svg>',
    logo: '<svg viewBox="0 0 256 256" width="22" height="22" aria-hidden="true"><rect x="8" y="8" width="240" height="240" rx="56" fill="#2e2e30"/><rect x="9.5" y="9.5" width="237" height="237" rx="54.5" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="3"/><path d="M136 54A76 76 0 1 1 57 101" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round"/><path d="M90 54L134 26V82Z M98 130L128 108V152Z M126 130L156 108V152Z" fill="#fff" stroke="#fff" stroke-width="7" stroke-linejoin="round"/></svg>'
  };
  const fmtDur = s => { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const fmtSize = b => b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : (b / 1e6).toFixed(b < 1e7 ? 1 : 0) + ' MB';
  const when = ms => {
    const d = new Date(ms), now = new Date(), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const day = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
    return day === 0 ? 'Today ' + t : day === 1 ? 'Yesterday ' + t : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + t;
  };
  const nav = p => document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: p }));
  const toast = (text, opts) => document.dispatchEvent(new CustomEvent('rewinder-toast', { detail: { text, opts } }));
  const settingsAt = sec => document.dispatchEvent(new CustomEvent('rewinder-settings', { detail: sec }));
  const editClip = c => { if (mini) api.setMini(false); document.dispatchEvent(new CustomEvent('rewinder-edit', { detail: c })); };
  const compressClip = c => { if (mini) api.setMini(false); nav('compress'); document.dispatchEvent(new CustomEvent('rewinder-add', { detail: [c.path] })); };
  async function deleteClip(c) {
    const ok = window.rewinderConfirm ? await window.rewinderConfirm({ title: 'Delete this clip?', name: c.name, text: 'It goes to the Recycle Bin, so you can still get it back.', ok: 'Move to Recycle Bin' }) : true;
    if (!ok) return;
    if (await api.clipDelete(c.path)) { if (selPath === c.path) selPath = ''; await loadClips(); render(); } else toast('Could not delete the clip. It may be open in another program.', { bad: true });
  }
  const metaCache = new Map();
  const meta = c => { const k = c.path + '|' + c.mtimeMs; if (!metaCache.has(k)) metaCache.set(k, api.clipMeta(c.path).catch(() => ({ dur: 0, thumb: '' }))); return metaCache.get(k); };
  const edited = c => /\(edited( \d+)?\)$/.test(c.name);
  const gameOf = c => c.game || 'Desktop & other';

  /* ---------- live status ---------- */
  const seconds = () => (cfg ? cfg.replay.seconds : st.seconds || 30);
  // Seconds ready, counted every second from when recording began (the recorder only reports whole chunks).
  const ready = () => {
    if (!st.running) return 0;
    const byClock = st.startedAt ? Math.floor((Date.now() - st.startedAt) / 1000) : 0;
    return Math.min(seconds(), Math.max(st.buffered || 0, byClock));
  };
  setInterval(() => { if (st.running && !document.hidden && (isVisible() || onGames())) updaters.forEach(f => { try { f(); } catch {} }); }, 1000);
  const gameLabel = () => (st.game && (st.game.label || st.game.title || st.game.name)) || '';
  function statusTitle() {
    if (st.running) return gameLabel() ? `${gameLabel()} is being recorded` : 'Recording your screen';
    if (st.starting) return 'Starting the replay buffer…';
    if (st.waiting) return 'Looking for a game…';
    return 'Replay buffer is off';
  }
  // "In game 12:34" / "In game 1:02:03": time since the game was detected (shown while it is recorded)
  const playTime = since => { const s = Math.max(0, Math.floor((Date.now() - since) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
  function statusSub() {
    if (st.running) return `Keeping the last ${seconds()} s · ${ready()} s ready` + (st.game && st.game.since ? ` · In game ${playTime(st.game.since)}` : '');
    if (st.waiting) return 'Open a game and recording starts by itself.';
    if (st.error) return st.error;
    return cfg && cfg.replay.mode === 'auto' ? 'Recording starts when a game opens.' : 'Start it, then press your keybind to save a clip.';
  }
  const keyParts = () => ((cfg && cfg.replay.hotkey) || 'Ctrl+Alt+C').split('+');
  const live = fn => { updaters.push(fn); fn(); };
  function ring(size, stroke) {
    const wrap = h('div', { class: 'h-ring', style: `width:${size}px;height:${size}px` });
    const r = (size - stroke) / 2, c = 2 * Math.PI * r;
    wrap.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="h-ring-bg" stroke-width="${stroke}" fill="none"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="h-ring-fg" stroke-width="${stroke}" fill="none" stroke-linecap="round" stroke-dasharray="0 ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
    const big = size >= 200; const mid = h('div', { class: 'h-ring-mid' }); const tag = h('span', { class: 'h-rec', style: big ? '' : 'display:none' }, h('i'), 'REC'); const num = h('b', { style: `font-size:${Math.round(size * (big ? 0.24 : 0.26))}px` }); const of = h('span', { class: 'h-of', style: big ? '' : 'display:none' });
    mid.append(tag, num, of); wrap.append(mid);
    const fg = wrap.querySelector('.h-ring-fg');
    live(() => {
      const f = st.running ? Math.min(1, ready() / seconds()) : 0;
      fg.setAttribute('stroke-dasharray', `${(f * c).toFixed(1)} ${c.toFixed(1)}`); fg.style.opacity = f > 0 ? '1' : '0';
      if (big) tag.style.display = st.running ? '' : 'none'; num.textContent = st.running ? ready() + 's' : 'Off'; num.classList.toggle('off', !st.running);
      of.textContent = st.running ? `of ${seconds()} s ready` : (st.waiting ? 'waiting for a game' : 'not recording');
      wrap.setAttribute('aria-label', st.running ? `${ready()} of ${seconds()} seconds ready` : 'Replay buffer off'); wrap.setAttribute('role', 'img');
    });
    return wrap;
  }
  function saveBtn(cls, label) {
    const b = h('button', { class: 'primary ' + (cls || ''), onclick: () => api.replaySave() });
    live(() => {
      b.disabled = !st.running || st.saving; b.replaceChildren(svg(I.rec), h('span', { text: st.saving ? 'Saving…' : (label ? label() : `Save the last ${seconds()} s`) }));
    });
    return b;
  }
  function toggleBtn(cls) {
    const b = h('button', { class: cls || '', onclick: async () => { if (st.running || st.starting) await api.replayStop(); else await api.replayStart(); } });
    live(() => { b.disabled = !!st.starting; b.textContent = st.running ? 'Stop buffer' : st.starting ? 'Starting…' : 'Start buffer'; });
    return b;
  }
  const kbd = () => h('span', { class: 'h-keys' }, keyParts().map(k => h('kbd', { text: k })));
  // Click the keybind to record a new one (uses the same recorder as Settings).
  function keyButton() {
    const keys = h('span', { class: 'h-keys' }), hint = h('span', { class: 'h-keyhint', role: 'status' });
    const draw = (parts) => keys.replaceChildren(...parts.map(k => h('kbd', { text: k })));
    const btn = h('button', { class: 'h-keybtn', 'aria-label': 'Clip keybind ' + keyParts().join(' plus ') + '. Click to change.' },
      h('span', { class: 'h-keylbl', text: 'Keybind' }), keys, h('span', { class: 'h-keyedit', 'aria-hidden': 'true' }, svg(I.edit)));
    draw(keyParts());
    btn.addEventListener('click', () => {
      if (btn.classList.contains('listening')) { window.rewinderKeys && window.rewinderKeys.cancel(); return; }
      if (!window.rewinderKeys) return settingsAt('secMode');
      btn.style.minWidth = btn.offsetWidth + 'px'; btn.style.height = btn.offsetHeight + 'px';   // never shrinks while listening; grows sideways if needed
      btn.classList.add('listening'); keys.replaceChildren(h('span', { class: 'h-listen', text: 'Press the keys…' })); hint.textContent = 'Escape cancels';
      window.rewinderKeys.start(d => {
        if (d.state === 'hint') { hint.textContent = d.msg; return; }
        btn.classList.remove('listening'); btn.style.minWidth = ''; btn.style.height = '';
        if (d.state === 'done') { draw(d.text.split('+')); hint.textContent = d.error || 'Keybind saved'; hint.classList.toggle('err', !!d.error); setTimeout(() => { hint.textContent = ''; hint.classList.remove('err'); }, 3000); }
        else { draw(keyParts()); hint.textContent = ''; }
      });
    });
    return h('div', { class: 'h-keywrap' }, btn, hint);
  }

  /* ---------- clip card ---------- */
  function clipCard(c, opts = {}) {
    const th = h('button', { class: 'h-th', 'aria-label': (opts.selectLabel || 'Edit ') + c.name, onclick: () => (opts.onPick ? opts.onPick(c) : editClip(c)) });
    const dur = h('i'); let length = 0;
    meta(c).then(m => { length = m.dur || 0; if (m.thumb) th.prepend(h('img', { src: m.thumb, alt: '' })); if (m.dur) dur.textContent = fmtDur(m.dur); else dur.remove();
      const mk = window.rewinderScrubMarks(c.marks, length); if (mk) { mk.classList.add('thmarks'); th.append(mk); } });
    th.append(dur);
    // Hover the picture and move sideways to look through the clip (same as the gallery).
    let vid = null, bar = null, tip = null, want = -1, busy = false;
    const seek = () => { if (!vid || busy || want < 0 || vid.readyState < 1) return; busy = true; vid.currentTime = want; want = -1; };
    const stopScrub = () => { if (vid) { vid.removeAttribute('src'); vid.load(); vid.remove(); vid = null; } if (bar) { bar.remove(); bar = null; } if (tip) { tip.remove(); tip = null; } busy = false; want = -1; th.classList.remove('scrubbing'); th.querySelector('.scrubmarks:not(.thmarks)')?.remove(); };
    // Start the preview only when the mouse rests on the card (not while cards slide past during scrolling).
    let hoverT = 0;
    const startScrub = () => {
      if (!length || vid) return;
      vid = h('video', { class: 'scrub', muted: true, preload: 'auto' }); vid.muted = true; vid.src = c.url;
      vid.onloadedmetadata = seek; vid.onseeked = () => { busy = false; if (vid) vid.classList.add('on'); seek(); }; vid.onerror = stopScrub;
      bar = h('span', { class: 'scrubbar' }); tip = h('span', { class: 'scrubtime' }); th.append(vid, bar, tip); th.classList.add('scrubbing');
    };
    const intend = () => { if (vid || hoverT || document.body.classList.contains('is-scrolling')) return; hoverT = setTimeout(() => { hoverT = 0; if (th.matches(':hover') && !document.body.classList.contains('is-scrolling')) startScrub(); }, 140); };
    th.addEventListener('mouseenter', intend); th.addEventListener('mousemove', intend);
    th.addEventListener('mouseleave', () => { clearTimeout(hoverT); hoverT = 0; });
    th.addEventListener('mousemove', e => {
      if (!vid) return;
      const r = th.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      want = f * length * 0.995; bar.style.width = f * 100 + '%'; tip.textContent = fmtDur(f * length) + ' / ' + fmtDur(length); seek();
    });
    th.addEventListener('mouseleave', stopScrub);
    const nm = h('b', { text: c.name });
    const body = h('div', { class: 'h-clip-b' }, nm, h('span', { text: opts.noGame || !c.game ? when(c.mtimeMs) : `${c.game} · ${when(c.mtimeMs)}` }));
    const kids = [th, body];
    if (!opts.compact) {
      if (window.inlineRename) window.inlineRename(nm, { get: () => c.name, save: async v => { stopScrub(); const r = await api.clipRename(c.path, v); if (r && !r.error) { c.path = r.path; c.url = r.url; c.name = r.name; } return r; } });
      const ico = (label, icon, fn, cls) => h('button', { class: 'sm ico ' + (cls || ''), 'data-tip': label, 'aria-label': label + ' – ' + c.name, onclick: e => { e.stopPropagation(); stopScrub(); fn(); } }, svg(icon));
      const star = h('button', { class: 'favbtn', 'aria-pressed': String(!!c.fav), 'data-tip': c.fav ? 'Remove from favourites' : 'Add to favourites', 'aria-label': (c.fav ? 'Remove from favourites' : 'Add to favourites') + ' – ' + c.name, onclick: async e => {
        e.stopPropagation(); star.blur(); c.fav = await api.clipFav(c.path, !c.fav); art.classList.toggle('fav', !!c.fav);
        star.dataset.tip = c.fav ? 'Remove from favourites' : 'Add to favourites'; star.setAttribute('aria-label', star.dataset.tip + ' – ' + c.name); star.setAttribute('aria-pressed', String(!!c.fav));
      } }, svg(I.star));
      const copy = async () => { const ok = await api.clipCopy(c.path); toast(ok ? 'Clip copied' : 'Could not copy the clip', ok ? { sub: 'Paste it into a chat or a folder.' } : { bad: true }); };
      const icon = s => s.replace(/^<svg[^>]*>|<\/svg>$/g, '');
      const more = window.rewinderMore(c.name, () => [
        { label: 'Edit clip', icon: icon(I.edit), run: () => editClip(c) },
        { label: 'Trim / compress', icon: icon(I.squeeze), run: () => compressClip(c) },
        { label: 'Share to Discord', icon: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/><path d="M12 8v6M9.5 10.5 12 8l2.5 2.5"/>', run: () => api.clipDiscord(c.path) },
        { label: 'Copy to clipboard', icon: icon(I.copy), run: copy },
        { label: 'Show in folder', icon: icon(I.folder), run: () => api.reveal(c.path) }
      ]);
      kids.splice(1, 0, star);
      kids.push(h('div', { class: 'acts h-acts' }, more, ico('Delete', I.bin, () => deleteClip(c), 'bin')));
    }
    const art = h('article', { class: 'h-clip clip' + (opts.selected ? ' sel' : '') + (c.fav ? ' fav' : '') }, ...kids);
    return art;
  }
  const emptyClips = text => h('p', { class: 'note h-empty', text });

  /* ---------- A · command centre ---------- */
  function layoutCommand() {
    const r = cfg.replay;
    const kicker = h('p', { class: 'h-kicker' }); live(() => { kicker.textContent = (r.mode === 'auto' ? 'Detect games' : 'Manual mode') + (st.game ? ' · game detected' : ''); });
    const title = h('h1', {}); live(() => { title.textContent = statusTitle(); });
    const sub = h('p', { class: 'h-sub' }); live(() => { sub.textContent = statusSub(); });
    // Each tile is a dropdown that changes the setting right here.
    const set = async patch => { cfg = await api.settingsSet({ replay: patch }); document.dispatchEvent(new CustomEvent('rewinder-cfg-changed')); };
    const tile = (label, opts, value, onPick, id) => {
      const sel = h('select', { class: 'h-tilesel', id, 'aria-label': label });
      for (const [v, t] of opts) sel.append(new Option(t, v));
      if (![...sel.options].some(o => o.value === String(value))) sel.append(new Option(String(value), String(value)));
      sel.value = String(value); sel.addEventListener('change', () => onPick(sel.value, sel));
      if (id === 'hMic') sel.dataset.fulltip = '';   // long microphone names: show the whole name on hover
      return h('label', { class: 'h-tile' }, h('span', { text: label }), sel);
    };
    const lens = [[15, '15 s'], [30, '30 s'], [45, '45 s'], [60, '1 min'], [90, '1 min 30 s'], [120, '2 min'], [300, '5 min']].map(([v, t]) => [String(v), t]);
    if (!lens.some(([v]) => +v === r.seconds)) lens.push([String(r.seconds), r.seconds + ' s']);
    const quals = [];
    for (const hgt of [1080, 720, 480, 0]) for (const f of [30, 60]) quals.push([`${hgt}|${f}`, `${hgt ? hgt + 'p' : 'Full size'} · ${f}`]);
    const micTile = tile('Microphone', [['off', 'Off'], ['', 'Windows default']], r.mic ? r.micDevice || '' : 'off', (v, sel) => {
      if (v === 'off') return set({ mic: false });
      set({ mic: true, micDevice: v, micLabel: v ? (sel.selectedOptions[0] || {}).textContent || '' : '' });
    }, 'hMic');
    (async () => {   // fill in the connected microphones
      try {
        const sel = micTile.querySelector('select'), devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
        const cur = sel.value; [...sel.options].slice(2).forEach(o => o.remove());
        devs.forEach((d, i) => sel.append(new Option(d.label || 'Microphone ' + (i + 1), d.deviceId)));
        const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
        const hit = window.rewinderMic.find(devs, r.micDevice || cur, r.micLabel), def = window.rewinderMic.defaultName(all);
        if (sel.options[1]) sel.options[1].textContent = def ? 'Default · ' + def : 'Windows default';
        sel.value = !r.mic ? 'off' : hit ? hit.deviceId : '';
      } catch {}
    })();
    // Detected sounds: always takes the same space, so starting the buffer doesn't move anything.
    const chips = h('div', { class: 'h-chips' }), soundRow = h('div', { class: 'h-sounds' }, h('span', { class: 'h-sounds-l' }, svg(I.wave), 'Detected sounds'), chips);
    live(() => {
      // only sounds heard within the clip length (a clip saved now would contain them)
      const items = (st.running && st.heard ? st.heard : []).map(a => a.kind === 'mic' ? { kind: 'mic', label: 'Mic' } : a.kind === 'game' || /^Game ·/.test(a.label) ? { kind: 'game', label: a.label.replace(/^Game · /, '') } : { kind: 'app', label: a.label });
      if (st.running && r.mic && !r.tracks && !st.micError) items.push({ kind: 'mic', label: 'Mic' });   // mixed into one track: no per-sound levels
      if (!items.length) { chips.replaceChildren(h('span', { class: 'h-sounds-none', text: st.running ? 'Listening for sounds…' : 'Sounds from your game, apps and microphone show here while recording.' })); return; }
      chips.replaceChildren(...items.slice(0, 8).map(i => h('span', { class: 'h-chip k-' + i.kind }, svg(i.kind === 'game' ? I.pad : i.kind === 'mic' ? I.mic : I.spk), i.label)));
    });
    // Marked moments: a fixed-size panel beside the recent clips. The list scrolls inside it, so more marks
    // (or none yet) never change the page's height.
    const markList = h('div', { class: 'h-ml', role: 'list' });
    // The mark key is a button you can click to change, like the clip keybind (no cut-off hint text).
    const mkKeys = h('span', { class: 'h-keys' });
    const markHint = h('button', { class: 'h-mkkey', 'data-ttl': 'Mark key: click to change' }, h('span', { class: 'h-keylbl', text: 'Mark key' }), mkKeys, h('span', { class: 'h-keyedit', 'aria-hidden': 'true' }, svg(I.edit)));
    const drawMk = () => { const on = !!r.markKey && r.markKeep > 0; mkKeys.replaceChildren(...(on ? r.markKey.split('+').map(k => h('kbd', { text: k })) : [h('span', { class: 'h-listen', text: 'Off' })])); markHint.setAttribute('aria-label', on ? `Mark key ${r.markKey}. Click to change.` : 'Marked moments are off'); };
    markHint.onclick = () => {
      if (!(r.markKey && r.markKeep > 0)) return settingsAt('secLen');
      if (markHint.classList.contains('listening')) return window.rewinderCaptureKey(() => {})();
      markHint.style.minWidth = markHint.offsetWidth + 'px'; markHint.classList.add('listening'); mkKeys.replaceChildren(h('span', { class: 'h-listen', text: 'Press keys…' }));
      window.rewinderCaptureKey(async res => {
        if (res.hint) { mkKeys.replaceChildren(h('span', { class: 'h-listen', text: res.hint })); return; }
        markHint.classList.remove('listening'); markHint.style.minWidth = '';
        if (res.text) { if (res.text === r.hotkey) { toast('That is already the clip keybind', { sub: 'Pick a different combination for marking.', bad: true }); drawMk(); return; } await set({ markKey: res.text }); }
        else drawMk();
      });
    };
    drawMk();
    const markBtn = h('button', { class: 'sm h-markbtn', text: 'Mark now', onclick: () => api.replayMark() });
    const saveAll = h('button', { class: 'sm', text: 'Save all', onclick: async e => { e.currentTarget.disabled = true; await api.markSave('all'); } });
    const markPanel = h('section', { class: 'h-a-marks card', 'aria-label': 'Marked moments' },
      h('div', { class: 'h-ch' }, h('h2', { text: 'Marked moments' }), h('span', { class: 'h-ch-sub', text: r.markKey && r.markKeep > 0 ? `kept ${r.markKeep} min` : 'off' })),
      markList, h('div', { class: 'h-ml-foot' }, markHint, saveAll));
    const ago = at => { const s = Math.max(0, Math.round((Date.now() - at) / 1000)); return s < 60 ? `${s} s ago` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ago`; };
    let markKey = '';
    live(() => {
      const on = !!r.markKey && r.markKeep > 0;
      const ms = on && st.running ? (st.marks || []) : [];
      markBtn.disabled = !on || !st.running; saveAll.disabled = ms.length < 2; saveAll.textContent = ms.length > 1 ? `Save all ${ms.length}` : 'Save all';
      const k = on + '|' + ms.map(m => m.id).join(',');
      if (k === markKey) { markList.querySelectorAll('.h-ago').forEach(e => { e.textContent = ago(+e.dataset.at); }); return; }
      markKey = k;
      if (!on) { markList.replaceChildren(h('div', { class: 'h-ml-empty' }, h('span', { text: 'Turn on marked moments to save highlights after they happen.' }), h('button', { class: 'sm', text: 'Turn on', onclick: () => set({ markKeep: 5 }) }))); return; }
      if (!ms.length) { markList.replaceChildren(h('div', { class: 'h-ml-empty' }, h('span', { text: 'No marks yet. Press the mark key in game when something good happens.' }))); return; }
      markList.replaceChildren(...ms.slice().reverse().map((m, i) => h('div', { class: 'h-mark', role: 'listitem' },
        h('b', { text: `#${ms.length - i}` }), h('span', { class: 'h-ago', 'data-at': m.at, text: ago(m.at) }),
        h('button', { class: 'sm primary', text: 'Save', onclick: async e => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Saving…'; const res = await api.markSave(m.id); if (res && res.error) { b.disabled = false; b.textContent = 'Save'; toast('Could not save that moment', { sub: res.error, bad: true }); } } }),
        h('button', { class: 'sm h-markx', 'aria-label': 'Forget this mark', text: '×', onclick: () => api.markDrop(m.id) }))));
    });
    const recent = clips.slice(0, 6);
    const recentSec = h('div', { class: 'h-a-recent' },
      recent.length ? h('div', { class: 'h-grid4 h-recentrow' }, recent.map(c => clipCard(c))) : emptyClips('No clips yet. Start the buffer and press your keybind.'));
    if (recentRO) recentRO.disconnect();
    recentRO = new ResizeObserver(() => fitRecent(recentSec)); recentRO.observe(recentSec);
    requestAnimationFrame(() => fitRecent(recentSec));
    const disk = h('div', { class: 'h-disk', role: 'status' });
    live(() => {
      disk.hidden = !st.lowDisk; if (!st.lowDisk) return;
      disk.replaceChildren(h('b', { text: 'Low disk space' }), h('span', { text: `${(st.diskFree / 1e9).toFixed(1)} GB free on the drive your clips are saved to.` }), h('button', { class: 'sm', text: 'Manage storage', onclick: () => settingsAt('secSave') }));
    });
    // ---- buffer card: status, the big number, Mark + Save, a timeline meter with moving marks, quick settings ----
    const markOn = () => !!r.markKey && r.markKeep > 0;
    const keysOf = t => (t || '').split('+').filter(Boolean).map(k => h('kbd', { text: k }));
    const big = h('div', { class: 'h-bbig' }), spec = h('div', { class: 'h-bspec' });
    live(() => {
      big.replaceChildren(st.running ? document.createTextNode(`${st.buffered || 0} s`) : document.createTextNode(st.starting ? 'Starting…' : 'Off'),
        h('small', { text: st.running ? `of ${seconds()} s ready` : st.starting ? '' : 'not recording' }));
      spec.replaceChildren(h('i', { class: 'h-bdot' + (st.running ? ' on' : st.starting ? ' wait' : '') }), h('b', { text: 'Replay buffer' }),
        document.createTextNode(` · ${r.maxHeight ? r.maxHeight + 'p' : 'Full size'} · ${r.fps} fps · ${r.mbps} Mbps`));
    });
    const markMoment = h('button', { class: 'h-markmoment', onclick: () => api.replayMark() }, svg(I.flag), h('span', { text: 'Mark moment' }));
    markMoment.dataset.ttl = r.markKey ? 'Mark key: ' + r.markKey.replace(/\+/g, ' + ') : '';
    live(() => { markMoment.disabled = !st.running || !markOn(); markMoment.hidden = !markOn(); });
    const saveMain = h('button', { class: 'primary h-savemain', onclick: () => api.replaySave() });
    live(() => { saveMain.disabled = !st.running || !!st.saving; saveMain.replaceChildren(h('span', { text: st.saving ? 'Saving…' : `Save the last ${seconds()} s` })); saveMain.dataset.ttl = r.hotkey ? 'Clip key: ' + r.hotkey.replace(/\+/g, ' + ') : ''; });
    // Timeline meter: the right edge is "now". The highlighted end is what a save keeps; green ticks are marks,
    // sliding left as time passes until they fall off the kept window.
    const mFill = h('i', { class: 'h-mfill' }), mClip = h('i', { class: 'h-mclip' }), mTicks = h('div', { class: 'h-mticks' }), mSaved = h('div', { class: 'h-msaves' });
    const mL = h('span', {}), mC = h('span', { class: 'h-mcl' }), mR = h('span', { text: 'now' });
    const meter = h('div', { class: 'h-meter' }, h('div', { class: 'h-mtrack' }, mFill, mClip, mSaved, mTicks), h('div', { class: 'h-mscale' }, mL, mC, mR));
    const fmtS = s => s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.round(s)} s`;
    const tickEls = new Map(), savedEls = new Map();
    live(() => {
      const win = markOn() ? Math.max(r.markKeep * 60, seconds()) : seconds();
      const el = st.running && st.startedAt ? (Date.now() - st.startedAt) / 1000 : 0;
      mFill.style.width = Math.min(100, el / win * 100) + '%';
      mClip.style.width = Math.min(seconds(), el) / win * 100 + '%';
      mClip.classList.toggle('full', el >= seconds());
      mL.textContent = '−' + fmtS(win); mR.textContent = 'now';
      mC.textContent = markOn() ? `last ${fmtS(seconds())} is saved` : '';
      // the label sits just left of the kept part; when that part is most of the bar it moves inside it instead
      const X = Math.min(100, seconds() / win * 100);
      if (X > 55) { mC.style.right = 'auto'; mC.style.left = `max(calc(${100 - X}% + 8px), 56px)`; }
      else { mC.style.left = 'auto'; mC.style.right = `max(calc(${X}% + 8px), 44px)`; }
      // clips already saved: a band per clip that slides left; once it has left the kept part, the next save has no overlap
      const sv = st.running ? (st.saves || []) : [], seenS = new Set();
      sv.forEach(x => {
        const endAge = (Date.now() - x.at) / 1000, startAge = endAge + x.len;
        const l = 100 - startAge / win * 100, rgt = 100 - endAge / win * 100; if (rgt <= 0) return;
        const key = x.at + ':' + x.len; seenS.add(key);
        let b = savedEls.get(key);
        if (!b) { b = h('i', { class: 'h-msave' + (x.mark ? ' mark' : '') }); savedEls.set(key, b); mSaved.append(b); }
        const L = Math.max(0, l); b.style.left = L + '%'; b.style.width = Math.max(0.6, rgt - L) + '%';
        b.classList.toggle('out', l + (rgt - l) < 100 - X);
        b.dataset.ttl = `Saved clip · ${fmtS(x.len)} · ended ${fmtS(endAge)} ago` + (endAge < seconds() ? ' · a save now would overlap it' : ' · a save now has none of it');
      });
      for (const [k, b] of savedEls) if (!seenS.has(k)) { b.remove(); savedEls.delete(k); }
      const ms = st.running && markOn() ? (st.marks || []) : [], seen = new Set();
      ms.forEach((m, i) => {
        const age = (Date.now() - m.at) / 1000, x = 100 - age / win * 100; if (x < 0) return;
        seen.add(m.id);
        let t = tickEls.get(m.id);
        if (!t) { t = h('button', { class: 'h-mtick', onclick: () => api.markSave(m.id) }); tickEls.set(m.id, t); mTicks.append(t); }
        t.style.left = x + '%'; t.dataset.ttl = `Mark #${i + 1} · ${fmtS(age)} ago · click to save`; t.setAttribute('aria-label', t.dataset.ttl);
      });
      for (const [id, t] of tickEls) if (!seen.has(id)) { t.remove(); tickEls.delete(id); }
    });
    const bufCard = h('section', { class: 'h-buf card', 'aria-label': 'Replay buffer' },
      h('div', { class: 'h-btop' }, h('div', { class: 'h-bstat' }, spec, big), h('div', { class: 'h-bacts' }, markMoment, saveMain)),
      meter,
      h('div', { class: 'h-tiles h-qs' },
        tile('Clip length', lens, r.seconds, v => set({ seconds: +v }), 'hLen'),
        tile('Quality', quals, `${r.maxHeight}|${r.fps}`, v => { const [hh, f] = v.split('|'); set({ maxHeight: +hh, fps: +f }); }, 'hQual'),
        tile('Sounds', [['1', 'Separate tracks'], ['0', 'Mixed together']], r.tracks ? '1' : '0', v => set({ tracks: v === '1' }), 'hSnd'),
        micTile),
      h('div', { class: 'h-a-foot' }, soundRow, h('p', { class: 'h-tilenote note', text: 'Changes restart the buffer.' })));
    const recentCard = h('section', { class: 'h-reccard card', 'aria-label': 'Recent clips' },
      h('div', { class: 'h-ch' }, h('h2', { text: 'Recent clips' }), h('button', { class: 'h-link', text: clips.length ? `View all ${clips.length} →` : 'Open gallery', onclick: () => nav('gallery') })),
      recentSec);
    return h('div', { class: 'h-a pro' },
      h('header', { class: 'h-a-head' }, h('div', { class: 'h-a-title' }, kicker, title, sub), h('div', { class: 'h-a-tools' }, keyButton(), toggleBtn('h-tbtn'))),
      disk,
      h('div', { class: 'h-pgrid' },
        h('div', { class: 'h-pleft' }, bufCard, recentCard),
        markPanel));
  }

  // Recent clips: exactly one row that fills the space below the buffer card, top to bottom. The number of
  // cards is picked so the pictures stay as close to 16:9 as possible (only a sliver is ever cropped).
  function fitRecent(sec) {
    const row = sec.querySelector('.h-recentrow'); if (!row || !row.isConnected) return;
    const W = row.clientWidth - 8, H = row.clientHeight - 8, gap = 14; if (W < 50 || H < 50) return;
    const first = row.children[0], th = first && first.querySelector('.h-th');
    const body = first && th && first.offsetHeight > th.offsetHeight ? first.offsetHeight - th.offsetHeight : 96;
    // try one or two rows of 1-6 cards; pick the layout whose pictures are closest to 16:9 (uncropped)
    const n = row.children.length;
    let pick = { cols: 1, rows: 1, thh: Math.max(64, H - body), off: Infinity };
    for (let r = 1; r <= 2; r++) for (let c = 1; c <= 6; c++) {
      if (r * c > n && !(r === 1 && c === 1)) continue;
      if (r > 1 && r * c > n) continue;
      const w = (W - gap * (c - 1)) / c; if (w < 170) break;
      const thh = (H - gap * (r - 1)) / r - body; if (thh < 64) continue;
      // a cropped (too tall) picture is worse than a letterboxed gap, and more cards beat fewer when close
      const ratio = (w / thh) / (16 / 9), off = Math.abs(Math.log(ratio)) * (ratio < 1 ? 1.6 : 1) - (r * c) * 0.015;
      if (off < pick.off) pick = { cols: c, rows: r, thh, off };
    }
    const { cols, rows } = pick;
    // never crop: a picture is at most as tall as 16:9 of its width
    const thh = Math.min(pick.thh, ((W - gap * (cols - 1)) / cols) * 9 / 16);
    row.style.setProperty('--thh', Math.floor(thh) + 'px');
    if (cols !== +row.dataset.cols) { row.dataset.cols = cols; row.style.gridTemplateColumns = `repeat(${cols},minmax(0,1fr))`; }
    row.dataset.rows = rows;
    const show = cols * rows;
    [...row.children].forEach((c, i) => { c.hidden = i >= show; });
  }

  /* ---------- C · game launcher ---------- */
  const hue = s => { let x = 0; for (const ch of s) x = (x * 31 + ch.charCodeAt(0)) % 360; return x; };
  const initials = s => s.split(/[\s&]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
  // The game's real icon from its .exe; the coloured initials stand in until it loads (or if there is none).
  const iconCache = new Map(), exeLookup = new Map();
  function gameTile(n, exe, big) {
    const t = h('span', { class: 'h-gtile' + (big ? ' big' : ''), style: `background:hsl(${hue(n)} 9% 30%)`, text: n === 'Desktop & other' ? 'PC' : initials(n) });
    const show = e => {
      if (!e || !api.gameIcon) return;
      if (!iconCache.has(e)) iconCache.set(e, api.gameIcon(e).catch(() => ''));
      iconCache.get(e).then(url => { if (url && !t.querySelector('img')) { t.textContent = ''; t.classList.add('img'); t.style.background = ''; t.style.setProperty('--ic', `url("${url}")`); t.append(h('img', { src: url, alt: '' })); } });
    };
    if (exe) show(exe);
    else if (n !== 'Desktop & other' && api.gameExe) {      // older clips don't say which .exe: ask (remembered games, Steam libraries)
      if (!exeLookup.has(n)) exeLookup.set(n, api.gameExe(n).catch(() => ''));
      exeLookup.get(n).then(show);
    }
    return t;
  }
  let exeOf = () => '';
  // Steam artwork behind the game's name, when there is any; otherwise the coloured gradient stays.
  const artLookup = new Map();
  function bannerArt(n) {
    if (n === 'Desktop & other' || !api.gameArt) return null;
    const img = h('img', { class: 'h-c-art', alt: '', 'aria-hidden': 'true', decoding: 'async' });
    if (!artLookup.has(n)) artLookup.set(n, api.gameArt(n, exeOf(n)).catch(() => null));
    artLookup.get(n).then(a => {
      const tries = a ? [a.local, ...a.remote].filter(Boolean) : [];
      const next = () => { const u = tries.shift(); if (!u) { img.remove(); return; } img.src = u; };
      img.onload = () => { img.classList.add('on'); img.closest('.h-c-banner')?.classList.add('has-art'); };
      img.onerror = next; next();
    });
    return img;
  }
  function layoutLauncher() {
    const groups = new Map();
    for (const c of clips) { const g = gameOf(c); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); }
    const cur = gameLabel(); if (cur && !groups.has(cur)) groups.set(cur, []);
    const exes = new Map(); for (const c of clips) if (c.exe && !exes.has(gameOf(c))) exes.set(gameOf(c), c.exe);
    if (cur && st.game && st.game.exe) exes.set(cur, st.game.exe);
    exeOf = n => exes.get(n) || '';
    const names = [...groups.keys()].sort((a, b) => (b === cur) - (a === cur) || (a === 'Desktop & other') - (b === 'Desktop & other') || ((groups.get(b)[0] || {}).mtimeMs || 0) - ((groups.get(a)[0] || {}).mtimeMs || 0));
    if (!gameSel || !groups.has(gameSel)) gameSel = names[0] || null;
    const list = h('div', { class: 'h-c-games' }, names.map(n => {
      const g = groups.get(n), last = g[0];
      return h('button', { class: 'h-game', 'aria-current': n === gameSel ? 'true' : null, onclick: () => { gameSel = n; render(); } },
        gameTile(n, exeOf(n)),
        h('span', { class: 'h-gtext' }, h('b', { text: n }), h('span', { text: n === cur && st.running ? 'Recording' : last ? when(last.mtimeMs) : 'No clips yet' })),
        h('span', { class: 'h-gcount', text: String(g.length) }));
    }));
    const side = h('aside', { class: 'h-c-side', 'aria-label': 'Games' }, h('p', { class: 'h-kicker', text: 'Your games' }), names.length ? list : h('p', { class: 'note', text: 'Games appear here after you clip them.' }));
    if (!gameSel) return h('div', { class: 'h-c' }, side, h('main', { class: 'h-c-main' }, h('section', { class: 'h-c-banner', style: 'background:linear-gradient(120deg,#333335,#323235 60%,transparent)' }, h('h1', { text: 'No games yet' }), h('p', { class: 'h-sub', text: 'Turn on "Detect games" in Settings and play something.' }), h('div', { class: 'h-row' }, h('button', { class: 'primary', text: 'Open settings', onclick: () => settingsAt('secMode') })))));
    const isCur = gameSel === cur;
    const status = h('span', { class: 'h-c-status' });
    live(() => { const rec = isCur && st.running; status.replaceChildren(h('span', { class: 'h-dot' + (rec ? ' on' : '') }), rec ? `Recording now · ${ready()} s ready` : isCur ? 'Detected · ' + (st.starting ? 'starting…' : 'not recording') : gameSel === 'Desktop & other' ? 'Clips saved without a detected game' : (cfg.replay.mode === 'auto' ? 'Records by itself when it opens' : 'Clips from earlier sessions')); });
    const save = saveBtn('h-big', () => `Save clip · ${keyParts().join('+')}`), tog = toggleBtn('h-big2');
    const btns = h('div', { class: 'h-row' }, save, tog);
    // Recording a different game than the one shown: saving here would save that other game, so say so.
    live(() => {
      // only where the buffer is recording what this page is about: this game, or (on "Desktop & other") a screen or app that isn't a game
      save.hidden = !(st.running && (isCur || (gameSel === 'Desktop & other' && !cur)));
      tog.hidden = st.running || (cfg.replay.mode === 'auto' && !!st.waiting);
    });
    let items = [...groups.get(gameSel)];
    if (gameSort === 'old') items.reverse(); else if (gameSort === 'edited') items = items.filter(edited);
    else if (gameSort === 'fav') items.sort((a, b) => (!!b.fav - !!a.fav) || b.mtimeMs - a.mtimeMs);
    const sorts = [['new', 'Newest'], ['old', 'Oldest'], ['fav', 'Favourites'], ['edited', 'Edited']];
    return h('div', { class: 'h-c' }, side,
      h('main', { class: 'h-c-main' },
        h('section', { class: 'h-c-banner', style: `background:linear-gradient(120deg,hsl(${hue(gameSel)} 10% 27%) 0%,hsl(${(hue(gameSel) + 60) % 360} 8% 19%) 55%,transparent 100%)` },
          bannerArt(gameSel), status, h('div', { class: 'h-c-title' }, gameSel === 'Desktop & other' ? null : gameTile(gameSel, exeOf(gameSel), true), h('h1', { text: gameSel, class: gameSel.length > 26 ? 'long' : '' })), h('p', { class: 'h-sub', text: isCur ? `${cfg.replay.gameCapture === 'window' ? 'Records only the game window' : 'Records the screen the game is on'} · ${cfg.replay.seconds} s clips` : `${groups.get(gameSel).length} clip${groups.get(gameSel).length === 1 ? '' : 's'}` }), btns),
        h('section', { class: 'h-c-clips', 'aria-label': gameSel + ' clips' },
          h('div', { class: 'h-sechead' }, h('h2', { text: `${groups.get(gameSel).length} clip${groups.get(gameSel).length === 1 ? '' : 's'} from ${gameSel}` }),
            h('div', { class: 'h-row' }, sorts.map(([k, l]) => h('button', { class: 'h-fchip', 'aria-pressed': String(gameSort === k), text: l, onclick: () => { gameSort = k; render(); } })))),
          items.length ? h('div', { class: 'h-grid4' }, items.map(c => clipCard(c, { noGame: true }))) : emptyClips('No clips here yet.'))));
  }

  /* ---------- D · mini ---------- */
  // Mini mode's Mark button: marks a moment, shows how many are waiting to be saved
  function markMini() {
    const n = h('i', { class: 'h-dmark-n' });
    const b = h('button', { class: 'h-dmark', onclick: () => api.replayMark() }, svg(I.flag), h('span', { text: 'Mark' }), n);
    live(() => {
      const r = cfg.replay, on = !!r.markKey && r.markKeep > 0, c = on && st.running ? (st.marks || []).length : 0;
      b.disabled = !on || !st.running; n.textContent = c ? String(c) : '';
      b.dataset.ttl = !on ? 'Marked moments are off (Settings → Clip length)' : `Mark this moment (${r.markKey})${c ? ` · ${c} waiting on Home` : ''}`;
    });
    return b;
  }
  function layoutMini() {
    const r = cfg.replay;
    const name = h('b', { class: 'h-d-game' }); const info = h('span', { class: 'h-sub' });
    live(() => { name.textContent = st.running ? (gameLabel() || 'Your screen') : statusTitle(); info.textContent = st.running ? `${gameLabel() ? 'Detected · ' : ''}${r.gameCapture === 'window' && gameLabel() ? 'game window' : 'screen'}${st.sounds ? ` · ${st.sounds} sounds` : ''}` : statusSub(); });
    const lens = h('div', { class: 'h-d-len' }, [15, 30, 60].map(s => h('button', { 'aria-pressed': String(r.seconds === s), text: s < 60 ? s + ' s' : '1 min', onclick: async () => { cfg = await api.settingsSet({ replay: { seconds: s } }); render(); document.dispatchEvent(new CustomEvent('rewinder-cfg-changed')); } })));
    const last = clips.slice(0, 3);
    const head = h('div', { class: 'h-d-head' }, h('span', { class: 'h-d-brand' }, svg(I.logo), mini ? 'Rewinder mini' : 'Mini mode'),
      mini ? h('span', { class: 'h-row h-d-tools' }, h('button', { class: 'h-iconbtn', 'aria-label': 'Light or dark theme', title: 'Light or dark theme', onclick: () => document.getElementById('theme').click() }, svg(I.theme)), h('button', { class: 'h-iconbtn', 'aria-label': 'Settings', title: 'Settings', onclick: async () => { await api.setMini(false); nav('clip'); } }, svg(I.gear)), h('button', { class: 'h-iconbtn', 'aria-label': 'Back to the full window', title: 'Back to the full window', onclick: () => api.setMini(false) }, svg(I.grow)))
        : h('button', { class: 'h-ghost sm', onclick: () => api.setMini(true) }, svg(I.pop), h('span', { text: 'Open as small window' })));
    const panel = h('section', { class: 'h-d-panel card', 'aria-label': 'Rewinder mini' }, head,
      h('div', { class: 'h-d-top' }, ring(mini ? 96 : 112, 10), h('div', { class: 'h-d-txt' }, name, info, h('div', { class: 'h-chips' }, h('span', { class: 'h-chip', text: r.maxHeight ? r.maxHeight + 'p' : 'Full size' }), h('span', { class: 'h-chip', text: r.mic ? 'Mic on' : 'Mic off' })))),
      h('div', { class: 'h-row' }, saveBtn('h-big', () => `Save clip · ${keyParts().join('+')}`)),
      h('div', { class: 'h-row' }, toggleBtn('h-full'), markMini()),
      lens,
      h('div', {}, h('div', { class: 'h-sechead sm' }, h('span', { text: 'Last clips' }), h('button', { class: 'h-link', text: `All ${clips.length}`, onclick: () => { if (mini) api.setMini(false); nav('gallery'); } })),
        last.length ? h('div', { class: 'h-grid3' }, last.map(c => clipCard(c, { noGame: true, compact: true }))) : emptyClips('No clips yet.')));
    if (mini) return h('div', { class: 'h-d mini' }, panel);
    return h('div', { class: 'h-d' }, panel,
      h('div', { class: 'h-d-about' },
        h('h2', { text: 'Stay in your game' }),
        h('p', { class: 'note hint', text: 'Open Rewinder as a small always-on-top window you can park on a second screen. Press the arrows in its corner to come back here.' }),
        h('p', { class: 'note hint', text: `When you press ${keyParts().join(' + ')}, a short "Clip saved" card appears over your game. You can also show a small REC badge while recording. Both are in Settings › General. They show over games in borderless or windowed mode.` }),
        h('div', { class: 'h-row' }, h('button', { class: 'h-ghost', text: 'Overlay settings', onclick: () => settingsAt('secSave') }))));
  }

  /* ---------- render ---------- */
  // Home is the command centre (or the mini panel in the small window); Games is the game launcher.
  function render() {
    if (!cfg) return;
    updaters = [];
    if (onGames() && !mini) { gamesRoot.className = 'home home-launcher'; gamesRoot.replaceChildren(layoutLauncher()); return; }
    const L = mini ? 'mini' : 'command';
    homeRoot.className = 'home home-' + L; homeRoot.replaceChildren(L === 'mini' ? layoutMini() : layoutCommand());
  }
  async function loadClips() { try { clips = await api.clips(); } catch { clips = []; } }
  async function refresh() { cfg = await api.settingsGet(); await loadClips(); render(); }
  api.onReplayState(s => { const before = !!(st.game && st.game.label) + '|' + (st.game && st.game.label) + '|' + st.running; st = s; const after = !!(st.game && st.game.label) + '|' + (st.game && st.game.label) + '|' + st.running; if (before !== after && onGames() && !mini) render(); else updaters.forEach(f => { try { f(); } catch {} }); });
  document.addEventListener('rewinder-clips-changed', async () => { await loadClips(); if (isVisible()) render(); });
  api.onReplayEvent(async ev => { if (ev.type === 'saved' || ev.type === 'deleted' || ev.type === 'clips-changed') { await loadClips(); if (isVisible()) render(); } });
  api.onMini(m => { mini = !!m; document.body.classList.toggle('mini', mini); if (mini) nav('home'); render(); });
  // A microphone plugged in or out: refresh the microphone tile (unless a list is open).
  navigator.mediaDevices && navigator.mediaDevices.addEventListener('devicechange', () => { if (isVisible() && !mini && document.getElementById('ddmenu').hidden) render(); });
  document.addEventListener('rewinder-page', e => { if (e.detail === 'home' || e.detail === 'games') refresh(); });
  document.addEventListener('rewinder-cfg-changed', async () => { cfg = await api.settingsGet(); if (isVisible()) render(); });
  api.replayState().then(s => { st = s || st; }).catch(() => {});
  refresh();
})();
