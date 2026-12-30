// The service worker: answers each request with the decrypted file.
const scope = new URL(self.registration.scope);
const types = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8", json: "application/json", map: "application/json",
  webmanifest: "application/manifest+json", xml: "application/xml", txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8", pdf: "application/pdf", wasm: "application/wasm",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  avif: "image/avif", svg: "image/svg+xml", ico: "image/x-icon",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
};

// The same rule as in lock.ts.
const isPublic = (path) =>
  /\.(woff2?|ttf|otf)$/.test(path) || (path.startsWith("site_libs/") && !path.endsWith(".html"));

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || !url.href.startsWith(scope.href)) return;
  const path = decodeURIComponent(url.pathname.slice(scope.pathname.length)).normalize();
  if (/^site-lock(\.js|\.json|\/.+)$/.test(path) || isPublic(path)) return;
  event.respondWith(serve(event.request, url, path));
});

function store(mode, action) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("site-lock", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("keys");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const request = action(opening.result.transaction("keys", mode).objectStore("keys"));
      request.onsuccess = () => { opening.result.close(); resolve(request.result); };
      request.onerror = () => { opening.result.close(); reject(request.error); };
    };
  });
}

async function savedKeys() {
  // Bytes rather than a CryptoKey, which Safari on an iPad gives a service worker as null.
  const saved = await store("readonly", (keys) => keys.get(scope.pathname));
  return saved && {
    check: saved.check,
    content: await crypto.subtle.importKey("raw", saved.bits.slice(0, 32), "AES-GCM", false, ["decrypt"]),
    names: await crypto.subtle.importKey("raw", saved.bits.slice(32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
  };
}

async function decrypt(keys, path) {
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", keys.names, new TextEncoder().encode(path)));
  const name = Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const response = await fetch(new URL("site-lock/" + name, scope));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${response.status} for ${path}`);
  const data = await response.arrayBuffer();
  const zipped = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12) }, keys.content, data.slice(12));
  return new Response(new Response(zipped).body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

async function serve(request, url, path) {
  const keys = await savedKeys();
  if (!keys) return fetch(request);
  const file = path === "" || path.endsWith("/") ? path + "index.html" : path;
  const data = await decrypt(keys, file);
  if (data) return reply(request, file, data, 200);

  const lock = await fetch(new URL("site-lock.json", scope), { cache: "no-store" });
  if (lock.status === 404 || (lock.ok && (await lock.json()).check !== keys.check)) {
    await store("readwrite", (keys) => keys.delete(scope.pathname));
    if (lock.status === 404) await self.registration.unregister();
    return fetch(request);
  }

  // GitHub Pages also answers `notes` with notes.html, or with the folder's index.html.
  if (request.mode === "navigate" && file === path) {
    const page = await decrypt(keys, path + ".html");
    if (page) return reply(request, path + ".html", page, 200);
    if (await decrypt(keys, path + "/index.html")) return Response.redirect(url.pathname + "/" + url.search);
  }
  const missing = await decrypt(keys, "404.html");
  return missing ? reply(request, "404.html", missing, 404) : new Response("Not found", { status: 404 });
}

function reply(request, path, data, status) {
  const type = types[path.split(".").pop().toLowerCase()] || "application/octet-stream";
  const headers = { "Content-Type": type, "Accept-Ranges": "bytes" };
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("Range"));
  if (range) {
    const start = Number(range[1]);
    const end = Math.min(range[2] || Infinity, data.byteLength - 1);
    headers["Content-Range"] = `bytes ${start}-${end}/${data.byteLength}`;
    return new Response(data.slice(start, end + 1), { status: 206, headers });
  }
  // Text rather than a Blob, which Safari on an iPhone can lose before it shows the page.
  if (path.endsWith(".html")) data = new TextDecoder().decode(data) + `<script>(${fixPage})(${JSON.stringify(scope.href)})</script>`;
  return new Response(data, { status, headers });
}

// Runs in the page. Browsers load objects and embeds, and some of them
// downloads, without asking the service worker.
function fixPage(root) {
  sessionStorage.removeItem("siteLockTries");
  for (const old of document.querySelectorAll("object[data], embed[src]")) {
    const address = old.data || old.src;
    if (!address.startsWith(root)) continue;
    const frame = document.createElement("iframe");
    for (const { name, value } of old.attributes) {
      if (!["data", "src", "type"].includes(name)) frame.setAttribute(name, value);
    }
    frame.src = address;
    old.replaceWith(frame);
  }
  document.addEventListener("click", async (event) => {
    const link = event.target.closest?.("a[download]");
    if (!link?.href.startsWith(root) || event.defaultPrevented) return;
    event.preventDefault();
    const file = await (await fetch(link.href)).blob();
    const save = document.createElement("a");
    save.href = URL.createObjectURL(file);
    save.download = link.download || decodeURIComponent(new URL(link.href).pathname.split("/").pop());
    save.click();
    setTimeout(() => URL.revokeObjectURL(save.href), 60_000);
  });
}
