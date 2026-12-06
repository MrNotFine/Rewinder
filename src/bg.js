// The soft background light, drawn once into a canvas with dithering (a tiny bit of noise before rounding
// to whole colour steps), so the gradient looks smooth instead of showing bands. Redrawn on resize and theme change.
(() => {
  const c = document.createElement('canvas');
  c.id = 'bgc'; c.setAttribute('aria-hidden', 'true');
  document.body.prepend(c);
  const ctx = c.getContext('2d', { alpha: false });

  const dark = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  };
  const rgb = v => { const m = /#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(v.trim()); return m ? [1, 2, 3].map(i => parseInt(m[i], 16)) : [17, 17, 19]; };

  let seed = 1;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  function draw() {
    const dpr = Math.min(devicePixelRatio || 1, 2), W = Math.max(1, Math.round(innerWidth * dpr)), H = Math.max(1, Math.round(innerHeight * dpr));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const base = rgb(getComputedStyle(document.documentElement).getPropertyValue('--bg') || '#111113');
    const d = dark();
    // lights: centre (fraction of width/height), radius (fraction of width), strength in colour steps (+ lighter, - darker).
    // Each one fades to nothing before the window's right edge, so the scrollbar strip matches the page colour.
    const lights = d
      ? [{ x: .2, y: .14, r: .72, a: 15 }, { x: .6, y: 1.02, r: .34, a: 6 }]
      : [{ x: .2, y: .1, r: .72, a: 10 }, { x: .64, y: 1.04, r: .32, a: -7 }];
    const img = ctx.createImageData(W, H), px = img.data;
    const L = lights.map(l => ({ cx: l.x * W, cy: l.y * H, r2: (l.r * W) ** 2, a: l.a }));
    seed = 12345;
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i += 4) {
        let add = 0;
        for (let k = 0; k < L.length; k++) {
          const l = L[k], dx = x - l.cx, dy = y - l.cy, t = (dx * dx + dy * dy) / l.r2;
          if (t < 1) { const f = 1 - t; add += l.a * f * f * f; }
        }
        const n = rnd() - rnd();   // triangular noise, one colour step wide
        px[i] = base[0] + add + n; px[i + 1] = base[1] + add + n; px[i + 2] = base[2] + add * 1.04 + n; px[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  let t = null;
  const later = (ms = 140) => { clearTimeout(t); t = setTimeout(() => requestAnimationFrame(draw), ms); };
  addEventListener('resize', () => later());
  new MutationObserver(() => later(0)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => later(0));
  draw();
})();
