// The "⋯" menu on clip cards: a small list styled like the dropdowns. rewinderMenu(button, [{ label, icon, run }]).
(() => {
  const menu = document.createElement('div');
  menu.className = 'ddmenu cardmenu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
  document.body.append(menu);
  let owner = null, y0 = 0;
  const ICON = d => `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

  function close(focusBack) {
    if (menu.hidden) return;
    menu.hidden = true;
    if (owner) { owner.setAttribute('aria-expanded', 'false'); owner.closest('.clip')?.classList.remove('menu-open'); if (focusBack) owner.focus(); }
    owner = null;
  }
  function open(btn, items) {
    if (owner === btn) { close(); return; }
    close();
    owner = btn; btn.setAttribute('aria-expanded', 'true'); btn.closest('.clip')?.classList.add('menu-open');
    menu.replaceChildren(...items.map(it => {
      const b = document.createElement('button');
      b.className = 'ddopt cmitem'; b.setAttribute('role', 'menuitem');
      b.innerHTML = ICON(it.icon); const s = document.createElement('span'); s.textContent = it.label; b.append(s);
      b.onclick = e => { e.stopPropagation(); close(); it.run(); };
      return b;
    }));
    menu.hidden = false; y0 = scrollY;
    const r = btn.getBoundingClientRect(), m = menu.getBoundingClientRect();
    let x = r.left, y = r.top - m.height - 6;
    if (y < 40) y = r.bottom + 6;
    x = Math.max(8, Math.min(x, innerWidth - m.width - 8));
    menu.style.left = x + 'px'; menu.style.top = y + 'px';
    menu.querySelector('button')?.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && e.target.closest('.morebtn') !== owner) close(); }, true);
  addEventListener('scroll', () => { if (Math.abs(scrollY - y0) > 40) close(); }, { passive: true });
  addEventListener('resize', () => close());
  document.addEventListener('rewinder-page', () => close());
  menu.addEventListener('keydown', e => {
    const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  });
  window.rewinderMenu = open;
  window.rewinderMenuIcon = ICON;
  window.rewinderMore = (label, items) => {   // the ⋯ button itself
    const b = document.createElement('button');
    b.className = 'sm ico morebtn first'; b.dataset.tip = 'More'; b.setAttribute('aria-label', 'More actions – ' + label);
    b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
    b.innerHTML = ICON('<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>');
    b.onclick = e => { e.stopPropagation(); open(b, typeof items === 'function' ? items() : items); };
    return b;
  };
})();
