// The release notes' pictures in the app (src/lib/whatsNew.ts): the newest releases' are
// built in, and older ones load from GitHub, at their release's tag, when What's New shows
// them. Building every one in made the installers 17 MB bigger, and a release's worth
// more each time.
//
// A Vite plugin with a module of its own, `virtual:release-pictures`: `builtIn`, the built-in
// pictures' addresses in the app by their path in docs/release-notes ("v0.26.0/fedora.webp"),
// and `pictures`, every picture's path there.
import { readdirSync } from "node:fs";
import { join } from "node:path";

/** How many releases, newest first, have their pictures built in. */
export const BUILT_IN = 3;
const ID = "virtual:release-pictures";
const PICTURE = /\.(webp|png|gif)$/;

/** -1, 0 or 1, comparing "0.10.2" with "0.9.0" by numbers. */
export function compareVersions(a, b) {
  const parts = (version) => version.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

/**
 * From what's in docs/release-notes (`notes`: the versions with notes, like "0.26.0";
 * `files`: each picture's path, like "v0.26.0/fedora.webp"), the pictures to build in: those
 * of the `keep` newest versions.
 */
export function builtIn(notes, files, keep = BUILT_IN) {
  const newest = new Set([...notes].sort((a, b) => compareVersions(b, a)).slice(0, keep));
  return files.filter((file) => newest.has(file.split("/")[0].slice(1)));
}

/** The release notes' versions and pictures, from the folder. */
export function readNotes(folder) {
  const entries = readdirSync(folder, { withFileTypes: true });
  const notes = entries.filter((entry) => entry.isFile() && /^v.+\.md$/.test(entry.name)).map((entry) => entry.name.slice(1, -3));
  const files = entries
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("v"))
    .flatMap((entry) => readdirSync(join(folder, entry.name)).filter((name) => PICTURE.test(name)).map((name) => `${entry.name}/${name}`))
    .sort();
  return { notes, files };
}

/** The module's code: each built-in picture (in `folder`) imported for its address, and the list of all. */
export function moduleCode(folder, kept, files) {
  // A full path, with forward slashes on Windows too, as Vite takes them.
  const where = (file) => `${folder.replace(/\\/g, "/")}/${file}?url`;
  const imports = kept.map((file, index) => `import p${index} from ${JSON.stringify(where(file))};`);
  const entries = kept.map((file, index) => `  ${JSON.stringify(file)}: p${index},`);
  return [...imports, "export const builtIn = {", ...entries, "};", `export const pictures = ${JSON.stringify(files)};`, ""].join("\n");
}

/** The plugin, for vite.config.ts. */
export function releasePictures() {
  let folder = "";
  return {
    name: "release-pictures",
    configResolved(config) {
      folder = join(config.root, "docs", "release-notes");
    },
    resolveId(id) {
      return id === ID ? `\0${ID}` : null;
    },
    load(id) {
      if (id !== `\0${ID}`) return null;
      const { notes, files } = readNotes(folder);
      return moduleCode(folder, builtIn(notes, files), files);
    },
  };
}
