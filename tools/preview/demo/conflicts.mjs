// A merge that stops in the notebook, for the README's screenshot and recording of conflicts:
// store.ts, with two conflicts, and a picture each side drew its own way.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { coin } from "./files.mjs";

/** Merges feature/storage-v4, Priya's, into main in `folder`; `git` runs git in it, as Maya unless told who. */
export function stopMerge(folder, git, priya) {
  const store = join(folder, "src", "store.ts");
  const before = readFileSync(store, "utf8");
  const opened = `createIndex("updatedAt", "updatedAt");\n`;
  if (!before.includes(opened)) throw new Error("store.ts isn't how this merge expects it");
  /** What one side did to the storage, and its coin. */
  const change = (version, pageSize, name, shiny) => {
    const also = `${opened}      if (oldVersion < ${version}) db.createObjectStore("${name}", { keyPath: "id" });\n`;
    writeFileSync(store, before.replace("const VERSION = 2;", `const VERSION = ${version};`).replace("const PAGE_SIZE = 200;", `const PAGE_SIZE = ${pageSize};`).replace(opened, also));
    mkdirSync(join(folder, "assets"), { recursive: true });
    writeFileSync(join(folder, "assets", "coin.png"), coin(shiny));
    git(folder, ["add", "src/store.ts", "assets/coin.png"]);
  };
  git(folder, ["stash", "push", "-q", "--include-untracked"]);
  git(folder, ["submodule", "update", "-q"]);
  git(folder, ["switch", "-q", "-c", "feature/storage-v4"], priya);
  change(4, 250, "trash", true);
  git(folder, ["commit", "-q", "-m", "Keep deleted notes in a trash"], priya);
  git(folder, ["switch", "-q", "main"]);
  change(3, 500, "drafts", false);
  git(folder, ["commit", "-q", "-m", "Save drafts as you type"]);
  try {
    git(folder, ["merge", "feature/storage-v4"]);
  } catch {
    // It stops with the conflicts, as it should.
  }
}
