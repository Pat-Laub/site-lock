const [input, output] = Deno.args;
const password = Deno.env.get("SITE_PASSWORD")?.trim();
if (!input || !output || !password) {
  console.error("usage: SITE_PASSWORD=... quarto run lock.ts <site> <locked-site>");
  Deno.exit(1);
}
const here = new URL(".", import.meta.url).pathname;
const iterations = 600_000;
const utf8 = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const salt = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode("site-lock:" + (Deno.env.get("SITE_NAME") ?? "")))).slice(0, 16);

const base = await crypto.subtle.importKey("raw", utf8.encode(password), "PBKDF2", false, ["deriveBits"]);
const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, 512);
const content = await crypto.subtle.importKey("raw", bits.slice(0, 32), "AES-GCM", false, ["encrypt"]);
const names = await crypto.subtle.importKey("raw", bits.slice(32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
const hmac = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.sign("HMAC", names, data));

// The IV depends on the path and contents, so an unchanged file encrypts to the same bytes.
async function encrypt(path: string, data: Uint8Array) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const iv = (await hmac(new Uint8Array([...utf8.encode("iv:" + path + "\0"), ...digest]))).slice(0, 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, content, data));
  const out = new Uint8Array(12 + sealed.length);
  out.set(iv);
  out.set(sealed, 12);
  return out;
}

async function* walk(dir: string, prefix = ""): AsyncGenerator<string> {
  for await (const entry of Deno.readDir(dir + "/" + prefix)) {
    if (entry.name === ".DS_Store" || entry.name === ".git") continue;
    if (entry.isDirectory) yield* walk(dir, prefix + entry.name + "/");
    else yield prefix + entry.name;
  }
}

await Deno.mkdir(output + "/locked", { recursive: true });
let count = 0;
for await (const path of walk(input)) {
  const name = Array.from((await hmac(utf8.encode(path))).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  await Deno.writeFile(`${output}/locked/${name}`, await encrypt(path, await Deno.readFile(`${input}/${path}`)));
  count++;
}
await Deno.writeTextFile(output + "/lock.json", JSON.stringify({
  salt: b64(salt), iterations, check: b64(await encrypt("check", utf8.encode("site-lock"))),
}));
await Deno.copyFile(here + "sw.js", output + "/sw.js");
await Deno.copyFile(here + "login.html", output + "/index.html");
await Deno.copyFile(here + "login.html", output + "/404.html");
await Deno.writeTextFile(output + "/.nojekyll", "");
console.log(`Locked ${count} files.`);
