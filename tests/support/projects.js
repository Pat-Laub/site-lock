const { execFile } = require('child_process');
const { promisify } = require('util');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = path.resolve(__dirname, '../..');
const password = 'correct horse battery staple';
const parts = ['_extensions', '_environment', '_quarto.yml', 'CNAME', '404.qmd', 'index.qmd', 'slides.qmd', 'folder'];

// A copy of the demo project, so that tests can change it and run side by side.
function copyProject(name) {
  const dir = path.join(root, 'build/projects', name);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const part of parts) fs.cpSync(path.join(root, part), path.join(dir, part), { recursive: true });
  return dir;
}

function quarto(dir, args, env = {}) {
  return promisify(execFile)('quarto', args, { cwd: dir, env: { ...process.env, ...env } })
    .then(({ stdout, stderr }) => ({ ok: true, output: stdout + stderr }))
    .catch(error => ({ ok: false, output: error.stdout + error.stderr }));
}

function files(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name))).sort();
}

const isPublic = file => /\.(woff2?|ttf|otf)$/.test(file) || (file.startsWith('site_libs/') && !file.endsWith('.html'));
const readable = dir => files(dir).filter(file => /PLAINTEXT|%PDF-/.test(fs.readFileSync(path.join(dir, file), 'latin1')));

// Opens a locked site the way the browser does.
function unlock(dir, secret = password) {
  const lock = JSON.parse(fs.readFileSync(path.join(dir, 'site-lock.json')));
  const bits = crypto.pbkdf2Sync(secret, Buffer.from(lock.salt, 'base64'), lock.iterations, 64, 'sha256');
  return file => {
    const name = crypto.createHmac('sha256', bits.subarray(32)).update(file).digest('hex').slice(0, 32);
    const data = fs.readFileSync(path.join(dir, 'site-lock', name));
    const cipher = crypto.createDecipheriv('aes-256-gcm', bits.subarray(0, 32), data.subarray(0, 12));
    cipher.setAuthTag(data.subarray(-16));
    return zlib.gunzipSync(Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()])).toString();
  };
}

module.exports = { root, password, copyProject, quarto, files, isPublic, readable, unlock };
