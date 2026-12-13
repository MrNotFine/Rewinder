// One trim bar with a start and an end handle, built from two stacked <input type=range> so keyboard use,
// typed times (timeedit.js) and the existing input/change handlers keep working.
// The handle nearest the pointer is put on top, so either can be grabbed even when they touch; pressing the
// bar itself moves the nearest handle there and keeps dragging it. draw() repaints the filled part.
window.rewinderDual = (dual, S, E, fill) => {
  const at = x => { const r = dual.getBoundingClientRect(), max = +E.max || 1; return Math.max(0, Math.min(max, (x - r.left - 9) / Math.max(1, r.width - 18) * max)); };
  const nearest = x => { const v = at(x); return v <= +E.value && Math.abs(v - +S.value) <= Math.abs(v - +E.value) ? S : E; };
  dual.addEventListener('pointermove', e => { if (e.buttons) return; const n = nearest(e.clientX); S.classList.toggle('top', n === S); E.classList.toggle('top', n === E); });
  dual.addEventListener('pointerdown', e => {
    if (e.target === S || e.target === E) return;
    e.preventDefault();
    const n = nearest(e.clientX);
    const go = x => { n.value = at(x).toFixed(1); n.dispatchEvent(new Event('input', { bubbles: true })); };
    go(e.clientX); n.focus();
    dual.setPointerCapture(e.pointerId);
    const mv = ev => go(ev.clientX);
    const up = () => { dual.removeEventListener('pointermove', mv); dual.removeEventListener('pointerup', up); dual.removeEventListener('pointercancel', up); n.dispatchEvent(new Event('change', { bubbles: true })); };
    dual.addEventListener('pointermove', mv); dual.addEventListener('pointerup', up); dual.addEventListener('pointercancel', up);
  });
  const draw = () => {
    const max = +E.max || 1, a = +S.value, z = +E.value;
    fill.style.left = (a / max * 100) + '%'; fill.style.width = (Math.max(0, z - a) / max * 100) + '%';
  };
  S.addEventListener('input', draw); E.addEventListener('input', draw);
  return { draw };
};

// Green ticks for marked moments. ticks(el, marks, dur) puts them inside `el` (positioned by %), replacing old ones.
// scrubMarks(marks, dur) returns a strip for the bottom of a hover preview.
window.rewinderTicks = (el, marks, dur) => {
  if (!el) return;
  el.querySelectorAll(':scope > .mtick').forEach(t => t.remove());
  if (!dur || !Array.isArray(marks)) return;
  for (const s of marks) {
    if (!(s > 0 && s < dur)) continue;
    const t = document.createElement('i'); t.className = 'mtick'; t.style.left = (s / dur * 100) + '%';
    t.dataset.ttl = 'Marked moment'; el.append(t);
  }
};
window.rewinderScrubMarks = (marks, dur) => {
  if (!dur || !Array.isArray(marks) || !marks.length) return null;
  const s = document.createElement('span'); s.className = 'scrubmarks'; window.rewinderTicks(s, marks, dur); return s;
};
