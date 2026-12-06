// Draws the overlay card or badge. Text is always set with textContent.
(() => {
  const root = document.getElementById('root');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const icon = () => {
    const d = el('div', 'ic');
    d.innerHTML = '<svg viewBox="0 0 256 256" width="30" height="30" aria-hidden="true"><path d="M136 54A76 76 0 1 1 57 101" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round"/><path d="M90 54L134 26V82Z M98 130L128 108V152Z M126 130L156 108V152Z" fill="#fff" stroke="#fff" stroke-width="7" stroke-linejoin="round"/></svg>';
    return d;
  };
  window.overlay.on(d => {
    root.replaceChildren();
    // The window is sized to exactly what is drawn, so nothing around the card can show over the game.
    const fit = () => { const n = root.firstElementChild; if (n) window.overlay.size(Math.ceil(n.offsetWidth), Math.ceil(n.offsetHeight)); };
    if (d.kind === 'badge') { const b = el('div', 'badge'); b.append(el('span', 'dot'), el('span', null, d.text || 'REC')); root.append(b); fit(); return; }
    const c = el('div', 'card' + (d.bad ? ' bad' : '')); const body = el('div');
    const t = el('div', 't'); if (d.busy) t.append(el('span', 'spin')); t.append(el('span', null, d.title || ''));
    body.append(t); if (d.sub) body.append(el('div', 's', d.sub)); if (d.hint) body.append(el('div', 'h', d.hint));
    c.append(icon(), body); root.append(c); fit();
  });
})();
