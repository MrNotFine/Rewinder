// Themed dropdown lists. The real <select> stays (its look, value and events are unchanged);
// only the pop-up list is replaced, so it matches the app in light and dark mode.
(() => {
  const menu = document.createElement('div');
  menu.className = 'ddmenu'; menu.setAttribute('role', 'listbox'); menu.hidden = true; menu.id = 'ddmenu';
  document.body.append(menu);
  let cur = null;
  // Small hover label in the same style as the list, for names too long to show in full.
  const tip = document.createElement('div');
  tip.className = 'cftip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true; tip.id = 'cftip';
  document.body.append(tip);
  function showTip(el, text, side) {
    if (!text) return;
    tip.textContent = text; tip.hidden = false;
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
    let x, y;
    if (side === 'right') { x = r.right + 8; y = r.top + (r.height - t.height) / 2; if (x + t.width > vw - 8) x = Math.max(8, r.left - t.width - 8); }
    else { x = r.left; y = r.bottom + 6; if (y + t.height > vh - 8) y = r.top - t.height - 6; }
    tip.style.left = Math.max(8, Math.min(x, vw - t.width - 8)) + 'px'; tip.style.top = Math.max(8, y) + 'px';
  }
  const hideTip = () => { tip.hidden = true; };
  window.rewinderTip = { show: showTip, hide: hideTip };
  // Hover labels for anything with a title, in the app's own tooltip style instead of Windows' grey box.
  const pill = document.createElement('div');
  pill.className = 'tippill'; pill.setAttribute('role', 'tooltip'); pill.hidden = true;
  document.body.append(pill);
  let pillT = 0, pillEl = null;
  const hidePill = () => { clearTimeout(pillT); pill.hidden = true; pillEl = null; };
  // Text cut off with "…" anywhere in the app shows its full text on hover, so nothing is ever unreadable.
  const clipped = t => {
    for (let n = t, i = 0; n && n.nodeType === 1 && i < 4; n = n.parentElement, i++) {
      if (n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).textOverflow === 'ellipsis') { const x = n.textContent.trim(); if (x) return [n, x]; }
    }
    return null;
  };
  document.addEventListener('mouseover', e => {
    let el = e.target.closest && e.target.closest('[title],[data-ttl]'), text = '';
    if (!el) { const c = e.target.nodeType === 1 && clipped(e.target); if (!c || c[0] === pillEl) return; [el, text] = c; }
    if (!el || el === pillEl || el.closest('#ddmenu,.cardmenu')) return;
    if (!text) {
      if (el.hasAttribute('title')) { const t = el.getAttribute('title'); el.removeAttribute('title'); if (t) el.dataset.ttl = t; }
      text = el.dataset.ttl;
      const c = clipped(e.target); if (c && c[0] !== el && el.contains(c[0])) text = c[1];   // a clipped label inside a button: show the label
    }
    if (!text) return;
    hidePill(); pillEl = el;
    pillT = setTimeout(() => {
      if (pillEl !== el || !el.isConnected || !el.matches(':hover')) return;
      pill.textContent = text; pill.hidden = false;
      const r = el.getBoundingClientRect(), p = pill.getBoundingClientRect();
      let x = r.left + r.width / 2 - p.width / 2, y = r.bottom + 8;
      if (y + p.height > innerHeight - 6) y = r.top - p.height - 8;
      pill.style.left = Math.max(6, Math.min(x, innerWidth - p.width - 6)) + 'px'; pill.style.top = Math.max(6, y) + 'px';
    }, 450);
  });
  document.addEventListener('mouseout', e => { if (pillEl && !pillEl.contains(e.relatedTarget)) hidePill(); });
  document.addEventListener('mousedown', hidePill, true);
  addEventListener('scroll', hidePill, { passive: true, capture: true });
  addEventListener('keydown', hidePill, true);
  // Anything marked data-fulltip shows its full text (a select: the chosen option) on hover.
  document.addEventListener('mouseover', e => {
    const el = e.target.closest && e.target.closest('[data-fulltip]');
    if (!el || !menu.hidden) return;
    const text = el.tagName === 'SELECT' ? (el.selectedOptions[0] || {}).textContent : el.dataset.fulltip || el.textContent;
    showTip(el, text);
  });
  document.addEventListener('mouseout', e => { const el = e.target.closest && e.target.closest('[data-fulltip]'); if (el && !el.contains(e.relatedTarget)) hideTip(); });
  document.addEventListener('mousedown', hideTip, true);   // { anchor, items:[{label,value,selected}], active, pick(i) }

  function draw() {
    menu.replaceChildren();
    if (!cur.items.length) { const e = document.createElement('div'); e.className = 'ddempty'; e.textContent = cur.empty || 'Nothing to show'; menu.append(e); return; }
    cur.items.forEach((it, i) => {
      const d = document.createElement('div');
      d.className = 'ddopt' + (it.selected ? ' sel' : ''); d.id = 'ddo' + i; d.setAttribute('role', 'option'); d.setAttribute('aria-selected', String(!!it.selected));
      d.textContent = it.label;
      d.onmousedown = e => e.preventDefault();
      d.onclick = () => choose(i);
      d.onmousemove = () => { if (cur.active !== i) { cur.active = i; mark(); } };
      d.onmouseenter = () => { if (d.scrollWidth > d.clientWidth + 1) showTip(d, it.label, 'right'); else hideTip(); };
      d.onmouseleave = hideTip;
      menu.append(d);
    });
    mark();
  }
  function mark() {
    [...menu.children].forEach((c, i) => c.classList.toggle('act', i === cur.active));
    const a = menu.children[cur.active];
    if (a && a.id) { a.scrollIntoView({ block: 'nearest' }); cur.anchor.setAttribute('aria-activedescendant', a.id); }
  }
  function place() {
    const r = cur.anchor.getBoundingClientRect(), gap = 6;
    menu.style.minWidth = r.width + 'px'; menu.style.maxWidth = Math.max(r.width, 260) + 'px';
    menu.style.left = Math.max(8, Math.min(r.left, innerWidth - Math.max(r.width, 160) - 8)) + 'px';
    const below = innerHeight - r.bottom - gap - 8, above = r.top - gap - 8, need = Math.min(menu.scrollHeight, 340);
    if (below >= need || below >= above) { menu.style.top = (r.bottom + gap) + 'px'; menu.style.bottom = 'auto'; menu.style.maxHeight = Math.min(340, below) + 'px'; menu.dataset.side = 'below'; }
    else { menu.style.top = 'auto'; menu.style.bottom = (innerHeight - r.top + gap) + 'px'; menu.style.maxHeight = Math.min(340, above) + 'px'; menu.dataset.side = 'above'; }
  }
  function open(o) {
    if (cur && cur.anchor !== o.anchor) close();
    cur = o; draw(); menu.hidden = false; place(); mark();
    o.anchor.setAttribute('aria-expanded', 'true'); o.anchor.setAttribute('aria-controls', 'ddmenu');
    menu.classList.remove('in'); void menu.offsetWidth; menu.classList.add('in');
  }
  function close() {
    if (!cur) return;
    cur.anchor.setAttribute('aria-expanded', 'false'); cur.anchor.removeAttribute('aria-activedescendant');
    menu.hidden = true; cur = null; hideTip();
  }
  function choose(i) { const c = cur; if (!c || !c.items[i]) return; close(); c.pick(i); }
  const isOpen = a => cur && cur.anchor === a;
  function step(d) { if (!cur.items.length) return; cur.active = cur.active < 0 ? (d > 0 ? 0 : cur.items.length - 1) : (cur.active + d + cur.items.length) % cur.items.length; mark(); }

  document.addEventListener('mousedown', e => { if (cur && !menu.contains(e.target) && e.target !== cur.anchor) close(); }, true);
  addEventListener('resize', close);
  // While the page scrolls the list follows its box; it closes only when the box leaves the screen.
  document.addEventListener('scroll', e => {
    if (!cur || menu.contains(e.target)) return;
    const r = cur.anchor.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || !r.width) close(); else place();
  }, true);

  /* ---------- <select> ---------- */
  function itemsOf(sel) { return [...sel.options].filter(o => !o.hidden).map(o => ({ label: o.textContent, value: o.value, selected: o.selected, idx: o.index })); }
  function enhanceSelect(sel) {
    if (sel.dataset.dd) return; sel.dataset.dd = '1'; sel.setAttribute('aria-haspopup', 'listbox'); sel.setAttribute('aria-expanded', 'false');
    const show = () => {
      if (sel.disabled) return;
      const items = itemsOf(sel);
      open({ anchor: sel, items, active: items.findIndex(i => i.selected), pick: i => {
        const idx = items[i].idx; if (sel.selectedIndex === idx) return;
        sel.selectedIndex = idx; sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true }));
      } });
    };
    sel.addEventListener('mousedown', e => { if (e.button !== 0) return; e.preventDefault(); sel.focus(); isOpen(sel) ? close() : show(); });
    sel.addEventListener('keydown', e => {
      const open_ = isOpen(sel);
      if (!open_ && (e.key === 'Enter' || e.key === ' ' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown'))) { e.preventDefault(); show(); return; }
      if (!open_) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
      else if (e.key === 'Home') { e.preventDefault(); cur.active = 0; mark(); }
      else if (e.key === 'End') { e.preventDefault(); cur.active = cur.items.length - 1; mark(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (cur.active >= 0) choose(cur.active); else close(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.preventDefault(); close(); }
    });
    sel.addEventListener('blur', () => { if (isOpen(sel)) setTimeout(() => { if (document.activeElement !== sel) close(); }, 0); });
  }

  /* ---------- text box with suggestions (replaces <input list>) ---------- */
  function enhanceCombo(inp) {
    const dl = document.getElementById(inp.getAttribute('list')); if (!dl) return;
    inp.removeAttribute('list'); inp.classList.add('ddcombo'); inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-expanded', 'false'); inp.autocomplete = 'off';
    const show = all => {
      const q = all ? '' : inp.value.trim().toLowerCase();
      const items = [...dl.options].map(o => o.value).filter(v => v && (!q || v.toLowerCase().includes(q))).map(v => ({ label: v, value: v }));
      open({ anchor: inp, items, active: -1, empty: q ? 'No running program matches' : 'No programs with a window are running', pick: i => { inp.value = items[i].value; inp.focus(); inp.dispatchEvent(new Event('input', { bubbles: true })); } });
    };
    inp.addEventListener('input', () => { if (document.activeElement === inp) show(false); });
    inp.addEventListener('mousedown', e => { const r = inp.getBoundingClientRect(); if (e.clientX > r.right - 40) { e.preventDefault(); inp.focus(); isOpen(inp) ? close() : show(true); } });
    inp.addEventListener('focus', () => { if (!isOpen(inp)) show(true); });
    inp.addEventListener('keydown', e => {
      if (!isOpen(inp)) { if (e.key === 'ArrowDown') { e.preventDefault(); show(true); } return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
      else if (e.key === 'Enter' && cur.active >= 0) { e.preventDefault(); e.stopImmediatePropagation(); choose(cur.active); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') close();
    });
    inp.addEventListener('blur', () => setTimeout(() => { if (isOpen(inp) && document.activeElement !== inp) close(); }, 0));
  }

  const scan = () => { document.querySelectorAll('select').forEach(enhanceSelect); document.querySelectorAll('input[list]').forEach(enhanceCombo); };
  scan();
  new MutationObserver(() => { scan(); if (cur && cur.anchor.tagName === 'SELECT' && !menu.hidden) { /* options changed while open */ } }).observe(document.body, { childList: true, subtree: true });
})();
