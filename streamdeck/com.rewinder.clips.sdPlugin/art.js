// Key pictures, drawn as SVG (144 x 144) so they stay sharp on every Stream Deck.
const ICONS = {
  save: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
  rec: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  micOff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7M4 4l16 16"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  star: '<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  logo: '<path d="M13.2 5.1A7.4 7.4 0 1 1 5.6 9.8" stroke-width="2.4"/><path d="M8.4 5.1 12.7 2.4v5.4z M9.4 12.6l2.9-2.1v4.2z M12.1 12.6l2.9-2.1v4.2z" fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  warn: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5M12 17.4v.1"/>'
};
const C = { bg: '#18181b', bg2: '#232327', ink: '#ededef', mut: '#9a9aa2', red: '#ff5a5f', green: '#4ade80', gold: '#f3b93f', dim: '#5c5c63' };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// icon: name from ICONS; top: small caption; big: large text instead of an icon; color: icon/accent colour; ring: 0..1 progress ring
function key({ icon, label = '', sub = '', big = '', color = C.ink, bg = C.bg, dot = '', ring = null, fill = false } = {}) {
  const parts = [`<rect width="144" height="144" fill="${bg}"/>`, `<rect x="0.5" y="0.5" width="143" height="143" fill="none" stroke="#ffffff" stroke-opacity=".06"/>`];
  if (ring != null) {
    const r = 46, cx = 72, cy = 60, len = 2 * Math.PI * r;
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${C.bg2}" stroke-width="7"/>`,
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(len * Math.max(0, Math.min(1, ring))).toFixed(1)} ${len.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>`);
  }
  if (big) parts.push(`<text x="72" y="${sub ? 72 : 78}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="${big.length > 4 ? 34 : 42}" fill="${color}">${esc(big)}</text>`);
  else if (icon) parts.push(`<g transform="translate(40 ${label ? 26 : 40}) scale(2.67)" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" color="${color}">${ICONS[icon]}</g>`);
  if (dot) parts.push(`<circle cx="120" cy="24" r="9" fill="${dot}"/>`);
  if (sub) parts.push(`<text x="72" y="${big ? 100 : 112}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="17" fill="${C.mut}">${esc(sub)}</text>`);
  if (label) parts.push(`<text x="72" y="${sub && !big ? 132 : 126}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="19" letter-spacing=".5" fill="${C.ink}">${esc(label)}</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">${parts.join('')}</svg>`;
  return 'data:image/svg+xml;charset=utf8,' + encodeURIComponent(svg);
}

module.exports = { key, C, ICONS };
