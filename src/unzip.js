// Unpacks a .zip with Node alone, so updating never opens PowerShell or a command prompt.
// Handles stored and deflated entries (what Windows, 7-Zip, `zip` and GitHub produce). Refuses paths that
// would land outside the destination folder.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function findEnd(buf) {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) if (buf.readUInt32LE(i) === 0x06054b50) return i;
  throw new Error('This is not a zip file.');
}

function unzipSync(zipPath, dest) {
  const buf = fs.readFileSync(zipPath);
  const end = findEnd(buf);
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  if (p === 0xffffffff) throw new Error('Zip64 files are not supported.');
  const root = path.resolve(dest);
  fs.mkdirSync(root, { recursive: true });
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('The zip file is damaged.');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const flags = buf.readUInt16LE(p + 8), local = buf.readUInt32LE(p + 42);
    const raw = buf.slice(p + 46, p + 46 + nameLen);
    const name = ((flags & 0x800) ? raw.toString('utf8') : raw.toString('latin1')).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;

    const out = path.resolve(root, name);
    if (out !== root && !out.startsWith(root + path.sep)) throw new Error('The zip file contains an unsafe path: ' + name);
    if (name.endsWith('/')) { fs.mkdirSync(out, { recursive: true }); continue; }
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('The zip file is damaged.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.slice(start, start + csize);
    let body;
    if (method === 0) body = data;
    else if (method === 8) body = zlib.inflateRawSync(data);
    else throw new Error('Unsupported compression in the zip file.');
    if (body.length !== size) throw new Error('The zip file is damaged.');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, body);
  }
}

module.exports = { unzipSync };
