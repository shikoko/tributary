// The README's screenshots, taken in the browser preview from the demo repositories, so
// they can be taken again whenever the interface changes:
//
//   npm run preview:build && node tools/preview/screenshots.mjs [<folder>] [--only <name>,…]
//
// They're written to docs/images (or <folder>) at twice the size, for sharp screens. The
// README's opening image and the social preview are made from the overview (hero.html). The
// demos are made up (people, history, pull requests), so nobody's own details show.
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import first from "./screenshots/first.mjs";
import later from "./screenshots/later.mjs";
import { browser, locks, only, out, preview, settle } from "./screenshots/session.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** Each screenshot, by its file's name: the first ones, then the later ones. */
const shots = { ...first, ...later };

/**
 * The README's opening image (hero.png, at twice the size) and the social preview
 * (social-preview.png, for the repository's settings): Tributary's icon, name and tagline
 * beside the overview screenshot.
 */
async function hero() {
  const root = join(here, "..", "..");
  const data = (file, type) => `data:${type};base64,${readFileSync(file).toString("base64")}`;
  const html = readFileSync(join(here, "hero.html"), "utf8")
    .replace("{{font}}", data(join(root, "node_modules", "@fontsource-variable", "google-sans", "files", "google-sans-latin-full-normal.woff2"), "font/woff2"))
    .replace("{{icon}}", data(join(root, "src-tauri", "icons", "128x128@2x.png"), "image/png"))
    .replace("{{shot}}", data(join(out, "overview.png"), "image/png"));
  for (const [name, scale] of [
    ["hero", 2],
    ["social-preview", 1],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: scale });
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    await settle(page, 300);
    await page.screenshot({ path: join(out, `${name}.png`) });
    await page.close();
  }
}

/** Shots whose hover is part of the picture. */
const HOVERED = new Set(["blame", "compare", "merge-check"]);

let failed = 0;
for (const [name, shoot] of Object.entries(shots)) {
  if (only && !only.has(name)) continue;
  try {
    const page = await shoot();
    // No focus rings or hover states left from clicking (blame shows its hover on purpose).
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    if (!HOVERED.has(name)) await page.mouse.move(900, 18);
    await settle(page, 400);
    await page.screenshot({ path: join(out, `${name}.png`) });
    await page.close();
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failed++;
    console.error(`  ✗ ${name}\n      ${String(error).split("\n").join("\n      ")}`);
  }
}
if (!only || only.has("overview") || only.has("hero")) {
  try {
    await hero();
    console.log("  ✓ hero, social-preview");
  } catch (error) {
    failed++;
    console.error(`  ✗ hero\n      ${String(error).split("\n").join("\n      ")}`);
  }
}
await browser.close();
await preview.close?.();
await locks.close?.();
rmSync(join(tmpdir(), "tributary-docs"), { recursive: true, force: true });
console.log(failed ? `${failed} failed` : `Saved to ${out}`);
process.exit(failed ? 1 : 0);
