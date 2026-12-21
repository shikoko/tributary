// The notebook demo: a small app with feature branches, merges, tags, a stash, uncommitted work, and an origin a teammate has pushed to.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { days, gitEnv, now, remote, repository, setUp } from "./common.mjs";
import { buildEditorKit, logo, themeIcons } from "./files.mjs";

const STORE = {
  indexedDb: `import { openDB, type IDBPDatabase } from "idb";
import type { Note } from "./note";

const DATABASE = "notebook";
const VERSION = 1;

let database: Promise<IDBPDatabase> | null = null;

function open(): Promise<IDBPDatabase> {
  database ??= openDB(DATABASE, VERSION, {
    upgrade(db) {
      db.createObjectStore("notes", { keyPath: "id" });
    },
  });
  return database;
}

export async function saveNote(note: Note): Promise<void> {
  const db = await open();
  await db.put("notes", note);
}

export async function loadNotes(): Promise<Note[]> {
  const db = await open();
  const notes = await db.getAll("notes");
  return notes.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteNote(id: string): Promise<void> {
  const db = await open();
  await db.delete("notes", id);
}
`,
  paged: `import { openDB, type IDBPDatabase } from "idb";
import type { Note } from "./note";

const DATABASE = "notebook";
const VERSION = 2;
/** Notes shown before scrolling; the rest load as you scroll. */
const PAGE_SIZE = 200;

let database: Promise<IDBPDatabase> | null = null;

function open(): Promise<IDBPDatabase> {
  database ??= openDB(DATABASE, VERSION, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) db.createObjectStore("notes", { keyPath: "id" });
      if (oldVersion < 2) transaction.objectStore("notes").createIndex("updatedAt", "updatedAt");
    },
  });
  return database;
}

export async function saveNote(note: Note): Promise<void> {
  const db = await open();
  await db.put("notes", note);
}

export async function loadNotes(before?: number): Promise<Note[]> {
  const db = await open();
  const range = before === undefined ? null : IDBKeyRange.upperBound(before, true);
  const notes: Note[] = [];
  let cursor = await db.transaction("notes").store.index("updatedAt").openCursor(range, "prev");
  while (cursor && notes.length < PAGE_SIZE) {
    notes.push(cursor.value);
    cursor = await cursor.continue();
  }
  return notes;
}

export async function deleteNote(id: string): Promise<void> {
  const db = await open();
  await db.delete("notes", id);
}
`,
};

export function buildNotebook(root, configFile) {
  const folder = join(root, "notebook");
  setUp(folder, configFile);
  const repo = repository(folder, { configFile, start: now() - days(6) - 3600 });
  const { run, commit } = repo;
  const branch = (name) => run(["checkout", "-q", "-b", name]);
  const checkout = (name) => run(["checkout", "-q", name]);
  const merge = (name, message, who, hours = 2) => run(["merge", "-q", "--no-ff", name, "-m", message], { who, hours });

  commit("Initial commit", "maya", 0, "README.md");
  commit("Set up the project structure", "maya", 3, "src/app.ts");
  // The editor kit as a submodule, at its first version.
  const kit = buildEditorKit(root, configFile);
  run(["-c", "protocol.file.allow=always", "submodule", "add", "-q", kit.url, "vendor/editor-kit"]);
  run(["-C", "vendor/editor-kit", "checkout", "-q", kit.ids[0]]);
  run(["add", "vendor/editor-kit"]);
  run(["commit", "-q", "-m", "Add the editor kit as a submodule"], { who: "maya", hours: 1 });
  commit("Add the note model", "sam", 3, "src/note.ts");
  run(["tag", "v0.1.0"]);
  branch("feature/sync");
  commit("Add a sync client skeleton", "diego", 5, "src/sync/client.ts");
  commit("Retry failed sync requests", "diego", 4, "src/sync/retry.ts");
  checkout("main");
  repo.write("src/store.ts", STORE.indexedDb, { append: false });
  commit("Store notes in IndexedDB", "maya", 3);
  commit("Show the last edited time on notes", "sam", 6, "src/ui/note.tsx");
  branch("fix/search-crash");
  commit("Fix a crash when searching an empty notebook", "priya", 4, "src/search.ts");
  commit("Add a regression test for empty searches", "priya", 2, "tests/search.test.ts");
  checkout("main");
  merge("fix/search-crash", "Merge pull request #12 from fix/search-crash", "maya");
  branch("feature/tags");
  commit("Add tags to the note model", "lena", 5, "src/note.ts");
  commit("Filter notes by tag", "lena", 6, "src/ui/filter.tsx");
  checkout("feature/sync");
  commit("Sync deleted notes", "diego", 3, "src/sync/deletes.ts");
  merge("main", "Merge branch 'main' into feature/sync", "diego", 3);
  checkout("main");
  commit("Update dependencies", "sam", 4, "package.json");
  checkout("feature/tags");
  commit("Colour-code tags", "lena", 5, "src/ui/tag.tsx");
  commit("Keyboard shortcut for adding tags", "lena", 3, "src/ui/shortcuts.ts");
  checkout("main");
  merge("feature/tags", "Merge pull request #15 from feature/tags", "maya", 4);
  run(["tag", "v0.2.0"]);
  checkout("feature/sync");
  commit("Resolve conflicting edits on sync", "diego", 6, "src/sync/conflicts.ts");
  commit("Document the sync protocol", "diego", 4, "docs/sync.md");
  checkout("main");
  branch("feature/export");
  commit("Export notes as Markdown", "sam", 5, "src/export/markdown.ts");
  checkout("main");
  merge("feature/sync", "Merge pull request #18 from feature/sync", "maya", 3);
  checkout("feature/export");
  commit("Export a whole notebook as a zip", "sam", 4, "src/export/zip.ts");
  // Stacked on feature/export: rebasing it moves feature/export along.
  branch("feature/export-pdf");
  commit("Export a notebook as a PDF", "sam", 3, "src/export/pdf.ts");
  checkout("main");
  repo.write("src/store.ts", STORE.paged, { append: false });
  commit("Speed up opening large notebooks", "priya", 5);
  branch("feature/themes");
  repo.write("src/ui/themes/logo.svg", logo(false), { append: false });
  repo.write("src/ui/themes/icons.css", themeIcons(false), { append: false });
  commit("Add a theme picker", "maya", 3, "src/ui/theme.tsx");
  checkout("main");
  commit("Fix the note counter in the sidebar", "lena", 2, "src/ui/sidebar.tsx");
  checkout("feature/themes");
  repo.write("src/ui/themes/logo.svg", logo(true), { append: false });
  repo.write("src/ui/themes/icons.css", themeIcons(true), { append: false });
  commit("High-contrast theme", "maya", 2, "src/ui/themes/contrast.ts");
  checkout("main");
  // A newer editor kit, recorded by Priya.
  run(["-C", "vendor/editor-kit", "checkout", "-q", kit.ids[2]]);
  run(["add", "vendor/editor-kit"]);
  run(["commit", "-q", "-m", "Use the editor kit's faster rendering"], { who: "priya", hours: 1 });
  repo.write("src/ui/sidebar.tsx", "collapsible sidebar experiment\n");
  run(["stash", "push", "-q", "-m", "Try a collapsible sidebar"], { who: "lena", hours: 1 });
  commit("Prepare the 0.3 release notes", "sam", 1.5, "CHANGELOG.md");

  // Published up to the commit before last; a teammate has pushed since.
  const origin = remote(root, "notebook", configFile);
  run(["remote", "add", "origin", origin]);
  run(["push", "-q", "origin", "main~1:refs/heads/main", "feature/export"]);
  run(["fetch", "-q", "origin"]);
  run(["branch", "-q", "--set-upstream-to=origin/main", "main"]);
  run(["branch", "-q", "--set-upstream-to=origin/feature/export", "feature/export"]);
  const teammate = join(root, "remotes", "notebook-teammate");
  rmSync(teammate, { recursive: true, force: true });
  execFileSync("git", ["clone", "-q", origin, teammate], { env: gitEnv(configFile) });
  const priya = repository(teammate, { configFile, start: now() - 3600 });
  priya.run(["commit", "-q", "--allow-empty", "-m", "Tidy up the settings screen"], { who: "priya" });
  priya.run(["push", "-q", "origin", "main", "HEAD:refs/heads/feature/onboarding"]);
  // Priya brings the latest main into feature/export with a merge on the remote: after a
  // fetch, the local feature/export is a commit behind its upstream.
  priya.run(["checkout", "-q", "feature/export"]);
  priya.run(["merge", "-q", "--no-ff", "-m", "Merge the latest main into feature/export", "main"], { who: "priya" });
  priya.run(["push", "-q", "origin", "feature/export"]);

  // The editor kit here is still at its first version, as after a pull that didn't
  // update submodules.
  run(["-C", "vendor/editor-kit", "checkout", "-q", kit.ids[0]]);

  // Uncommitted work: a staged file, a changed file and a new one. None of it is in the
  // way of checking out another branch.
  repo.write("src/ui/onboarding/welcome.tsx", "welcome\n");
  run(["add", "src/ui/onboarding/welcome.tsx"]);
  repo.write("README.md", "\n## Onboarding\n\nA short tour on first launch.\n");
  repo.write("src/ui/onboarding/tour.tsx", "tour\n");
  return folder;
}
