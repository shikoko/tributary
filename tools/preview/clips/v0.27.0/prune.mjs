// 0.27.0's scene of pruning branches (see clips/v0.27.0.mjs).
import { execFileSync } from "node:child_process";
import { cpSync } from "node:fs";
import { dirname, join } from "node:path";
import { BRISK, press, rest } from "./common.mjs";

/** 16:10, with room for the sidebar. */
const WINDOW = { width: 1200, height: 750 };
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

const MAYA = ["Maya Chen", "maya@example.com"];
const LENA = ["Lena Fischer", "lena@example.com"];
/** The branches: whose, how many days ago, and where they are. All but the last are merged into main. */
const BRANCHES = [
  { name: "feature/quick-capture", summary: "Save a quick note from the tray", who: MAYA, days: 2, here: true, origin: true },
  { name: "fix/empty-title", summary: "Keep notes that have no title", who: MAYA, days: 3, here: true, origin: true },
  { name: "docs/keyboard-shortcuts", summary: "List every keyboard shortcut", who: MAYA, days: 5, here: true },
  { name: "feature/note-templates", summary: "Start a note from a template", who: MAYA, days: 6, origin: true },
  { name: "feature/tag-colours", summary: "Pick a colour for each tag", who: LENA, days: 8, origin: true },
  { name: "fix/date-picker", summary: "Pick a date with the keyboard", who: MAYA, days: 9, here: true, unmerged: true },
];

/** A copy of the notebook, so the other scenes' stays as it is, with those branches in place of its own. */
function withBranches(notebook) {
  const folder = join(dirname(notebook), "pruning", "notebook");
  const origin = join(dirname(notebook), "pruning", "origin.git");
  cpSync(notebook, folder, { recursive: true });
  const git = (...args) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8" }).trim();
  cpSync(git("remote", "get-url", "origin"), origin, { recursive: true });
  git("remote", "set-url", "origin", origin);
  git("fetch", "-q", "origin");
  const tree = git("rev-parse", "main^{tree}");
  const commit = (message, [name, email], days, ...parents) => {
    const date = `${Math.floor(Date.now() / 1000 - days * 86_400)} +0000`;
    const env = { ...process.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
    return execFileSync("git", ["-C", folder, "commit-tree", tree, "-m", message, ...parents.flatMap((parent) => ["-p", parent])], { encoding: "utf8", env }).trim();
  };
  // Its own finished ones out of the way first.
  for (const name of ["feature/tags", "feature/sync", "fix/search-crash"]) git("branch", "-q", "-D", name);
  let main = commit("Merge the latest main", MAYA, 1, "main", "origin/main");
  for (const { name, summary, who, days, here, origin, unmerged } of BRANCHES) {
    const tip = commit(summary, who, days, "main~6");
    if (!unmerged) main = commit(`Merge ${name}`, MAYA, 0.9, main, tip);
    // Pushed, then those that aren't on origin any more deleted there, as after a merged pull request.
    git("push", "-q", "origin", `${tip}:refs/heads/${name}`);
    if (here) git("branch", "-q", name, tip);
    git("fetch", "-q", "origin");
    if (here) git("branch", "-q", `--set-upstream-to=origin/${name}`, name);
    if (!origin) git("push", "-q", "origin", "--delete", name);
  }
  git("update-ref", "refs/heads/main", main);
  git("push", "-q", "origin", "main", ":refs/heads/feature/onboarding");
  git("fetch", "-q", "--prune", "origin");
  return folder;
}

export default {
  /**
   * Pruning what's merged into main, from its menu: what's merged is ticked here, and the
   * heading ticks the safe ones on origin, leaving Lena's. They go from both places, and
   * Undo brings them back.
   */
  async prune({ open, point, pause, demos, record }) {
    const page = await open(withBranches(demos.notebook), WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const dialog = page.locator(".dialog", { hasText: "Prune branches" });
    const main = page.locator(".sidebar").getByText("main", { exact: true }).first();
    await main.waitFor({ timeout: 10_000 });
    await rest(page, CORNER);
    await record(
      page,
      { x: 0, y: 0, ...WINDOW },
      async () => {
        await pause(page, 400);
        await point(page, main, { pace: BRISK });
        await page.mouse.click(page.pointerAt.x, page.pointerAt.y, { button: "right" });
        await pause(page, 500);
        await press(page, point, pause, page.getByText("Rename, protect or delete"), 500);
        await press(page, point, pause, page.getByText("Delete branches merged into main…"), 0);
        await dialog.locator(".prune-row").first().waitFor({ timeout: 20_000 });
        await pause(page, 1500);
        await press(page, point, pause, dialog.getByRole("checkbox", { name: "Tick every branch that's safe to delete from origin" }), 1600);
        await press(page, point, pause, dialog.getByRole("button", { name: /^Delete \d+ here and \d+ from origin$/ }), 0);
        const undo = page.locator(".toast").getByRole("button", { name: "Undo" });
        await undo.waitFor({ timeout: 15_000 });
        await pause(page, 1800);
        await press(page, point, pause, undo, 0);
        await page.locator(".toast", { hasText: /^Restored/ }).waitFor({ timeout: 15_000 });
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 1600);
      },
      { width: 960, fadeBack: true },
    );
    await page.close();
  },
};
