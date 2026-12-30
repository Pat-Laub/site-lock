const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { password } = require('./support/projects');

const pdf = fs.readFileSync(path.resolve(__dirname, '../folder/handout.pdf'));
const field = page => page.getByLabel('password');

async function enter(page, text = password) {
  await field(page).fill(text);
  await page.getByRole('button', { name: 'Open' }).click();
}

async function open(page, address = '') {
  await page.goto(address);
  await enter(page);
  await expect(field(page)).toHaveCount(0);
}

const use = (context, site) => context.addCookies([{ name: 'site', value: site, url: 'http://127.0.0.1:4178' }]);

test('asks once for the password, then shows every page', async ({ page, context }) => {
  await page.goto('');
  await enter(page, 'a guess');
  await expect(page.getByText('That password is not right')).toBeVisible();
  await enter(page);
  await expect(page.getByText('PLAINTEXT-HOME')).toBeVisible();
  expect(await page.locator('img[src$="square.png"]').evaluate(image => image.naturalWidth)).toBe(64);

  const other = await context.newPage();
  await other.goto('slides.html');
  await expect(other.getByText('PLAINTEXT-SLIDES')).toBeAttached();
});

test('gives nothing away without the password', async ({ request }) => {
  const page = await request.get('folder/notes.html');
  expect(page.status()).toBe(200);
  expect(await page.text()).not.toContain('PLAINTEXT');
  const handout = await request.get('folder/handout.pdf');
  expect(handout.status()).toBe(404);
  expect(await handout.text()).toContain('password');
});

test('opens a PDF from a direct link', async ({ page }) => {
  await page.goto('folder/handout.pdf');
  const viewed = page.waitForResponse(r => r.url().endsWith('handout.pdf') && r.headers()['content-type'] === 'application/pdf');
  const saved = page.waitForEvent('download').then(async d => expect(fs.readFileSync(await d.path()).equals(pdf)).toBe(true));
  await enter(page);
  await Promise.any([viewed, saved]);
});

for (const address of ['folder/notes.html?week=3#sec-later', '#sec-later']) {
  test(`opens at the section in the address: ${address}`, async ({ page }) => {
    await open(page, address);
    await expect(page.getByRole('heading', { name: 'A later section' })).toBeInViewport();
    expect(page.url().endsWith('/demo/' + address)).toBe(true);
  });
}

test('saves the real file from a download link', async ({ page }) => {
  await open(page);
  for (const [id, name] of [['#save', 'handout.pdf'], ['#save-as', 'week-1.pdf']]) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
    expect(download.suggestedFilename()).toBe(name);
    expect(fs.readFileSync(await download.path()).equals(pdf)).toBe(true);
  }
});

test('shows a PDF embedded as an object or embed', async ({ page }) => {
  await open(page, 'folder/notes.html');
  for (const id of ['#as-object', '#as-embed']) {
    await expect(page.locator(id)).toHaveJSProperty('tagName', 'IFRAME');
    await expect(page.locator(id)).toHaveAttribute('src', /\/demo\/folder\/handout\.pdf$/);
    await expect(page.locator(id)).toHaveAttribute('width', '600');
  }
});

test('fetches what the page starts with while the password is typed', async ({ page }) => {
  const fetched = [];
  page.on('response', response => response.ok() && fetched.push(new URL(response.url()).pathname));
  await page.goto('folder/notes.html');
  for (const file of [/\/site-lock\/[0-9a-f]{32}$/, /\/bootstrap-[^/]+\.min\.css$/, /\/bootstrap\.min\.js$/, /\/bootstrap-icons\.woff$/]) {
    await expect.poll(() => fetched.some(address => file.test(address)), { message: String(file) }).toBe(true);
  }
});

// Whatever the service worker fetches loses its priority, so fonts would wait for images.
test('lets the browser load libraries itself', async ({ page }) => {
  await open(page);
  const library = page.waitForResponse(/bootstrap\.min\.js$/), image = page.waitForResponse(/square\.png$/);
  await page.reload();
  expect((await library).status()).toBe(200);
  expect((await library).fromServiceWorker()).toBe(false);
  expect((await image).fromServiceWorker()).toBe(true);
});

test('answers a request for part of a file, as Safari needs for video', async ({ page }) => {
  await open(page);
  const part = await page.evaluate(async () => {
    const response = await fetch('folder/handout.pdf', { headers: { Range: 'bytes=0-4' } });
    return [response.status, response.headers.get('Content-Range'), await response.text()];
  });
  expect(part).toEqual([206, `bytes 0-4/${pdf.length}`, '%PDF-']);
});

test('searches the site', async ({ page }) => {
  await open(page);
  await page.locator('#quarto-search input').fill('variance');
  await expect(page.locator('.aa-Item').first()).toBeVisible();
});

test('answers addresses as GitHub Pages does', async ({ page }) => {
  await open(page);
  await page.goto('folder/notes');
  await expect(page.getByText('PLAINTEXT-NOTES')).toBeVisible();
  const missing = await page.goto('folder/nothing.html');
  expect(missing.status()).toBe(404);
  await expect(page.getByText('This course has no page here')).toBeVisible();
});

test('asks again when the password changes', async ({ page, context }) => {
  await open(page);
  await use(context, 'new-password');
  await page.goto('folder/notes.html');
  await enter(page);
  await expect(page.getByText('That password is not right')).toBeVisible();
  await enter(page, 'next term password');
  await expect(page.getByText('PLAINTEXT-NOTES')).toBeVisible();
});

test('steps aside when the site is no longer locked', async ({ page, context }) => {
  await open(page);
  await use(context, 'unlocked');
  await page.goto('slides.html');
  await expect(page.getByText('PLAINTEXT-SLIDES')).toBeAttached();
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});

// Only Chromium can be told to do one.
test('survives a hard reload', { tag: '@chromium' }, async ({ page, context }) => {
  await open(page);
  const devtools = await context.newCDPSession(page);
  await devtools.send('Page.reload', { ignoreCache: true });
  await expect(page.getByText('PLAINTEXT-HOME')).toBeVisible();
});

test('gives up instead of reloading for ever', async ({ page, context }) => {
  await context.addCookies([{ name: 'broken', value: 'yes', url: 'http://127.0.0.1:4178' }]);
  await page.goto('');
  await enter(page);
  await expect(page.getByText('This browser cannot open the site')).toBeVisible();
});

test('says so when the browser cannot open the site', async ({ page }) => {
  await page.addInitScript(() => delete Navigator.prototype.serviceWorker);
  await page.goto('');
  await expect(page.getByText('This browser cannot open the site')).toBeVisible();
  await expect(field(page)).toBeHidden();
});

// A service worker in Safari on an iPad reads a stored CryptoKey back as null.
test('keeps the key as plain bytes', async ({ page }) => {
  await open(page);
  const kinds = await page.evaluate(() => new Promise(resolve => {
    const opening = indexedDB.open('site-lock');
    opening.onsuccess = () => {
      const all = opening.result.transaction('keys').objectStore('keys').getAll();
      all.onsuccess = () => resolve(all.result.flatMap(Object.values).map(value => value.constructor.name));
    };
  }));
  expect(kinds).toEqual(['ArrayBuffer', 'String']);
});
