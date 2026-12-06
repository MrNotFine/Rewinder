// The page's scroll bar, drawn over the page instead of taking a strip of its own. Pages keep their full width
// (backgrounds reach the window edge, nothing shifts when a scroll bar appears) and the bar starts below the title bar.
// While the page scrolls, hover effects on clip cards are paused so scrolling stays smooth.
(() => {
  const bar = document.createElement('div'), thumb = document.createElement('div');
  bar.id = 'oscroll'; thumb.className = 'thumb'; bar.append(thumb); bar.setAttribute('aria-hidden', 'true');
  document.body.append(bar);
  const root = document.scrollingElement || document.documentElement;
  const GAP = 6, MIN = 40;
  let raf = 0, idle = 0, drag = null;

  const top = () => parseFloat(getComputedStyle(document.body).paddingTop) || 0;   // the title bar height
  function draw() {
    raf = 0;
    const vh = innerHeight, sh = root.scrollHeight, max = sh - vh;
    if (max <= 1) { bar.hidden = true; return; }
    bar.hidden = false;
    const t0 = top() + GAP, track = vh - t0 - GAP;
    bar.style.top = t0 + 'px'; bar.style.height = track + 'px';
    const inner = track - 4, h = Math.max(MIN, inner * vh / sh), y = 2 + (inner - h) * (root.scrollTop / max);
    thumb.style.height = h + 'px'; thumb.style.transform = `translateY(${y}px)`;
  }
  const later = () => { if (!raf) raf = requestAnimationFrame(draw); };

  addEventListener('scroll', () => {
    later();
    document.body.classList.add('is-scrolling');
    clearTimeout(idle); idle = setTimeout(() => document.body.classList.remove('is-scrolling'), 180);
  }, { passive: true });
  addEventListener('resize', later);
  new ResizeObserver(later).observe(document.body);
  document.addEventListener('rewinder-page', () => setTimeout(later, 30));

  thumb.addEventListener('pointerdown', e => {
    e.preventDefault(); thumb.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, s: root.scrollTop }; bar.classList.add('drag');
  });
  thumb.addEventListener('pointermove', e => {
    if (!drag) return;
    const vh = innerHeight, sh = root.scrollHeight, inner = vh - top() - GAP * 2 - 4, h = Math.max(MIN, inner * vh / sh);
    root.scrollTop = drag.s + (e.clientY - drag.y) * (sh - vh) / Math.max(1, inner - h);
  });
  const end = () => { drag = null; bar.classList.remove('drag'); };
  thumb.addEventListener('pointerup', end); thumb.addEventListener('pointercancel', end);
  // clicking the empty part of the bar jumps a page up or down
  bar.addEventListener('pointerdown', e => {
    if (e.target !== bar) return;
    const r = thumb.getBoundingClientRect();
    root.scrollBy({ top: (e.clientY < r.top ? -1 : 1) * innerHeight * 0.9, behavior: 'smooth' });
  });
  draw();
})();
