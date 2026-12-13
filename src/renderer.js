const $ = i => document.getElementById(i), api = window.rewinder, P = window.Plan;
const MAXFILES = 200;
let skipNote = '', items = [], target = 8, busy = false, stop = false, outDir = null, nextId = 1, previewId = null, lastOut = null;

const t = s => Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0');
const mb = n => n.toFixed(n < 10 ? 1 : 0) + ' MB';
const first = s => String(s || '').split('\n')[0];

/* ---------- settings ---------- */
const BOX = ['mute', 'hq', 'fps30', 'tonemap', 'mix', 'ding', 'auto'];
function save() {
  try {
    localStorage.setItem('rewinder.settings', JSON.stringify({
      target, custom: $('custom').value, fmt: $('fmt').value, maxres: $('maxres').value,
      ...Object.fromEntries(BOX.filter(k => k !== 'mute').map(k => [k, $(k).checked]))
    }));
  } catch {}
}
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem('rewinder.settings') || '{}');
    if (s.target >= 1 && s.target <= 4000) target = s.target;
    if (s.custom) $('custom').value = s.custom;
    if (P.FORMATS[s.fmt]) $('fmt').value = s.fmt;
    if (['0', '1080', '720', '480', '360'].includes(s.maxres)) $('maxres').value = s.maxres;
    for (const k of BOX) if (k !== 'mute' && typeof s[k] === 'boolean') $(k).checked = s[k];
    const d = localStorage.getItem('dir'); if (d) setDir(d);
  } catch {}
}

/* ---------- setup ---------- */
[8, 10, 20, 25, 50, 100].forEach(n => {
  const b = document.createElement('button');
  b.textContent = n + ' MB'; b.dataset.n = n;
  b.onclick = () => { $('custom').value = ''; target = n; settingsChanged(); };
  $('chips').append(b);
});
for (const [k, f] of Object.entries(P.FORMATS)) {
  const o = document.createElement('option'); o.value = k; o.textContent = f.label; $('fmt').append(o);
}
const NOTES = {
  mp4: 'The safe choice. Plays on almost anything.',
  hevc: 'Looks better at small sizes, but older players and some chat apps cannot play H.265.',
  webm: 'Plays in browsers, Discord and most modern players.',
  gif: 'An animated picture with no sound. Plays anywhere images do; best for short moments of a few seconds.',
  mp3: 'Saves only the sound.'
};

/* ---------- adding files ---------- */
async function addFiles(paths) {
  if (busy || !paths || !paths.length) return;
  const files = (await api.expand(paths)).filter(p => !items.some(i => i.info.path === p));
  if (!files.length) { skipNote = 'No new video or audio files found there.'; refresh(); return; }
  const skipped = [];
  let n = 0;
  for (const f of files) {
    if (items.length >= MAXFILES) { skipped.push(`Only ${MAXFILES} files at a time.`); break; }
    skipNote = ''; $('fitText').textContent = `Reading file ${++n} of ${files.length}…`;
    const info = await api.probe(f);
    if (info.error) { skipped.push(`${f.split(/[\\/]/).pop()}: ${first(info.error)}`); continue; }
    const it = { id: nextId++, info, status: 'wait', pct: 0, marks: [] };
    items.push(it);
    api.clipMeta(f).then(m => { it.marks = (m && m.marks) || []; refresh(); }).catch(() => {});
    refresh();
  }
  if (skipped.length) {
    const uniq = [...new Set(skipped)];
    skipNote = skipped.length > 3 && items.length
      ? `${skipped.length} files were ignored because they are not video or audio.`
      : 'Skipped: ' + uniq.slice(0, 3).join(' · ');
  }
  refresh();
}
function removeItem(id) { if (!busy) { items = items.filter(i => i.id !== id); refresh(); } }

/* ---------- planning ---------- */
const single = () => items.length === 1 ? items[0] : null;
function range() {
  const it = single(); if (!it) return [0, 0];
  const a = +$('s').value; let z = +$('e').value;
  if (it.info.dur - z < 0.1) z = it.info.dur; // slider steps can stop just short of the end
  return [a, z];
}
const fmtNow = () => $('fmt').value;
const useMute = i => fmtNow() === 'gif' || ($('mute').checked && (i.info.hasVideo && fmtNow() !== 'mp3'));
function planFor(it) {
  const i = it.info, [a, z] = single() ? range() : [0, i.dur], len = Math.max(z - a, 0.1);
  const p = P.plan({
    format: fmtNow(), targetMB: target, length: len, hasVideo: i.hasVideo, hasAudio: i.audioTracks > 0 && !useMute(it),
    sourceKbps: i.bytes * 8 / 1000 / i.dur, maxShort: +$('maxres').value, sourceWidth: Math.max(i.width || 0, i.height || 0)
  });
  // A GIF's size has nothing to do with the source file's size: estimate it from picture size x frame rate.
  const size = p.gif ? P.gifBytes(Math.min(640, Math.max(i.width || 0, i.height || 0) || 640), 15, len) / 1e6 : i.bytes / 1e6 * len / i.dur;
  return { p, len, size };
}
// Changing any setting invalidates earlier results so "Run again" works as expected.
function settingsChanged() {
  if (!busy) for (const it of items) if (it.status === 'ok' || it.status === 'err') it.status = 'wait';
  skipNote = ''; save(); refresh();
}

/* ---------- drawing ---------- */
function renderPreview() {
  const it = single();
  const want = it ? it.id : null;
  if (want === previewId) return;
  previewId = want; $('preview').replaceChildren();
  if (!it) return;
  const el = document.createElement(it.info.hasVideo ? 'video' : 'audio');
  el.controls = true; el.muted = $('mute').checked && it.info.hasVideo;
  const fail = () => {
    const d = document.createElement('div'); d.className = 'demo';
    d.textContent = 'No preview for this format. It can still be compressed.';
    $('preview').replaceChildren(d);
  };
  el.onerror = fail;
  el.onloadedmetadata = () => { if (it.info.hasVideo && !el.videoWidth) fail(); };
  el.src = it.info.url; $('preview').replaceChildren(el);
  for (const k of ['s', 'e']) $(k).max = it.info.dur;
  $('s').value = 0; $('e').value = it.info.dur;
}
function renderQueue() {
  const ul = $('queue'); ul.replaceChildren();
  for (const it of items) {
    const li = document.createElement('li');
    li.className = it.status === 'err' ? 'err' : it.status === 'ok' ? 'ok' : '';
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = it.info.name;
    const st = document.createElement('span'); st.className = 'st';
    const i = it.info, orig = mb(i.bytes / 1e6);
    if (it.status === 'ok') st.textContent = it.same ? 'Already under the limit, copied unchanged' : `Saved ${(it.bytes / 1e6).toFixed(2)} MB (was ${orig})`;
    else if (it.status === 'err') st.textContent = first(it.msg);
    else if (it.status === 'run') st.textContent = `Working… ${Math.floor(it.pct)}%`;
    else {
      const bits = [orig, t(i.dur), i.hasVideo ? (i.height ? i.height + 'p' : 'video') : 'audio'];
      if (i.hdr) bits.push('HDR');
      if (i.audioTracks > 1) bits.push(i.audioTracks + ' audio tracks');
      if (!planFor(it).p.ok) bits.push('too long for this size');
      st.textContent = bits.join(' · ');
    }
    const act = document.createElement('span'); act.className = 'act';
    if (it.status === 'ok') {
      const b = document.createElement('button'); b.className = 'sm'; b.textContent = 'Show';
      b.setAttribute('aria-label', 'Show ' + it.info.name + ' result in its folder');
      b.onclick = () => api.reveal(it.out); act.append(b);
    }
    if (i.audioTracks > 0 && it.status !== 'run' && !busy) {
      const ed = document.createElement('button'); ed.className = 'sm edaud';
      ed.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg><span>Edit audio</span>';
      ed.title = i.audioTracks > 1 ? 'Change the volume of each audio track' : 'Change the volume of the sound';
      ed.setAttribute('aria-label', 'Edit audio of ' + i.name);
      ed.onclick = () => document.dispatchEvent(new CustomEvent('rewinder-edit', { detail: { path: i.path, name: i.name.replace(/\.[^.]+$/, ''), from: 'compress' } }));
      act.append(ed);
    }
    const x = document.createElement('button'); x.className = 'sm'; x.textContent = '✕';
    x.setAttribute('aria-label', 'Remove ' + it.info.name); x.disabled = busy; x.onclick = () => removeItem(it.id);
    act.append(x);
    li.append(nm, st, act); ul.append(li);
  }
}
function refresh() {
  const has = items.length > 0, one = single();
  $('drop').hidden = has; $('loaded').hidden = !has; $('trim').hidden = !one;
  renderPreview(); renderQueue();
  const allAudio = has && items.every(i => !i.info.hasVideo);
  const anyVideo = items.some(i => i.info.hasVideo);
  $('fmt').disabled = busy || allAudio;
  $('fmtNote').textContent = allAudio ? 'Audio files are always saved as MP3.' : NOTES[fmtNow()];
  const gif = fmtNow() === 'gif';
  // Rows that do not apply to the chosen format stay in place, greyed out, so switching formats never moves the
  // rest of the page. Rows are only removed for things the files themselves decide (no video, no extra tracks, no HDR).
  const mp3 = fmtNow() === 'mp3';
  const na = (id, hide, off, why) => { const r = $(id); r.hidden = hide; r.classList.toggle('na', !!off); r.querySelectorAll('input,select').forEach(x => { x.disabled = !!off; }); if (off) r.dataset.ttl = why; else delete r.dataset.ttl; };
  na('rowMute', !anyVideo, mp3 || gif, gif ? 'GIFs have no sound' : 'MP3 is sound only');
  na('rowFps', !anyVideo, mp3 || gif, gif ? 'GIFs pick their own frame rate' : 'MP3 is sound only');
  na('rowRes', has && !anyVideo, mp3, 'MP3 is sound only');
  na('rowMix', !items.some(i => i.info.audioTracks > 1), gif, 'GIFs have no sound');
  na('rowTone', !items.some(i => i.info.hdr), mp3, 'MP3 is sound only');
  document.querySelectorAll('#chips button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.n === target && !$('custom').value));
  const valid = target >= 1 && target <= 4000;
  $('stats').hidden = !(has && valid);
  const plans = items.map(planFor), anyOk = plans.some(x => x.p.ok);
  const ready = has && valid && anyOk;
  $('go').disabled = !ready || busy;
  const waiting = items.filter(i => i.status !== 'ok').length;
  $('go').textContent = busy ? 'Working…' : !has ? 'Add files first' : !valid ? 'Choose 1–4000 MB'
    : !anyOk ? 'Trim the clip or raise the size'
    : !waiting ? 'Run again'
    : items.length > 1 ? `Fit ${waiting} file${waiting > 1 ? 's' : ''} under ${target} MB` : `Fit it under ${target} MB`;
  if (!has) { $('fit').style.width = 0; $('fitText').textContent = skipNote || 'Add files to see how they fit.'; return; }
  if (one) { const [a, z] = range(); $('sOut').textContent = t(a); $('eOut').textContent = t(z); $('tLen').textContent = t(z - a); if (dualC) dualC.draw(); window.rewinderTicks($('tDual').querySelector('.dtrack'), one.marks, one.info.dur); }
  if (!valid) { $('fitText').textContent = 'Custom size must be from 1 to 4000 MB.'; $('fit').style.width = 0; return; }
  const sizes = plans.map(x => x.size), big = Math.max(...sizes), sum = sizes.reduce((a, b) => a + b, 0);
  $('fit').style.width = Math.min(100, target / big * 100) + '%';
  $('fitText').textContent = skipNote || (items.length > 1
    ? `${items.length} files · ${mb(sum)} in total → each under ${target} MB`
    : big <= target ? `This selection is already about ${mb(big)}, so it fits.` : `About ${mb(big)} → under ${target} MB (${Math.round((1 - target / big) * 100)}% smaller)`);
  // Worst case in the queue decides the quality label.
  const pool = plans.some(x => !x.p.audioOnly) ? plans.filter(x => !x.p.audioOnly) : plans;
  const worst = pool.reduce((m, x) => (x.p.eff < m.p.eff ? x : m), pool[0]);
  const [q, c] = P.quality(worst.p);
  const everyFits = plans.every(x => x.size <= target);
  $('q').textContent = everyFits ? 'Close to original' : q; $('q').style.color = `var(--${everyFits ? 'good' : c})`;
  $('brL').textContent = worst.p.gif ? 'Frame rate' : worst.p.audioOnly ? 'Audio bitrate' : 'Video bitrate';
  const kbps = worst.p.audioOnly ? worst.p.audio : worst.p.video;
  $('br').textContent = !worst.p.ok ? 'Too long for this size' : worst.p.gif ? worst.p.fps + ' fps' : kbps.toLocaleString('en') + ' kbps';
  if (worst.p.gif) { $('q').textContent = q; $('q').style.color = `var(--${c})`; }
  const vids = items.filter(i => i.info.hasVideo);
  document.querySelector('#rowResStat').firstChild.textContent = fmtNow() === 'gif' ? 'GIF size' : 'Suggested resolution';
  $('rowResStat').hidden = !vids.length;
  $('rowResStat').classList.toggle('na', fmtNow() === 'mp3');
  if (vids.length && fmtNow() === 'mp3') $('res').textContent = 'No picture';
  else if (vids.length) {
    const res = Math.min(...items.filter(i => i.info.hasVideo).map(i => {
      const p = planFor(i).p, short = Math.min(i.info.width, i.info.height);
      return short ? (p.shortSide ? Math.min(p.shortSide, short) : short) : (p.shortSide || 0);
    }));
    $('res').textContent = res ? res + 'p' : 'Original';
    if (worst.p.gif) { const w = Math.min(...vids.map(i => { const g = planFor(i).p; return Math.min(g.width, Math.max(i.info.width || 0, i.info.height || 0) || g.width); })); $('res').textContent = w + ' px wide'; }
  }
}

/* ---------- running ---------- */
function lock(on) {
  busy = on;
  document.querySelectorAll('main input, main button, aside input, aside select, #chips button').forEach(x => { if (x.id !== 'cancel') x.disabled = on; });
}
let cur = null, doneCount = 0, runStart = 0;
const eta = f => {
  if (f < 0.03) return '';
  const s = (Date.now() - runStart) * (1 - f) / f / 1000;
  return s < 5 ? ' · almost done' : s < 90 ? ` · about ${Math.round(s)} s left` : ` · about ${Math.round(s / 60)} min left`;
};
api.onProgress(p => {
  if (!cur) return;
  cur.pct = p.percent;
  const f = (doneCount + p.percent / 100) / Math.max(1, runTotal);
  $('prog').style.width = (f * 100) + '%';
  $('status').textContent = `${runTotal > 1 ? `File ${doneCount + 1} of ${runTotal} · ` : ''}${p.text} · ${Math.floor(p.percent)}%${eta(f)}`;
  const row = $('queue').children[items.indexOf(cur)];
  if (row) row.querySelector('.st').textContent = `Working… ${Math.floor(p.percent)}%`;
});
let runTotal = 0;
$('cancel').onclick = () => { stop = true; api.cancel(); };
$('go').onclick = async () => {
  if (busy) return;
  if (items.every(i => i.status === 'ok')) items.forEach(i => { i.status = 'wait'; });
  const todo = items.filter(i => i.status !== 'ok' && planFor(i).p.ok || i.status !== 'ok' && items.length === 1);
  const skippedBig = items.filter(i => i.status !== 'ok' && !todo.includes(i));
  skippedBig.forEach(i => { i.status = 'err'; i.msg = 'Too long for that size. Trim it or pick a larger size.'; });
  lock(true); stop = false; doneCount = 0; runTotal = todo.length; runStart = Date.now();
  let okN = 0, failN = 0;
  $('job').hidden = false; $('cancel').hidden = false; $('reveal').hidden = true; $('prog').style.width = 0; $('status').textContent = 'Starting…';
  showJob();
  refresh();
  for (const it of todo) {
    if (stop) break;
    cur = it; it.status = 'run'; it.pct = 0; renderQueue();
    const [start, end] = single() ? range() : [0, it.info.dur];
    const r = await api.compress({
      input: it.info.path, targetMB: target, start, end, outDir, format: fmtNow(), maxShort: +$('maxres').value,
      mute: useMute(it), extraQuality: $('hq').checked, fps30: $('fps30').checked, tonemap: $('tonemap').checked, mixAudio: $('mix').checked
    });
    cur = null;
    if (r.cancelled) { it.status = 'wait'; break; }
    if (r.error) { it.status = 'err'; it.msg = r.error; failN++; }
    else { it.status = 'ok'; it.out = r.output; it.bytes = r.bytes; it.same = !!r.unchanged; lastOut = r.output; okN++; }
    doneCount++;
    renderQueue();
  }
  cur = null; lock(false); refresh();
  $('job').hidden = false; $('cancel').hidden = true;
  if (stop) { $('prog').style.width = 0; $('status').textContent = okN ? `Stopped. ${okN} saved before you cancelled.` : 'Cancelled.'; $('reveal').hidden = !okN; return; }
  $('prog').style.width = '100%';
  const last = items.filter(i => i.status === 'ok').pop();
  if (todo.length === 1 && okN) { $('status').textContent = `Done · ${(last.bytes / 1e6).toFixed(2)} MB · ${last.out.split(/[\\/]/).pop()}`; $('status').dataset.ttl = last.out; }
  else $('status').textContent = `Done: ${okN} saved${failN + skippedBig.length ? `, ${failN + skippedBig.length} failed (see the list)` : ''}.` + (last ? `\nLast file: ${last.out}` : '');
  $('reveal').hidden = !last;
  showJob();
  if (okN) { if ($('ding').checked) beep(); if ($('auto').checked) api.reveal(last.out); api.flash(); }
  refresh();
};
$('reveal').onclick = () => { const last = items.filter(i => i.status === 'ok').pop(); if (last) api.reveal(last.out); };
// keep the progress and the result on screen
function showJob() { requestAnimationFrame(() => $('job').closest('.card').scrollIntoView({ block: 'nearest', behavior: 'smooth' })); }
const doneSnd = new Audio('assets/done-sound.wav'); doneSnd.preload = 'auto'; doneSnd.volume = 0.8;
function beep() { try { doneSnd.currentTime = 0; doneSnd.play().catch(() => {}); } catch {} }

/* ---------- controls ---------- */
var dualC = window.rewinderDual($('tDual'), $('s'), $('e'), $('tFill'));
$('s').oninput = () => { if (+$('s').value > +$('e').value - 1) $('s').value = Math.max(0, $('e').value - 1); seek('s'); settingsChanged(); };
$('e').oninput = () => { if (+$('e').value < +$('s').value + 1) $('e').value = +$('s').value + 1; seek('e'); settingsChanged(); };
function seek(i) { const v = document.querySelector('#preview video, #preview audio'); if (v) v.currentTime = +$(i).value; }
$('custom').oninput = () => { target = $('custom').value ? +$('custom').value : 8; settingsChanged(); };
$('mute').onchange = () => { const v = document.querySelector('#preview video'); if (v) v.muted = $('mute').checked; settingsChanged(); };
for (const k of ['hq', 'fps30', 'tonemap', 'mix', 'ding', 'auto']) $(k).onchange = settingsChanged;
$('fmt').onchange = $('maxres').onchange = settingsChanged;

$('browse').onclick = $('addMore').onclick = async () => addFiles(await api.pick());
$('browseDir').onclick = $('addDir').onclick = async () => addFiles(await api.pickFolder());
$('clearAll').onclick = () => { if (!busy) { items = []; lastOut = null; skipNote = ''; $('job').hidden = true; refresh(); } };
api.onAddFiles(files => addFiles(files));
document.addEventListener('rewinder-add', e => addFiles(e.detail));
// "Make a GIF" from the editor: pick the GIF format once the file is in
document.addEventListener('rewinder-compress-fmt', e => { if (P.FORMATS[e.detail]) { $('fmt').value = e.detail; $('fmt').dispatchEvent(new Event('change', { bubbles: true })); } });
document.addEventListener('rewinder-swap', async e => {
  if (busy) return;
  const { from, to } = e.detail || {};
  items = items.filter(i => i.info.path !== from); previewId = null; refresh();
  await addFiles([to]);
});
for (const n of ['dragenter', 'dragover', 'dragleave', 'drop']) addEventListener(n, e => {
  e.preventDefault();
  $('inputCard').classList.toggle('over', (n === 'dragenter' || n === 'dragover') && !busy);
  if (n === 'drop' && !busy) addFiles([...e.dataTransfer.files].map(f => api.pathFor(f)).filter(Boolean));
});
addEventListener('paste', e => { if (!busy) addFiles([...e.clipboardData.files].map(f => api.pathFor(f)).filter(Boolean)); });

$('dirPick').onclick = async () => { const d = await api.folder(); if (d) setDir(d); };
$('dirReset').onclick = () => setDir(null);
function setDir(d) {
  outDir = d; $('dir').textContent = d || 'Same folder as the original'; $('dirReset').hidden = !d;
  try { d ? localStorage.setItem('dir', d) : localStorage.removeItem('dir'); } catch {}
}
$('theme').onclick = () => window.rewinderTheme.toggle();
// Settings → Theme: one swatch button per theme; picking one applies it at once and is remembered.
(() => {
  const box = $('themeList'), T = window.rewinderTheme;
  for (const [id, label, , [a, b, c]] of T.list) {
    const btn = document.createElement('button'); btn.type = 'button'; btn.dataset.tid = id;
    const sw = document.createElement('i'); sw.style.cssText = `--a:${a};--b:${b};--c:${c}`;
    btn.append(sw, document.createTextNode(label)); btn.onclick = () => T.set(id); box.append(btn);
  }
  const mark = () => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tid === T.get())));
  document.addEventListener('rewinder-theme', mark); mark();
})();
restore(); refresh();
document.querySelectorAll('.qinfo').forEach(q => q.addEventListener('click', e => e.preventDefault())); // the info dot sits inside the switch's label
// short windows: start with "More options" folded so the preview keeps its room
try { if (innerHeight < 800) { const d = document.querySelector('#page-compress details.card'); if (d) d.open = false; } } catch {}
