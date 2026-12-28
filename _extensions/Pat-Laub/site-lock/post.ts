const site = Deno.env.get("QUARTO_PROJECT_OUTPUT_DIR")!;
if (!Deno.env.get("SITE_PASSWORD")) { console.log("No SITE_PASSWORD, site left unlocked."); Deno.exit(0); }
const tmp = site.replace(/\/$/, "") + "-locked";
const run = await new Deno.Command("quarto", { args: ["run", new URL("lock.ts", import.meta.url).pathname, site, tmp], stdout: "inherit", stderr: "inherit" }).output();
if (!run.success) Deno.exit(1);
await Deno.remove(site, { recursive: true });
await Deno.rename(tmp, site);
