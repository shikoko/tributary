// An older history for the notebook demo, whose own fits in a screen or two: for what needs a long way to scroll.
import { execFileSync } from "node:child_process";
import { days, gitEnv, now, PEOPLE } from "./common.mjs";

/** The branch the older history is on: the app's first version, before it was started over. */
export const OLDER_BRANCH = "archive/first-version";

const VERBS = ["Fix", "Speed up", "Test", "Simplify", "Document", "Tidy up"];
const PARTS = [
  "the note list", "search results", "the editor toolbar", "autosave", "the settings page", "offline mode", "the login form",
  "the sidebar", "image uploads", "link previews", "the trash folder", "note templates", "checklists", "the import wizard",
  "pinned notes", "version history", "the share dialog", "code blocks", "the command menu", "notifications", "the mobile layout",
  "error messages", "date formatting", "the build script", "undo and redo",
];

/**
 * Adds `count` commits older than the notebook's first one to `folder`, by everyone in turn, on
 * a branch of their own that shares no commit with the others (git branch -D takes them away
 * again).
 */
export function addOlderHistory(folder, count) {
  const people = Object.values(PEOPLE);
  const start = now() - days(30) - count * 5 * 3600;
  const commits = Array.from({ length: count }, (_, index) => {
    const [name, email] = people[(index * 3) % people.length];
    // Every part once for each verb before any comes back.
    const message = `${VERBS[index % VERBS.length]} ${PARTS[(index * 7) % PARTS.length]}`;
    const by = `${name} <${email}> ${start + index * 5 * 3600} +0100`;
    const text = `${message}\n`;
    return `commit refs/heads/${OLDER_BRANCH}\nauthor ${by}\ncommitter ${by}\ndata ${Buffer.byteLength(message)}\n${message}\nM 100644 inline CHANGELOG.md\ndata ${Buffer.byteLength(text)}\n${text}\n`;
  });
  execFileSync("git", ["-C", folder, "fast-import", "--quiet"], { input: commits.join(""), env: gitEnv("/dev/null") });
}
