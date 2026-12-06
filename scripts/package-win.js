// Builds a Windows release on a Windows PC:  npm run package
//   dist/Rewinder-win32-x64/            the app folder (Rewinder.exe)
//   dist/Rewinder-win64.zip             full download for new users
//   dist/Rewinder-update.zip (+.sha256) the small update the app installs itself
// Needs bin/ffmpeg.exe (see bin/README.md). The app is kept as a plain folder (no asar) so it can update itself.
const { packager } = require('@electron/packager');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

(async () => {
  const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist');
  const pkg = require(path.join(root, 'package.json'));
  const platform = process.env.REWINDER_PLATFORM || 'win32';
  if (platform === 'win32' && !fs.existsSync(path.join(root, 'bin', 'ffmpeg.exe'))) throw new Error('Put ffmpeg.exe in the bin folder first (see bin/README.md).');
  fs.mkdirSync(dist, { recursive: true });
  const [out] = await packager({
    dir: root, out: dist, overwrite: true, platform, arch: 'x64',
    name: 'Rewinder', executableName: 'Rewinder', appVersion: pkg.version, asar: false,
    icon: path.join(root, 'src', 'assets', 'icon.ico'),
    extraResource: [path.join(root, 'bin')],
    ignore: [/^\/streamdeck($|\/)/, /^\/dist($|\/)/, /^\/bin($|\/)/, /^\/scripts($|\/)/, /^\/\.git/, /^\/e2e.*\.js$/, /^\/README\.md$/, /^\/RELEASING\.md$/],
    win32metadata: { ProductName: 'Rewinder', FileDescription: 'Rewinder', CompanyName: pkg.author || 'Rewinder', OriginalFilename: 'Rewinder.exe' }
  });
  console.log('Built', out);
  if (platform !== 'win32') return;
  // zips (tar.exe ships with Windows 10 and 11 and can write zip files)
  const zip = (file, cwd, ...items) => { try { fs.rmSync(file); } catch {} execFileSync('tar', ['-a', '-c', '-f', file, ...items], { cwd, stdio: 'inherit' }); };
  const full = path.join(dist, 'Rewinder-win64.zip'), upd = path.join(dist, 'Rewinder-update.zip');
  fs.renameSync(out, path.join(dist, 'Rewinder')); 
  zip(full, dist, 'Rewinder');
  fs.renameSync(path.join(dist, 'Rewinder'), out);
  zip(upd, root, 'src', 'package.json', 'package-lock.json');
  fs.writeFileSync(upd + '.sha256', crypto.createHash('sha256').update(fs.readFileSync(upd)).digest('hex') + '  Rewinder-update.zip\n');
  console.log('Release files are in', dist);
})().catch(e => { console.error(e.message || e); process.exit(1); });
