// Session recap: when a detected game closes, a card shows how long you played and every clip saved
// during that session, with Keep / Delete / Edit for each one.
(() => {
  const api = window.rewinder;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const dur = ms => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h} h ${m} min` : m ? `${m} min` : `${s} s`; };
  const fmt = s => { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  let box = null;
  function close() { if (box) { box.remove(); box = null; } }
  window.rewinderRecap = ev => {
    close();
    box = el('div', 'modal recap'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Session recap');
    const m = el('div', 'mbox');
    const head = el('div', 'rchead');
    const t = el('div'); t.append(el('p', 'rckicker', 'Session recap'), el('h3', null, ev.game || 'Your game'));
    const x = el('button', 'rcx', '×'); x.setAttribute('aria-label', 'Close'); x.onclick = close;
    head.append(t, x);
    const stats = el('div', 'rcstats');
    const stat = (v, l) => { const s = el('div', 'rcstat'); s.append(el('b', null, v), el('span', null, l)); return s; };
    stats.append(stat(dur(ev.end - ev.start), 'played'), stat(String(ev.clips.length), ev.clips.length === 1 ? 'clip saved' : 'clips saved'),
      stat(new Date(ev.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '–' + new Date(ev.end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), 'today'));
    m.append(head, stats);
    if (!ev.clips.length) m.append(el('p', 'note rcnone', 'No clips this time. Press your keybind during play to save one.'));
    else {
      const list = el('div', 'rclist');
      for (const f of ev.clips) {
        const name = f.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
        const card = el('div', 'rcclip'), th = el('div', 'rcth'), len = el('span', 'rclen');
        th.append(len);
        api.clipMeta(f).then(mm => { if (mm.thumb) { const i = el('img'); i.src = mm.thumb; i.alt = ''; th.prepend(i); } if (mm.dur) len.textContent = fmt(mm.dur); }).catch(() => {});
        const nm = el('div', 'rcname', name);
        const row = el('div', 'rcbtns');
        const keep = el('button', 'sm', 'Keep'), del = el('button', 'sm', 'Delete'), edit = el('button', 'sm', 'Edit');
        keep.onclick = () => { card.classList.add('kept'); card.classList.remove('gone'); keep.textContent = 'Kept'; keep.disabled = true; };
        del.onclick = async () => { del.disabled = true; if (await api.clipDelete(f)) { card.classList.add('gone'); row.replaceChildren(el('span', 'note', 'Moved to the Recycle Bin')); document.dispatchEvent(new CustomEvent('rewinder-clips-changed')); } else del.disabled = false; };
        edit.onclick = () => { close(); document.dispatchEvent(new CustomEvent('rewinder-edit', { detail: { path: f, name } })); };
        row.append(keep, edit, del);
        card.append(th, nm, row); list.append(card);
      }
      m.append(list);
    }
    const foot = el('div', 'rcfoot');
    const gal = el('button', null, 'Open gallery'); gal.onclick = () => { close(); document.dispatchEvent(new CustomEvent('rewinder-nav', { detail: 'gallery' })); };
    const done = el('button', 'primary', 'Done'); done.onclick = close;
    foot.append(gal, done); m.append(foot);
    box.append(m);
    box.addEventListener('mousedown', e => { if (e.target === box) close(); });
    box.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    document.body.append(box); setTimeout(() => done.focus(), 50);
  };
})();
