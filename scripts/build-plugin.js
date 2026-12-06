// Packs streamdeck/com.rewinder.clips.sdPlugin into src/streamdeck/Rewinder.streamDeckPlugin
// (a zip with the .sdPlugin folder at its top). Double-clicking that file installs the plugin in Stream Deck.
//   npm run plugin       (uses tar, which ships with Windows 10 and 11, or zip on other systems)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..'), src = path.join(root, 'streamdeck'), out = path.join(root, 'src', 'streamdeck', 'Rewinder.streamDeckPlugin');
fs.mkdirSync(path.dirname(out), { recursive: true });
try { fs.rmSync(out); } catch {}
if (process.platform === 'win32') execFileSync('tar', ['-a', '-c', '-f', out + '.zip', 'com.rewinder.clips.sdPlugin'], { cwd: src, stdio: 'inherit' });
else execFileSync('zip', ['-qr', out + '.zip', 'com.rewinder.clips.sdPlugin'], { cwd: src, stdio: 'inherit' });
fs.renameSync(out + '.zip', out);
console.log('Built', out);
