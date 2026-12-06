// Updater. On launch it looks for a newer version in two places and offers the newest:
//  - the GitHub repo named in package.json ("updates": { "github": "owner/repo" }): the latest release's
//    Rewinder-update*.zip, downloaded only when you click Install (checked against a .sha256 file if the release has one);
//  - a "Rewinder-update*.zip" saved next to Rewinder, in Downloads, Desktop, Documents or Claude's folders.
// Installing replaces resources/app/src + package.json and restarts Rewinder. Everything runs inside Rewinder:
// no PowerShell or command prompt window opens.
const { app, ipcMain, net } = require('electron');
const crypto = require('crypto');
const { unzipSync } = require('./unzip');
const fs = require('fs');
const os = require('os');
const path = require('path');

const NAME = /^(Rewinder|ClipFit)-update.*\.zip$/i;   // older builds were called ClipFit
let found = null, busy = false;

const newer = (a, b) => {     // is version a newer than b?
  const x = String(a).split('.').map(n => parseInt(n, 10) || 0), y = String(b).split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
};
function roots() {
  const home = os.homedir(), env = process.env, list = [];
  const add = (p, depth) => { if (p) list.push({ p, depth }); };
  if (env.REWINDER_UPDATE_DIRS) { for (const p of env.REWINDER_UPDATE_DIRS.split(path.delimiter)) add(p, 2); return list; }
  // the folder that holds "build" (the updater's home), and the exe's own folder
  const exeDir = path.dirname(app.getPath('exe'));
  add(exeDir, 0); add(path.dirname(exeDir), 0); add(path.dirname(path.dirname(exeDir)), 0);
  add(path.join(home, 'Downloads'), 2); add(path.join(home, 'Desktop'), 2); add(path.join(home, 'Documents'), 3);
  if (env.APPDATA) add(path.join(env.APPDATA, 'Claude'), 8);
  if (env.LOCALAPPDATA) {
    add(path.join(env.LOCALAPPDATA, 'Claude'), 8); add(path.join(env.LOCALAPPDATA, 'AnthropicClaude'), 8);
    try { for (const d of fs.readdirSync(path.join(env.LOCALAPPDATA, 'Packages'))) if (/claude/i.test(d)) add(path.join(env.LOCALAPPDATA, 'Packages', d), 8); } catch {}
  }
  return list;
}
// Depth-limited search that never follows links and gives up quietly on folders it can't read.
function search() {
  const out = [], seen = new Set();
  const walk = (dir, depth) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isFile() && NAME.test(e.name)) { try { const st = fs.statSync(p); if (!seen.has(p)) { seen.add(p); out.push({ path: p, mtimeMs: st.mtimeMs, size: st.size }); } } catch {} }
      else if (e.isDirectory() && !e.isSymbolicLink() && depth > 0 && !/^(node_modules|Cache|Code Cache|GPUCache|blob_storage|IndexedDB|Service Worker)$/i.test(e.name)) walk(p, depth - 1);
    }
  };
  for (const r of roots()) walk(r.p, r.depth);
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}
function unzip(zip, dest) {
  return new Promise(resolve => setImmediate(() => {
    try { fs.rmSync(dest, { recursive: true, force: true }); unzipSync(zip, dest); resolve(true); } catch { resolve(false); }
  }));
}
const tmpFor = f => path.join(os.tmpdir(), 'rewinder-update', String(Math.round(f.mtimeMs)) + '-' + f.size);

/* ---------- GitHub releases ---------- */
function repo() {
  if (process.env.REWINDER_GITHUB_REPO !== undefined) return process.env.REWINDER_GITHUB_REPO;
  try { const r = require(path.join(app.getAppPath(), 'package.json')).updates; return (r && r.github) || ''; } catch { return ''; }
}
const API = () => process.env.REWINDER_GITHUB_API || 'https://api.github.com';
async function get(url, asText) {
  const r = await net.fetch(url, { headers: { 'User-Agent': 'Rewinder/' + app.getVersion(), Accept: asText === 'json' ? 'application/vnd.github+json' : '*/*' }, cache: 'no-store' });
  if (r.status === 404 && asText === 'json') return null;   // no release published yet
  if (!r.ok) { const e = new Error(r.status === 403 || r.status === 429 ? 'GitHub is limiting update checks from this network for now' : 'GitHub answered ' + r.status); e.status = r.status; throw e; }
  return asText === 'json' ? r.json() : asText ? r.text() : Buffer.from(await r.arrayBuffer());
}
const WEB = () => process.env.REWINDER_GITHUB_WEB || 'https://github.com';
// Without GitHub's API (which allows only 60 checks an hour per network, shared by everyone behind the same
// internet address): the release page redirects to the newest tag, and the files have fixed download links.
async function checkGithubWeb(name) {
  const r = await net.fetch(`${WEB()}/${name}/releases/latest`, { headers: { 'User-Agent': 'Rewinder/' + app.getVersion() }, cache: 'no-store' });
  if (!r.ok) throw new Error('GitHub answered ' + r.status);
  const m = /\/releases\/tag\/([^/?#]+)/.exec(r.url || ''); if (!m) return null;   // no release yet
  const tag = decodeURIComponent(m[1]), version = tag.replace(/^v/i, '');
  if (!/^\d+(\.\d+)*$/.test(version) || !newer(version, app.getVersion())) return null;
  const base = `${WEB()}/${name}/releases/download/${encodeURIComponent(tag)}/`;
  return { version, path: 'Rewinder-update.zip', savedAt: Date.now(), remote: base + 'Rewinder-update.zip', sha: base + 'Rewinder-update.zip.sha256', shaOptional: true, size: 0, source: 'github', notes: '' };
}
async function checkGithub() {
  const name = repo(); if (!/^[\w.-]+\/[\w.-]+$/.test(name)) return null;
  let rel;
  try { rel = await get(`${API()}/repos/${name}/releases/latest`, 'json'); }
  catch (e) { return checkGithubWeb(name).catch(() => { throw e; }); }   // API refused or unreachable: try the release page
  if (!rel) return null;
  const version = String(rel.tag_name || '').replace(/^v/i, '');
  const asset = (rel.assets || []).find(a => NAME.test(a.name));
  if (!version || !asset || !newer(version, app.getVersion())) return null;
  const sum = (rel.assets || []).find(a => a.name === asset.name + '.sha256');
  return { version, path: asset.name, savedAt: Date.parse(rel.published_at) || Date.now(), remote: asset.browser_download_url, sha: sum && sum.browser_download_url, size: asset.size, source: 'github', notes: String(rel.body || '').slice(0, 600) };
}
// Where src/ and package.json are inside an unpacked update: at the top, or inside one folder (a zip of a folder).
function updateRoot(dir) {
  const ok = d => {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8'));
      if (p.version && /^(rewinder|clipfit)$/i.test(p.name || '') && fs.existsSync(path.join(d, 'src', 'main.js'))) return { dir: d, version: String(p.version) };
    } catch {}
    return null;
  };
  let r = ok(dir); if (r) return r;
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory() && (r = ok(path.join(dir, e.name)))) return r; } catch {}
  return null;
}
async function download(f) {
  const data = await get(f.remote);
  if (f.size && data.length !== f.size) throw new Error('The download was incomplete.');
  if (f.sha) {
    let txt = null;
    try { txt = await get(f.sha, true); } catch (e) { if (!(f.shaOptional && e.status === 404)) throw e; }
    if (txt != null) {
      const want = txt.trim().split(/\s+/)[0].toLowerCase();
      if (crypto.createHash('sha256').update(data).digest('hex') !== want) throw new Error('The download did not match its checksum.');
    }
  }
  const dir = path.join(os.tmpdir(), 'rewinder-update', 'github-' + f.version), zip = dir + '.zip';
  fs.mkdirSync(path.dirname(zip), { recursive: true }); fs.writeFileSync(zip, data);
  if (!(await unzip(zip, dir))) throw new Error('The downloaded update could not be unpacked.');
  const pkg = updateRoot(dir);
  if (!pkg) throw new Error(`The file attached to the release (${f.path}) does not contain Rewinder's src folder and package.json`);
  // The release tag and the version inside the file should match; if they don't, trust the file as long as it is newer.
  if (pkg.version !== f.version) {
    if (!newer(pkg.version, app.getVersion())) throw new Error(`The release is tagged ${f.version}, but the file inside is version ${pkg.version}`);
    f.version = pkg.version;
  }
  return pkg.dir;
  return dir;
}

async function checkLocal() {
  const current = app.getVersion();
  for (const f of search().slice(0, 4)) {           // the newest few: an older zip lying around is never "newer"
    const dir = tmpFor(f);
    if (!updateRoot(dir) && !(await unzip(f.path, dir))) continue;
    const pkg = updateRoot(dir); if (!pkg) continue;
    if (newer(pkg.version, current)) return { version: pkg.version, path: f.path, savedAt: f.mtimeMs, dir: pkg.dir, source: 'file' };
  }
  return null;
}
// Returns the newest available update ({ version, path, savedAt, source }) or null.
let lastError = '';
async function check() {
  if (busy) return found;
  busy = true;
  try {
    lastError = '';
    const [gh, local] = await Promise.all([checkGithub().catch(e => { lastError = e.message; return null; }), checkLocal().catch(() => null)]);
    found = gh && local ? (newer(local.version, gh.version) ? local : gh) : gh || local;
    return found;
  } finally { busy = false; }
}
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b);
    else { try { fs.copyFileSync(a, b); } catch (err) { if (!/vendor[\\/]/.test(b)) throw err; } }   // a helper in use keeps its old copy
  }
}
function removeStale(newDir, oldDir) {      // files that the new version no longer has
  let ents; try { ents = fs.readdirSync(oldDir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const o = path.join(oldDir, e.name), n = path.join(newDir, e.name);
    if (!fs.existsSync(n)) { try { fs.rmSync(o, { recursive: true, force: true }); } catch {} }
    else if (e.isDirectory()) removeStale(n, o);
  }
}
async function install(beforeCopy) {
  if (!found) return { error: 'No update found.' };
  const appDir = app.getAppPath();
  if (/\.asar$/i.test(appDir)) return { error: 'This copy of Rewinder cannot update itself. Download the full version from the releases page instead.' };
  try {
    if (!found.dir) found.dir = await download(found);     // a GitHub release: fetch it now
  } catch (e) {
    const local = await checkLocal().catch(() => null);
    if (local && !newer(found.version, local.version)) found = local;   // a saved update zip works just as well
    else return { error: 'Could not download the update: ' + String(e.message || e).replace(/\.$/, '') + '.' };
  }
  try {
    if (beforeCopy) await beforeCopy();
    copyDir(path.join(found.dir, 'src'), path.join(appDir, 'src'));
    removeStale(path.join(found.dir, 'src'), path.join(appDir, 'src'));
    for (const f of ['package.json', 'package-lock.json']) if (fs.existsSync(path.join(found.dir, f))) fs.copyFileSync(path.join(found.dir, f), path.join(appDir, f));
  } catch (e) { return { error: 'Could not install the update: ' + (e.message || e) + '. Restart Rewinder and try again.' }; }
  return { ok: true, version: found.version };
}

const pub = f => f && { version: f.version, path: f.path, savedAt: f.savedAt, source: f.source, notes: f.notes || '' };
function init(ctx) {
  ipcMain.handle('update:check', () => check().then(pub).catch(() => null));
  ipcMain.handle('update:info', () => ({ repo: repo(), error: lastError, pending: pub(found) }));
  ipcMain.handle('update:install', async () => {
    const r = await install(ctx.beforeInstall);
    if (r.ok) setTimeout(() => { app.relaunch(); ctx.quitNow(); }, 400);
    return r;
  });
  // Look once a few seconds after start, so it never slows down opening the window.
  setTimeout(async () => { const f = await check().catch(() => null); if (f) ctx.send('update-available', pub(f)); }, process.env.REWINDER_UPDATE_DIRS ? 1500 : 4000);
}

module.exports = { init, check, newer };
