const scope = new URL(self.registration.scope);
const types = {
  html: "text/html; charset=utf-8", css: "text/css", js: "text/javascript", mjs: "text/javascript",
  json: "application/json", map: "application/json", webmanifest: "application/manifest+json",
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon", mp4: "video/mp4", webm: "video/webm",
  mp3: "audio/mpeg", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
  txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", wasm: "application/wasm",
};

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = decodeURIComponent(url.pathname.slice(scope.pathname.length));
  if (path === "lock.json" || path === "sw.js" || path.startsWith("locked/")) return;
  e.respondWith(serve(e.request, path === "" || path.endsWith("/") ? path + "index.html" : path));
});

function store(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("site-lock", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = fn(open.result.transaction("keys", mode).objectStore("keys"));
      request.onsuccess = () => { open.result.close(); resolve(request.result); };
      request.onerror = () => { open.result.close(); reject(request.error); };
    };
  });
}

async function serve(request, path) {
  const keys = await store("readonly", (s) => s.get(scope.pathname));
  if (!keys) return fetch(request);
  const mac = await crypto.subtle.sign("HMAC", keys.names, new TextEncoder().encode(path));
  const name = Array.from(new Uint8Array(mac).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  const locked = await fetch(new URL("locked/" + name, scope));
  if (!locked.ok) {
    const lock = await fetch(new URL("lock.json", scope), { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (lock && lock.check !== keys.check) {
      await store("readwrite", (s) => s.delete(scope.pathname));
      return fetch(request);
    }
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });
  }
  const data = await locked.arrayBuffer();
  const body = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12) }, keys.content, data.slice(12));
  const headers = {
    "Content-Type": types[path.split(".").pop().toLowerCase()] || "application/octet-stream",
    "Accept-Ranges": "bytes",
  };
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("Range") || "");
  if (!range) return new Response(body, { headers });
  const start = Number(range[1]);
  const end = Math.min(range[2] ? Number(range[2]) : Infinity, body.byteLength - 1);
  headers["Content-Range"] = `bytes ${start}-${end}/${body.byteLength}`;
  return new Response(body.slice(start, end + 1), { status: 206, headers });
}
