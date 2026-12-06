// Rewinder Stream Deck plugin.
// The Stream Deck app starts this with: -port <n> -pluginUUID <id> -registerEvent <name> -info <json>
// It talks to Rewinder through Rewinder's local API (127.0.0.1, key from %LOCALAPPDATA%\Rewinder\streamdeck.json).
const fs = require('fs');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const { key, C } = require('./art');

const arg = n => { const i = process.argv.indexOf('-' + n); return i > -1 ? process.argv[i + 1] : ''; };
const PREFIX = 'com.rewinder.clips.';
const A = { save: PREFIX + 'save', buffer: PREFIX + 'buffer', mic: PREFIX + 'mic', length: PREFIX + 'length', fav: PREFIX + 'fav', copy: PREFIX + 'copy', edit: PREFIX + 'edit', open: PREFIX + 'open' };
const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 300, 600];
const POLL_MS = 1500;
const short = s => s >= 60 ? (s % 60 ? `${Math.floor(s / 60)}m${s % 60}s` : `${s / 60}m`) : `${s}s`;
const fmtLen = s => s >= 60 ? (s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s / 60} min`) : `${s} s`;

/* ---------- Rewinder's local API ---------- */
const CONN = process.env.REWINDER_SD_FILE || path.join(process.env.LOCALAPPDATA || process.env.HOME || '', 'Rewinder', 'streamdeck.json');
let conn = null;
const readConn = () => { try { const j = JSON.parse(fs.readFileSync(CONN, 'utf8')); return j.port && j.key ? j : null; } catch { return null; } };
function call(method, route, timeout = 4000) {
  return new Promise(resolve => {
    conn = conn || readConn();
    if (!conn) return resolve({ ok: false, offline: true });
    const req = http.request({ host: '127.0.0.1', port: conn.port, path: route, method, headers: { 'X-Rewinder-Key': conn.key }, timeout }, res => {
      let body = ''; res.setEncoding('utf8');
      res.on('data', d => { body += d; });
      res.on('end', () => {
        if (res.statusCode === 401) conn = null;   // a new key: read the file again next time
        try { resolve(JSON.parse(body)); } catch { resolve({ ok: false }); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => { conn = null; resolve({ ok: false, offline: true }); });
    req.end();
  });
}

/* ---------- Stream Deck connection ---------- */
const ws = new WebSocket(`ws://127.0.0.1:${arg('port')}`);
const sd = (event, context, payload) => { if (ws.readyState === 1) ws.send(JSON.stringify(payload === undefined ? { event, context } : { event, context, payload })); };
const ctxs = new Map();   // context -> { action, settings, controller, drawn, flash }
let status = null;        // last /status answer (null: Rewinder not running)

function setImage(c, img) { const k = ctxs.get(c); if (!k || k.drawn === img) return; k.drawn = img; sd('setImage', c, { image: img, target: 0 }); }
function setFeedback(c, payload) { const k = ctxs.get(c); const j = JSON.stringify(payload); if (!k || k.fb === j) return; k.fb = j; sd('setFeedback', c, payload); }
function flash(c, img, ms = 1200) { const k = ctxs.get(c); if (!k) return; clearTimeout(k.flashT); k.flash = true; k.drawn = null; setImage(c, img); k.flashT = setTimeout(() => { k.flash = false; draw(c); }, ms); }

function draw(c) {
  const k = ctxs.get(c); if (!k || k.flash) return;
  const st = status, off = !st;
  const offline = key({ icon: 'logo', label: 'REWINDER', sub: 'not open', color: C.dim });
  switch (k.action) {
    case A.save: {
      const want = Number(k.settings.seconds) || 0, len = want || (st ? st.seconds : 30);
      if (off) return setImage(c, offline);
      if (!st.running) return setImage(c, key({ icon: 'save', label: 'BUFFER OFF', sub: fmtLen(len), color: C.dim }));
      return setImage(c, key({ icon: 'save', label: st.saving ? 'SAVING…' : 'SAVE ' + short(len), color: C.ink }));
    }
    case A.buffer: {
      if (off) return setImage(c, offline);
      if (st.starting) return setImage(c, key({ icon: 'rec', label: 'STARTING', color: C.mut }));
      if (!st.running) return setImage(c, key({ icon: 'rec', label: 'BUFFER OFF', color: C.dim }));
      const ready = st.startedAt ? Math.min(st.seconds, Math.floor((Date.now() - st.startedAt) / 1000)) : st.seconds;
      return setImage(c, key({ ring: ready / st.seconds, big: short(ready), sub: '', label: 'REC', color: C.red, dot: C.red }));
    }
    case A.mic:
      if (off) return setImage(c, offline);
      return setImage(c, st.mic ? key({ icon: 'mic', label: 'MIC ON', color: C.ink }) : key({ icon: 'micOff', label: 'MIC OFF', color: C.red }));
    case A.length: {
      if (off) { setImage(c, offline); if (k.controller === 'Encoder') setFeedback(c, { title: 'Clip length', value: '—' }); return; }
      setImage(c, key({ big: short(st.seconds), sub: '', label: 'CLIP LENGTH', color: C.ink }));
      if (k.controller === 'Encoder') setFeedback(c, { title: 'Clip length', value: fmtLen(st.seconds) });
      return;
    }
    case A.fav: return setImage(c, off ? offline : key({ icon: 'star', label: 'FAVOURITE', sub: 'last clip', color: C.gold }));
    case A.copy: return setImage(c, off ? offline : key({ icon: 'copy', label: 'COPY', sub: 'last clip' }));
    case A.edit: return setImage(c, off ? offline : key({ icon: 'edit', label: 'EDIT', sub: 'last clip' }));
    case A.open: return setImage(c, key({ icon: 'logo', label: 'REWINDER', color: off ? C.mut : C.ink }));
  }
}
const drawAll = () => { for (const c of ctxs.keys()) draw(c); };

let pollT = null;
async function poll() {
  clearTimeout(pollT);
  if (!ctxs.size) return;
  const r = await call('GET', '/status', 1500);
  status = r && r.ok ? r : null;
  drawAll();
  pollT = setTimeout(poll, POLL_MS);
}

const ok = (c, label, icon = 'check') => flash(c, key({ icon, label, color: C.green }));
const fail = (c, label = 'FAILED') => { sd('showAlert', c); flash(c, key({ icon: 'warn', label, color: C.red }), 1600); };

async function press(c) {
  const k = ctxs.get(c); if (!k) return;
  if (!status && k.action !== A.open) { await poll(); if (!status) return fail(c, 'NOT OPEN'); }
  switch (k.action) {
    case A.save: {
      const s = Number(k.settings.seconds) || 0;
      if (!status.running) return fail(c, 'BUFFER OFF');
      flash(c, key({ icon: 'save', label: 'SAVING…', color: C.mut }), 60000);
      const r = await call('POST', '/save' + (s ? '?seconds=' + s : ''), 120000);
      return r.ok ? ok(c, 'SAVED') : fail(c, r.error === 'busy' ? 'BUSY' : 'FAILED');
    }
    case A.buffer: { const r = await call('POST', '/buffer/toggle', 30000); if (!r.ok) fail(c); break; }
    case A.mic: { const r = await call('POST', '/mic/toggle', 30000); if (!r.ok) fail(c); break; }
    case A.length: { const cur = status.seconds, i = LENGTHS.findIndex(x => x > cur); await call('POST', '/length?seconds=' + LENGTHS[i < 0 ? 0 : i]); break; }
    case A.fav: { const r = await call('POST', '/last-clip/fav'); if (!r.ok) return fail(c, 'NO CLIPS'); return ok(c, r.fav ? 'ADDED' : 'REMOVED', 'star'); }
    case A.copy: { const r = await call('POST', '/last-clip/copy', 10000); return r.ok ? ok(c, 'COPIED') : fail(c, 'NO CLIPS'); }
    case A.edit: { const r = await call('POST', '/last-clip/edit'); if (!r.ok) fail(c, 'NO CLIPS'); break; }
    case A.open: { const r = await call('POST', '/open'); if (!r.ok) fail(c, 'NOT OPEN'); break; }
  }
  poll();
}
async function rotate(c, ticks) {
  if (!status) return;
  let i = LENGTHS.indexOf(status.seconds); if (i < 0) i = LENGTHS.findIndex(x => x > status.seconds) - 1;
  i = Math.max(0, Math.min(LENGTHS.length - 1, i + Math.sign(ticks) * Math.max(1, Math.abs(ticks))));
  status.seconds = LENGTHS[i]; draw(c);   // show it at once, then tell Rewinder
  await call('POST', '/length?seconds=' + LENGTHS[i]);
  poll();
}

ws.on('open', () => ws.send(JSON.stringify({ event: arg('registerEvent'), uuid: arg('pluginUUID') })));
ws.on('message', raw => {
  let m; try { m = JSON.parse(raw); } catch { return; }
  const c = m.context, p = m.payload || {};
  switch (m.event) {
    case 'willAppear': ctxs.set(c, { action: m.action, settings: p.settings || {}, controller: p.controller || 'Keypad', drawn: null }); draw(c); poll(); break;
    case 'willDisappear': { const k = ctxs.get(c); if (k) clearTimeout(k.flashT); ctxs.delete(c); break; }
    case 'didReceiveSettings': { const k = ctxs.get(c); if (k) { k.settings = p.settings || {}; k.drawn = null; draw(c); } break; }
    case 'keyDown': press(c); break;
    case 'dialDown': case 'touchTap': if (ctxs.get(c)?.action === A.length) press(c); break;
    case 'dialRotate': if (ctxs.get(c)?.action === A.length) rotate(c, p.ticks || 0); break;
    case 'systemDidWakeUp': poll(); break;
  }
});
ws.on('close', () => process.exit(0));
