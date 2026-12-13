// The soft background light, drawn once into a canvas with dithering (a tiny bit of noise before rounding
// to whole colour steps), so the gradient looks smooth instead of showing bands. Redrawn on resize and theme change.
// Themes. Runs first thing in <body>, so the chosen theme is in place before anything is drawn (no flash).
// "system" follows Windows; light/dark are the built-in grays; the rest are palettes layered on dark or light.
(() => {
  const LIST = [
    ['system', 'Match Windows', null, ['#f2f2f8', '#111112', '#7a7a80']],
    ['light', 'Light', 'light', ['#f2f2f8', '#ffffff', '#272729']],
    ['dark', 'Dark', 'dark', ['#111112', '#1a1a1c', '#e4e4ea']],
    ['midnight', 'Midnight', 'dark', ['#0c1016', '#131a23', '#7fb2ff']],
    ['ember', 'Ember', 'dark', ['#120f0d', '#1b1714', '#ff9a5a']],
    ['moss', 'Moss', 'dark', ['#0e1210', '#151b17', '#7ee0a1']],
    ['violet', 'Violet', 'dark', ['#110f16', '#19161f', '#b79cff']],
    ['oled', 'OLED black', 'dark', ['#000000', '#0a0a0b', '#f0f0f4']],
    ['sand', 'Sand', 'light', ['#f4efe7', '#fffcf7', '#2b241d']]
  ];
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
  const find = n => LIST.find(t => t[0] === n) || LIST[0];
  const sysDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
  function apply(name) {
    const t = find(name), r = document.documentElement;
    if (!t[2]) delete r.dataset.theme; else r.dataset.theme = t[2];
    if (t[2] && t[0] !== t[2]) r.dataset.palette = t[0]; else delete r.dataset.palette;
  }
  const api = {
    list: LIST,
    get: () => find(ls('theme') || 'system')[0],
    isDark: () => { const t = find(api.get()); return t[2] ? t[2] === 'dark' : sysDark(); },
    set(name) {
      const t = find(name); ls('theme', t[0]); apply(t[0]);
      if (t[2] === 'dark') ls('themeDark', t[0]); else if (t[2] === 'light') ls('themeLight', t[0]);
      document.dispatchEvent(new CustomEvent('rewinder-theme', { detail: t[0] }));
    },
    // The sidebar/mini button: flip between the last light and the last dark theme you used.
    toggle() { api.set(api.isDark() ? (ls('themeLight') || 'light') : (ls('themeDark') || 'dark')); }
  };
  window.rewinderTheme = api;
  apply(api.get());
})();

(() => {
  // The picture is drawn on a canvas that is never shown, then used as a plain background image. A visible
  // canvas loses its pixels when the graphics driver resets (e.g. when another window such as the desktop
  // widget opens), which left the background black; an image does not.
  const holder = document.createElement('div');
  holder.id = 'bgc'; holder.setAttribute('aria-hidden', 'true');
  document.body.prepend(holder);
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', { alpha: false });
  let url = '';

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
    // a theme can tint the light (--glow); the brightest channel keeps full strength
    const g = rgb(getComputedStyle(document.documentElement).getPropertyValue('--glow') || ''), tint = /#/.test(getComputedStyle(document.documentElement).getPropertyValue('--glow'))
      ? g.map(v => 0.35 + 0.65 * v / Math.max(1, ...g)) : [1, 1, 1.04];
    const boost = tint[0] === 1 && tint[2] === 1.04 ? 1 : 1.5;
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
        const b = add * boost;
        px[i] = base[0] + b * tint[0] + n; px[i + 1] = base[1] + b * tint[1] + n; px[i + 2] = base[2] + b * tint[2] + n; px[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    c.toBlob(b => {
      if (!b) return;
      const u = URL.createObjectURL(b), old = url; url = u;
      holder.style.backgroundImage = `url("${u}")`;
      if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
    }, 'image/png');
  }

  let t = null;
  const later = (ms = 140) => { clearTimeout(t); t = setTimeout(() => requestAnimationFrame(draw), ms); };
  addEventListener('resize', () => later());
  new MutationObserver(() => later(0)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => later(0));
  c.addEventListener('contextrestored', () => later(0));
  draw();
})();
