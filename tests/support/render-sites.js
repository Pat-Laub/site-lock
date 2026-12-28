// The sites the browser tests visit, in build/sites.
const fs = require('fs');
const path = require('path');
const { root, copyProject, quarto } = require('./projects');

const sites = { locked: {}, 'new-password': { SITE_PASSWORD: 'next term password' }, unlocked: {} };

Promise.all(Object.entries(sites).map(async ([name, env]) => {
  const dir = copyProject('site-' + name);
  if (name === 'unlocked') fs.rmSync(path.join(dir, '_extensions'), { recursive: true });
  const { ok, output } = await quarto(dir, ['render'], env);
  if (!ok) throw new Error(output);
  const site = path.join(root, 'build/sites', name);
  fs.rmSync(site, { recursive: true, force: true });
  fs.cpSync(path.join(dir, 'docs'), site, { recursive: true });
}));
