// Serves build/sites as GitHub Pages would: under a folder, with 404.html for
// anything missing. A `site` cookie picks which of the sites is live, and a
// `broken` one empties its scripts.
const http = require('http');
const fs = require('fs');
const path = require('path');

const sites = path.resolve(__dirname, '../../build/sites');
const types = {
  '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf'
};

http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (!pathname.startsWith('/demo/')) return res.writeHead(404).end('Not found');
  const root = path.join(sites, /site=([\w-]+)/.exec(req.headers.cookie)?.[1] || 'locked');
  const isFile = file => fs.statSync(file, { throwIfNoEntry: false })?.isFile();
  let file = path.join(root, decodeURIComponent(pathname.slice('/demo'.length)));
  if (!pathname.endsWith('/') && isFile(path.join(file, 'index.html'))) return res.writeHead(301, { Location: pathname + '/' }).end();
  if (/broken/.test(req.headers.cookie) && pathname.endsWith('.js')) return res.writeHead(200, { 'Content-Type': types['.js'] }).end();
  file = [file, file + '.html', path.join(file, 'index.html')].find(isFile);
  res.writeHead(file ? 200 : 404, { 'Content-Type': types[path.extname(file || '404.html')] || 'application/octet-stream' });
  res.end(fs.readFileSync(file || path.join(root, '404.html')));
}).listen(4178, '127.0.0.1');
