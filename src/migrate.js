// Rewinder used to be called ClipFit. On the first start after the rename this carries everything over:
// settings, remembered games, thumbnails and the clips folder. Runs before anything reads the settings.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const OLD = 'Clip' + 'Fit', old = OLD.toLowerCase();   // spelled out once here on purpose

const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };
function copy(from, to) { try { if (exists(from) && !exists(to)) fs.cpSync(from, to, { recursive: true }); } catch {} }

function run() {
  try {
    const ud = app.getPath('userData'), oldUd = path.join(app.getPath('appData'), OLD);
    const settingsFile = path.join(ud, 'rewinder-settings.json');
    if (oldUd !== ud && exists(oldUd) && !exists(settingsFile)) {
      fs.mkdirSync(ud, { recursive: true });
      copy(path.join(oldUd, old + '-settings.json'), settingsFile);
      copy(path.join(oldUd, old + '-games.json'), path.join(ud, 'rewinder-games.json'));
      copy(path.join(oldUd, 'thumbs'), path.join(ud, 'thumbs'));
      copy(path.join(oldUd, 'Local Storage'), path.join(ud, 'Local Storage'));
      // the old "start with Windows" entry has the old name: remove it (the setting is applied again under the new one)
      if (process.platform === 'win32' && app.isPackaged) { try { app.setLoginItemSettings({ openAtLogin: false, name: 'com.' + old + '.app' }); } catch {} }
    }
    // clips folder: "ClipFit Clips" becomes "Rewinder Clips" (or stays where it is if it can't be renamed)
    let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch {}
    const r = cfg.replay || {};
    let dir = r.dir;
    if (!dir) {
      const oldClips = path.join(app.getPath('videos'), OLD + ' Clips'), newClips = path.join(app.getPath('videos'), 'Rewinder Clips');
      if (exists(oldClips) && !exists(newClips)) {
        try { fs.renameSync(oldClips, newClips); dir = newClips; }
        catch { dir = oldClips; cfg.replay = { ...r, dir }; try { fs.writeFileSync(settingsFile, JSON.stringify(cfg, null, 2)); } catch {} }
      } else dir = newClips;
    }
    // the hidden info folder inside the clips folder
    const a = path.join(dir, '.' + old), b = path.join(dir, '.rewinder');
    if (exists(a) && !exists(b)) { try { fs.renameSync(a, b); } catch { copy(a, b); } }
  } catch {}
}

module.exports = { run };
