// Click a trim time (Start 0:06.5 / End 0:29.6) to type an exact time. Accepts 1:23.4, 83.4 or 1:02:03.
// The typed time is put on the slider and the slider's own input handler applies its limits and redraws.
(() => {
  const PAIRS = { sOut: 's', eOut: 'e', edSOut: 'edS', edEOut: 'edE' };
  const parse = txt => {
    const parts = String(txt).trim().replace(',', '.').split(':');
    if (!parts.length || parts.length > 3 || parts.some(p => p === '' || isNaN(p))) return NaN;
    return parts.reduce((acc, p) => acc * 60 + parseFloat(p), 0);
  };
  function edit(b, range) {
    if (b.querySelector('input')) return;
    const before = b.textContent;
    const inp = document.createElement('input');
    inp.className = 'timeedit'; inp.value = before; inp.spellcheck = false;
    inp.setAttribute('aria-label', 'Type a time, for example 1:23.4');
    inp.style.width = Math.max(5, before.length + 1) + 'ch';
    b.replaceChildren(inp); inp.focus(); inp.select();
    let done = false;
    const finish = save => {
      if (done) return; done = true;
      const v = parse(inp.value);
      b.textContent = before;
      if (save && Number.isFinite(v)) {
        range.value = Math.min(+range.max || v, Math.max(+range.min || 0, v));
        range.dispatchEvent(new Event('input', { bubbles: true }));
        range.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
  }
  for (const [out, id] of Object.entries(PAIRS)) {
    const b = document.getElementById(out), range = document.getElementById(id);
    if (!b || !range) continue;
    b.classList.add('timeclick'); b.title = ''; b.tabIndex = 0; b.setAttribute('role', 'button');
    b.setAttribute('aria-label', 'Type an exact time');
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); edit(b, range); });
    b.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !b.querySelector('input')) { e.preventDefault(); edit(b, range); } });
  }
})();
