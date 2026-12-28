// Gives Quarto back the readable site, so that rendering one page updates it.
const site = Deno.env.get("QUARTO_PROJECT_OUTPUT_DIR")!;
const readable = ".quarto/site-lock";

const exists = (path: string) => {
  try {
    return !!Deno.statSync(path);
  } catch {
    return false;
  }
};

if (exists(`${site}/site-lock.json`)) {
  if (exists(readable)) {
    Deno.removeSync(site, { recursive: true });
    Deno.renameSync(readable, site);
  } else if (Deno.env.get("QUARTO_PROJECT_RENDER_ALL")) {
    Deno.removeSync(site, { recursive: true });
  } else {
    console.error("site-lock: there is no readable copy of the site to update. Run `quarto render` for the whole project first.");
    Deno.exit(1);
  }
}
