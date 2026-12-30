// Encrypts the rendered site and puts a login page at each address.
const site = Deno.env.get("QUARTO_PROJECT_OUTPUT_DIR")!;
const password = Deno.env.get("SITE_PASSWORD")?.trim();
const readable = ".quarto/site-lock";
const locked = ".quarto/site-lock-new";
const iterations = 600_000;
// GitHub Pages reads these itself.
const unencrypted = ["CNAME", ".nojekyll"];
// Published fonts and libraries, which hide nothing. Browsers load them ahead of images,
// unless the service worker does it. It has the same rule.
const isPublic = (path: string) =>
  /\.(woff2?|ttf|otf)$/.test(path) || (path.startsWith("site_libs/") && !path.endsWith(".html"));

function stop(message: string): never {
  console.error("site-lock: " + message);
  Deno.exit(1);
}

function isPreview() {
  try {
    return Number(Deno.readTextFileSync(".quarto/preview/lock")) === Deno.ppid;
  } catch {
    return false;
  }
}

if (isPreview()) {
  console.log("site-lock: the preview is not locked.");
  Deno.exit();
}
if (Deno.realPathSync(site) === Deno.realPathSync(".")) {
  stop("this project renders beside its sources. Make it a website, or give it an `output-dir`.");
}
if (!password) {
  stop("the site is NOT locked. Set SITE_PASSWORD, for example in a file called _environment.local.");
}

const utf8 = new TextEncoder();
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const sha256 = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", data));

// The salt stays the same between renders, or everyone would have to log in again after each one.
// Change its label when the format changes, so that browsers fetch the new service worker.
const project = Deno.cwd().split(/[\\/]/).pop()!;
const salt = (await sha256(utf8.encode("site-lock-libs:" + project))).slice(0, 16);
const secret = await crypto.subtle.importKey("raw", utf8.encode(password), "PBKDF2", false, ["deriveBits"]);
const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, secret, 512);
const contentKey = await crypto.subtle.importKey("raw", bits.slice(0, 32), "AES-GCM", false, ["encrypt"]);
const nameKey = await crypto.subtle.importKey("raw", bits.slice(32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
const hmac = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.sign("HMAC", nameKey, data));

async function lockedName(path: string) {
  const digest = await hmac(utf8.encode(path.normalize()));
  return Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The IV comes from the path and contents, so an unchanged file is not a change to publish.
async function encrypt(path: string, data: Uint8Array) {
  const iv = (await hmac(new Uint8Array([...utf8.encode(`iv:${path}\0`), ...await sha256(data)]))).slice(0, 12);
  return new Uint8Array(await new Blob([iv, await crypto.subtle.encrypt({ name: "AES-GCM", iv }, contentKey, data)]).arrayBuffer());
}

// A host cannot compress encrypted files, so do it first.
const compress = async (data: Uint8Array) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());

function* walk(folder = ""): Generator<string> {
  for (const entry of Deno.readDirSync(`${site}/${folder}`)) {
    const path = folder + entry.name;
    if (Deno.statSync(`${site}/${path}`).isDirectory) yield* walk(path + "/");
    else yield path;
  }
}

function put(path: string, data: Uint8Array) {
  Deno.mkdirSync(`${locked}/${path}`.replace(/[^/]*$/, ""), { recursive: true });
  Deno.writeFileSync(`${locked}/${path}`, data);
}

const remove = (path: string) => {
  try {
    Deno.removeSync(path, { recursive: true });
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
};

const exists = (path: string) => {
  try {
    return Deno.statSync(`${site}/${path}`).isFile;
  } catch {
    return false;
  }
};

// What a page starts with, for its login page to fetch while the password is typed.
// Safari fetches a file again unless this gives the type that the page will use it as.
async function headStart(page: string) {
  const read = (path: string) => Deno.readTextFileSync(`${site}/${path}`);
  const pathOf = (url: URL) => decodeURIComponent(url.pathname.slice(1)).normalize();
  const here = new URL(encodeURI(page), "http://site/");
  const files = new Set([here.href]);
  for (const [tag, address] of read(page).matchAll(/<(?:link|script)\b[^>]*?\s(?:href|src)="([^"]+)"[^>]*>/g)) {
    if (tag.startsWith("<script") || /\srel="(stylesheet|preload)"/.test(tag)) files.add(new URL(address, here).href);
  }
  for (const file of files) {
    const path = pathOf(new URL(file));
    if (!path.endsWith(".css") || !exists(path)) continue;
    for (const [, font] of read(path).matchAll(/url\(["']?([^"')]+\.woff2?\b[^"')]*)/g)) files.add(new URL(font, file).href);
  }
  const top = "../".repeat(page.split("/").length - 1);
  let links = "";
  for (const file of files) {
    const url = new URL(file), path = pathOf(url);
    if (url.host !== here.host || !exists(path)) continue;
    const address = isPublic(path) ? url.pathname.slice(1) + url.search : "site-lock/" + await lockedName(path);
    const kind = !isPublic(path) ? "" : /\.(css|js|woff2?)$/.exec(path)?.[1];
    const type = { css: 'as="style"', js: 'as="script"', woff: 'as="font" crossorigin', woff2: 'as="font" crossorigin' }[kind || ""];
    links += `<link rel="preload" ${type ?? 'as="fetch" crossorigin'} href="${top}${address}">`;
  }
  return links;
}

const login = Deno.readTextFileSync(new URL("login.html", import.meta.url));
let count = 0;
remove(locked);
for (const path of walk()) {
  const data = Deno.readFileSync(`${site}/${path}`);
  if (unencrypted.includes(path) || isPublic(path)) {
    put(path, data);
    continue;
  }
  put("site-lock/" + await lockedName(path), await encrypt(path, await compress(data)));
  if (path.endsWith(".html")) {
    const links = await headStart(path);
    put(path, utf8.encode(login.replace("<template>", () => "<template>" + links)));
  }
  count++;
}
if (!exists("index.html")) put("index.html", utf8.encode(login));
put("404.html", utf8.encode(login));
put(".nojekyll", new Uint8Array());
put("site-lock.js", Deno.readFileSync(new URL("site-lock.js", import.meta.url)));
const check = base64(await encrypt("check", utf8.encode("site-lock")));
put("site-lock.json", utf8.encode(JSON.stringify({ salt: base64(salt), iterations, check })));

remove(readable);
Deno.renameSync(site, readable);
Deno.renameSync(locked, site);
console.log(`site-lock: locked ${count} files.`);
