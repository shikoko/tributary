// Writes the website's copy of the app's themes, site/js/app-themes.js, from the app's own
// (src/lib/themes/site.ts and what it uses):
//
//     npm run site:themes
//
// The website is plain files, with nothing built when it's published, so what this writes is
// kept in the repository. src/lib/themes/site.test.ts fails when the two don't match any
// more: run this again.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const FROM = `${root}src/lib/themes/site.ts`;
const TO = `${root}site/js/app-themes.js`;
const HEADER = `/* The app's colour themes, for the Themes window on this page: written by \`npm run site:themes\`
   from src/lib/themes/site.ts. Don't change it here. Catppuccin's colours are MIT-licensed,
   Copyright (c) 2021 Catppuccin (src/lib/themes/catppuccin-LICENSE.txt has the licence). */
`;

const english = JSON.parse(readFileSync(`${root}src/i18n/locales/en.json`, "utf8"));

/** The app's translations, all of them, aren't needed for a few names: each \`t("…")\` becomes its English words. */
const inEnglish = {
  name: "in-english",
  enforce: "pre",
  resolveId: (id) => (/(^|\/)i18n$/.test(id) ? "\0i18n" : undefined),
  load: (id) => (id === "\0i18n" ? "export const t = (key) => key;" : undefined),
  transform(code, id) {
    if (!/\/src\/.*\.ts$/.test(id)) return undefined;
    return code.replace(/\bt\("([\w.-]+)"\)/g, (_, key) => {
      if (!(key in english)) throw new Error(`${id}: en.json has no "${key}"`);
      return JSON.stringify(english[key]);
    });
  },
};

const [{ output }] = await build({
  configFile: false,
  root,
  logLevel: "warn",
  publicDir: false,
  plugins: [inEnglish],
  build: { write: false, minify: false, target: "es2022", lib: { entry: FROM, formats: ["es"], fileName: "app-themes" } },
});
writeFileSync(TO, HEADER + output[0].code);
console.log(`Wrote site/js/app-themes.js (${Math.round(output[0].code.length / 1000)} kB)`);
