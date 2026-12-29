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

/** Branches off the older history that are only on origin: how many commits below its newest each starts, and its one commit. */
const ON_ORIGIN = {
  "feature/reminders": [9, "Remind people about a note"],
  "fix/paste-images": [21, "Keep an image's size when it's pasted"],
  "feature/handwriting": [34, "Draw in a note with a pen"],
  "docs/first-steps": [47, "Explain how to make a first note"],
  "feature/tables": [58, "Add tables to notes"],
  "fix/lost-cursor": [73, "Keep the cursor's place when a note reloads"],
  "feature/maps": [86, "Show where a note was written on a map"],
  "feature/translations": [104, "Ask for the app's language on the first start"],
  "fix/print-margins": [117, "Leave room at the edges of a printed note"],
  "feature/widgets": [131, "Show today's notes on the home screen"],
};

/** The branches addBranchesOnOrigin adds, by the names they have here: origin/feature/reminders. */
export const BRANCHES_ON_ORIGIN = Object.keys(ON_ORIGIN).map((branch) => `origin/${branch}`);

/** Adds branches of one commit each that are only on origin to `folder`, all down the older history (150 commits of it or more). */
export function addBranchesOnOrigin(folder) {
  const people = Object.values(PEOPLE);
  const commits = Object.entries(ON_ORIGIN).map(([branch, [below, message]], index) => {
    const [from, time] = execFileSync("git", ["-C", folder, "log", "-1", "--format=%H %ct", `${OLDER_BRANCH}~${below}`], { encoding: "utf8" }).trim().split(" ");
    const [name, email] = people[(index * 2 + 1) % people.length];
    const by = `${name} <${email}> ${Number(time) + 3600} +0100`;
    const text = `${message}\n`;
    return `commit refs/remotes/origin/${branch}\nauthor ${by}\ncommitter ${by}\ndata ${Buffer.byteLength(message)}\n${message}\nfrom ${from}\nM 100644 inline docs/${branch.split("/")[1]}.md\ndata ${Buffer.byteLength(text)}\n${text}\n`;
  });
  execFileSync("git", ["-C", folder, "fast-import", "--quiet"], { input: commits.join(""), env: gitEnv("/dev/null") });
}
