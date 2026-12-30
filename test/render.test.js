const { describe, it } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { copyProject, quarto, files, isPublic, readable, unlock } = require('../tests/support/projects');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const append = (file, text) => fs.appendFileSync(file, `\n${text}\n`);

describe('rendering', { concurrency: true }, () => {
  it('leaves nothing readable, and a login page at each address', async () => {
    const dir = copyProject('full');
    const { ok, output } = await quarto(dir, ['render']);
    assert(ok, output);
    const docs = path.join(dir, 'docs');
    assert.deepEqual(readable(docs), []);
    assert.deepEqual(files(docs).filter(file => !file.startsWith('site-lock/') && !isPublic(file)),
      ['.nojekyll', '404.html', 'CNAME', 'folder/notes.html', 'index.html', 'site-lock.js', 'site-lock.json',
        'site_libs/revealjs/plugin/notes/speaker-view.html', 'slides.html']);
    assert.equal(fs.readFileSync(path.join(docs, 'CNAME'), 'utf8').trim(), 'example.com');
    assert.match(unlock(docs)('index.html'), /PLAINTEXT-HOME/);
  });

  it('locks the whole site again after rendering one page', async () => {
    const dir = copyProject('partial');
    await quarto(dir, ['render']);
    append(path.join(dir, 'folder/notes.qmd'), 'PLAINTEXT-ADDED');
    const { ok, output } = await quarto(dir, ['render', 'folder/notes.qmd']);
    assert(ok, output);
    const docs = path.join(dir, 'docs');
    assert.deepEqual(readable(docs), []);
    const open = unlock(docs);
    assert.match(open('folder/notes.html'), /PLAINTEXT-ADDED/);
    assert.match(open('index.html'), /PLAINTEXT-HOME/);
    assert.match(open('search.json'), /PLAINTEXT-HOME/);
    assert.match(open('search.json'), /PLAINTEXT-ADDED/);
  });

  it('gives the same files for the same site', async () => {
    const dir = copyProject('repeat'), docs = path.join(dir, 'docs');
    const contents = () => files(docs).map(file => [file, fs.readFileSync(path.join(docs, file), 'base64')]);
    await quarto(dir, ['render']);
    const before = contents();
    await quarto(dir, ['render', 'slides.qmd']);
    assert.deepEqual(contents(), before);
  });

  it('compresses files, as a host cannot once they are encrypted', async () => {
    const dir = copyProject('compressed');
    await quarto(dir, ['render']);
    const size = folder => files(folder).filter(file => !isPublic(file))
      .reduce((sum, file) => sum + fs.statSync(path.join(folder, file)).size, 0);
    const before = size(path.join(dir, '.quarto/site-lock')), after = size(path.join(dir, 'docs/site-lock'));
    assert(after < before / 2, `${before} bytes became ${after}`);
  });

  it('leaves fonts and the scripts and styles in site_libs as they are', async () => {
    const dir = copyProject('public'), config = path.join(dir, '_quarto.yml');
    fs.writeFileSync(path.join(dir, 'folder/face.woff2'), 'a font');
    fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace('"CNAME"', '"CNAME", "folder/face.woff2"'));
    const { ok, output } = await quarto(dir, ['render']);
    assert(ok, output);
    const original = path.join(dir, '.quarto/site-lock'), docs = path.join(dir, 'docs');
    const left = files(original).filter(isPublic);
    assert(left.includes('folder/face.woff2') && left.some(file => file.endsWith('/bootstrap.min.js')));
    for (const file of left) {
      assert(fs.existsSync(path.join(docs, file)), `${file} is missing`);
      assert(fs.readFileSync(path.join(docs, file)).equals(fs.readFileSync(path.join(original, file))), file);
      assert.throws(() => unlock(docs)(file), /ENOENT/);
    }
  });

  it('locks the data that libraries put in site_libs', async () => {
    const dir = copyProject('library-data'), config = path.join(dir, '_quarto.yml');
    fs.writeFileSync(path.join(dir, 'widget.ts'),
      'Deno.mkdirSync("docs/site_libs/widget", { recursive: true });\n' +
      'Deno.writeTextFileSync("docs/site_libs/widget/data.json", "PLAINTEXT-DATA");\n');
    fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace('project:\n', 'project:\n  post-render: widget.ts\n'));
    const { ok, output } = await quarto(dir, ['render']);
    assert(ok, output);
    const docs = path.join(dir, 'docs');
    assert.deepEqual(readable(docs), []);
    assert.match(unlock(docs)('site_libs/widget/data.json'), /PLAINTEXT-DATA/);
  });

  it('lists what each page starts with, without the names of locked files', async () => {
    const dir = copyProject('head-start'), docs = path.join(dir, 'docs');
    await quarto(dir, ['render']);
    const listed = page => [...fs.readFileSync(path.join(docs, page), 'utf8').matchAll(/<link rel="preload"[^>]* href="([^"?]+)/g)]
      .map(([, address]) => path.join(path.dirname(page), address));
    for (const page of ['index.html', 'folder/notes.html', 'slides.html']) {
      const all = listed(page);
      assert(all.some(isPublic) && all.some(file => !isPublic(file)), page);
      for (const file of all) {
        assert(isPublic(file) || /^site-lock\/[0-9a-f]{32}$/.test(file), file);
        assert(fs.existsSync(path.join(docs, file)), file);
      }
    }
    assert.deepEqual(listed('404.html'), []);
  });

  it('refuses to render without a password', async () => {
    const dir = copyProject('no-password');
    fs.rmSync(path.join(dir, '_environment'));
    const { ok, output } = await quarto(dir, ['render']);
    assert(!ok);
    assert.match(output, /SITE_PASSWORD/);
  });

  it('refuses a project that renders beside its sources', async () => {
    const dir = copyProject('no-output-dir');
    fs.writeFileSync(path.join(dir, '_quarto.yml'), 'project:\n  type: default\n');
    const { ok, output } = await quarto(dir, ['render', 'index.qmd']);
    assert(!ok);
    assert.match(output, /output-dir/);
    assert.match(fs.readFileSync(path.join(dir, 'index.qmd'), 'utf8'), /PLAINTEXT-HOME/);
  });

  it("locks what the project's own post-render scripts add", async () => {
    const dir = copyProject('own-script'), config = path.join(dir, '_quarto.yml');
    fs.writeFileSync(path.join(dir, 'extra.ts'), 'Deno.writeTextFileSync("docs/extra.txt", "PLAINTEXT-EXTRA");\n');
    fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace('project:\n', 'project:\n  post-render: extra.ts\n'));
    const { ok, output } = await quarto(dir, ['render']);
    assert(ok, output);
    assert.deepEqual(readable(path.join(dir, 'docs')), []);
    assert.match(unlock(path.join(dir, 'docs'))('extra.txt'), /PLAINTEXT-EXTRA/);
  });

  it('previews without a lock, but still locks a render made meanwhile', async () => {
    const dir = copyProject('preview'), docs = path.join(dir, 'docs');
    await quarto(dir, ['render']);
    const preview = spawn('quarto', ['preview', '--no-browser', '--port', '4179'], { cwd: dir, detached: true, stdio: 'ignore' });
    const page = async (address, pattern) => {
      for (let tries = 0; tries < 50; tries++) {
        const text = await fetch('http://localhost:4179/' + address).then(r => r.text()).catch(() => '');
        if (pattern.test(text)) return true;
        await wait(400);
      }
      return false;
    };
    try {
      assert(await page('', /PLAINTEXT-HOME/), 'the preview shows the home page');
      append(path.join(dir, 'folder/notes.qmd'), 'PLAINTEXT-EDIT');
      assert(await page('folder/notes.html', /PLAINTEXT-EDIT/), 'the preview follows an edit');
      const { ok, output } = await quarto(dir, ['render']);
      assert(ok, output);
      assert.deepEqual(readable(docs), []);
    } finally {
      process.kill(-preview.pid);
    }
  });

  it('publishes only the locked site', async () => {
    const dir = copyProject('publish'), remote = dir + '.git';
    fs.rmSync(remote, { recursive: true, force: true });
    const { execFileSync } = require('child_process');
    const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    fs.writeFileSync(path.join(dir, '.gitignore'), '/.quarto/\n/docs/\n');
    git('init', '-q', '--bare', remote);
    git('init', '-q', '-b', 'main');
    git('remote', 'add', 'origin', remote);
    git('add', '-A');
    git('commit', '-qm', 'Demo');
    git('push', '-q', 'origin', 'main', 'main:gh-pages');
    await quarto(dir, ['render']);
    const { ok, output } = await quarto(dir, ['publish', 'gh-pages', '--no-prompt', '--no-browser']);
    assert(ok, output);
    const published = git('--git-dir', remote, 'ls-tree', '-r', '--name-only', 'gh-pages').split('\n');
    assert(published.includes('site-lock.json'));
    assert(!published.some(file => /\.(qmd|pdf|png)$|search\.json/.test(file)));
    assert.throws(() => git('--git-dir', remote, 'grep', '-a', '-q', '-E', 'PLAINTEXT|%PDF-', 'gh-pages'));
  });
});
