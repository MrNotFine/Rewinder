// Local control API for the Rewinder Stream Deck plugin.
// Listens on 127.0.0.1 only. Every request must carry the key from the connection file, which only programs
// running as you on this PC can read. Browsers can't use it: requests with an Origin header, or for another host
// name, are refused.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const FIRST_PORT = 4479, LAST_PORT = 4489;
let server = null, info = null, ctx = null;

// %LOCALAPPDATA%\Rewinder\streamdeck.json — where the plugin looks for the port and key.
const connFile = () => path.join(process.env.REWINDER_SD_DIR || process.env.LOCALAPPDATA || app.getPath('userData'), 'Rewinder', 'streamdeck.json');

function readKey() {
  try { const j = JSON.parse(fs.readFileSync(connFile(), 'utf8')); if (/^[a-f0-9]{48}$/.test(j.key)) return j.key; } catch {}
  return crypto.randomBytes(24).toString('hex');
}
function writeConn(port, key) {
  const f = connFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ port, key, app: 'Rewinder', version: app.getVersion() }, null, 2));
}

const send = (res, code, body) => { const s = JSON.stringify(body); res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(s); };

async function route(method, p, q) {
  const r = ctx.replay;
  const clip = () => { const f = r.newestClip(); return f ? { path: f, name: path.basename(f, path.extname(f)) } : null; };
  if (method === 'GET' && p === '/status') return { ok: true, app: 'Rewinder', version: app.getVersion(), ...r.status(), lastClip: clip() };
  if (method !== 'POST') return null;
  switch (p) {
    case '/save': {
      const s = Number(q.get('seconds')) || 0;
      const out = await r.save(s > 0 ? s : 0);
      return out && out.path ? { ok: true, path: out.path, seconds: out.seconds } : { ok: false, error: (out && out.error) || 'Could not save.' };
    }
    case '/buffer/start': await r.startBuffer(); return { ok: true, running: r.status().running };
    case '/buffer/stop': await r.stopBuffer(); return { ok: true, running: false };
    case '/buffer/toggle': { const st = r.status(); if (st.running || st.starting) await r.stopBuffer(); else await r.startBuffer(); return { ok: true, running: r.status().running }; }
    case '/mic/toggle': { const on = !r.status().mic; await r.set({ replay: { mic: on } }); return { ok: true, mic: on }; }
    case '/length': {
      const s = Math.round(Number(q.get('seconds')));
      if (!(s >= 5 && s <= 600)) return { ok: false, error: 'Length must be 5 to 600 seconds.' };
      await r.set({ replay: { seconds: s } }); return { ok: true, seconds: s };
    }
    case '/last-clip/fav': { const c = clip(); if (!c) return { ok: false, error: 'No clips yet.' }; return { ok: true, fav: r.fav(c.path), name: c.name }; }
    case '/last-clip/copy': { const c = clip(); if (!c) return { ok: false, error: 'No clips yet.' }; return { ok: !!(await r.copy(c.path)), name: c.name }; }
    case '/last-clip/edit': { const c = clip(); if (!c) return { ok: false, error: 'No clips yet.' }; ctx.showWindow(); ctx.send('replay-event', { type: 'open-clip', path: c.path, name: c.name }); return { ok: true }; }
    case '/open': ctx.showWindow(); return { ok: true };
    case '/open/gallery': ctx.showWindow(); ctx.send('navigate', 'gallery'); return { ok: true };
    default: return null;
  }
}

function handler(req, res) {
  const host = String(req.headers.host || '');
  if (req.headers.origin || !/^(127\.0\.0\.1|localhost):\d+$/i.test(host)) return send(res, 403, { ok: false, error: 'Not allowed.' });
  const key = String(req.headers['x-rewinder-key'] || '');
  const a = Buffer.from(key), b = Buffer.from(info.key);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return send(res, 401, { ok: false, error: 'Wrong key.' });
  const u = new URL(req.url, 'http://127.0.0.1');
  req.resume();   // bodies aren't used
  Promise.resolve(route(req.method, u.pathname.replace(/\/+$/, '') || '/', u.searchParams))
    .then(out => out ? send(res, 200, out) : send(res, 404, { ok: false, error: 'Unknown action.' }))
    .catch(e => send(res, 500, { ok: false, error: String((e && e.message) || e) }));
}

function listen(port) {
  return new Promise(resolve => {
    const s = http.createServer(handler);
    s.once('error', () => resolve(null));
    s.listen(port, '127.0.0.1', () => resolve(s));
  });
}

async function start() {
  if (server) return info;
  const key = readKey();
  for (let port = FIRST_PORT; port <= LAST_PORT; port++) {
    const s = await listen(port);
    if (s) { server = s; info = { port, key }; s.keepAliveTimeout = 2000; writeConn(port, key); return info; }
  }
  return null;
}
function stop() { if (server) { try { server.close(); } catch {} } server = null; info = null; }

// The plugin file that ships with Rewinder, and whether the Stream Deck app (and the plugin) are installed.
const pluginFile = () => path.join(__dirname, 'streamdeck', 'Rewinder.streamDeckPlugin');
function sdState() {
  const base = process.env.APPDATA ? path.join(process.env.APPDATA, 'Elgato', 'StreamDeck') : '';
  const has = p => { try { return !!p && fs.existsSync(p); } catch { return false; } };
  return { app: has(base), plugin: has(base && path.join(base, 'Plugins', 'com.rewinder.clips.sdPlugin')), file: has(pluginFile()), running: !!server, port: info ? info.port : 0 };
}

function init(c) {
  ctx = c;
  const { ipcMain, shell } = require('electron');
  ipcMain.handle('streamdeck:state', () => sdState());
  ipcMain.handle('streamdeck:install', async () => {
    const f = pluginFile();
    if (!fs.existsSync(f)) return { error: 'The plugin file is missing from this copy of Rewinder.' };
    const err = await shell.openPath(f);   // the Stream Deck app installs it
    return err ? { error: err } : { ok: true };
  });
  ipcMain.handle('streamdeck:enable', async (_, on) => { if (on) await start(); else stop(); return sdState(); });
}

module.exports = { init, start, stop, sdState, connFile };
