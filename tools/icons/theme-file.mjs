// Renders the icon of a theme's file (src-tauri/icons/theme-file.svg) at every size Windows
// shows files in, into theme-file.ico, which the installer gives .tributary-theme files
// (src-tauri/windows/hooks.nsh). Linux shows the SVG itself.
//
//   node tools/icons/theme-file.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const icons = resolve(import.meta.dirname, "..", "..", "src-tauri", "icons");
const { chromium } = createRequire(import.meta.url)("playwright");
const SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 256];

const svg = readFileSync(join(icons, "theme-file.svg"), "utf8");
const browser = await chromium.launch();
const pictures = [];
for (const size of SIZES) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  pictures.push(await page.screenshot({ omitBackground: true }));
  await page.close();
}
await browser.close();

// An .ico: how many pictures, then for each its size and where it is, then the pictures (PNGs).
const head = Buffer.alloc(6 + 16 * SIZES.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(SIZES.length, 4);
let at = head.length;
SIZES.forEach((size, index) => {
  const entry = 6 + 16 * index;
  // 256 is written as 0.
  head.writeUInt8(size % 256, entry);
  head.writeUInt8(size % 256, entry + 1);
  head.writeUInt16LE(1, entry + 4);
  head.writeUInt16LE(32, entry + 6);
  head.writeUInt32LE(pictures[index].length, entry + 8);
  head.writeUInt32LE(at, entry + 12);
  at += pictures[index].length;
});
writeFileSync(join(icons, "theme-file.ico"), Buffer.concat([head, ...pictures]));
console.log(`Rendered theme-file.ico at ${SIZES.join(", ")} pixels`);
