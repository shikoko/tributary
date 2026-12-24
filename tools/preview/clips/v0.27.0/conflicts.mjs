// 0.27.0's scene of fixing a merge's conflicts (see clips/v0.27.0.mjs).
import { execFileSync } from "node:child_process";
import { stopMerge } from "../../demo/conflicts.mjs";
import { BRISK, press, pressKey, rest } from "./common.mjs";

/** A small window, without the sidebar: a file's conflicts and the list beside them, 16:10 below the toolbar. */
const WINDOW = { width: 960, height: 684, storage: { "tributary.sidebar.open": false } };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

const as = (name, email) => ({ ...process.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email });
const MAYA = as("Maya Chen", "maya@example.com");
const git = (folder, args, env = MAYA) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env }).trim();

export default {
  /**
   * A merge that stopped at a picture and a file with two conflicts. Fix conflicts opens the
   * picture, and theirs is taken; the file opens by itself. Lines of both sides are ticked in
   * its first conflict, the 1 key takes mine in the next, and saving it says that both files are fixed.
   */
  async "fix-conflicts"({ open, point, pause, demos, record }) {
    const folder = demos.notebook;
    const main = git(folder, ["rev-parse", "main"]);
    stopMerge(folder, git, as("Priya Nair", "priya@example.com"));
    const page = await open(folder, WINDOW);
    try {
      await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
      const card = (number) => page.locator(".conflict-card").nth(number - 1);
      const line = (side, text) => card(1).locator(`.${side} .conflict-line`, { hasText: text });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 84, width: 960, height: 600 },
        async () => {
          await pause(page, 900);
          await press(page, point, pause, page.locator(".operation-bar").getByRole("button", { name: "Fix conflicts" }), 1300);
          await press(page, point, pause, page.locator(".conflict-whole").getByRole("button", { name: "Use theirs" }), 0);
          await card(1).waitFor({ timeout: 10_000 });
          await pause(page, 1300);
          await press(page, point, pause, line("mine", "VERSION"), 400);
          await press(page, point, pause, line("theirs", "PAGE_SIZE"), 1100);
          await press(page, point, pause, page.getByRole("button", { name: "Next conflict" }), 900);
          await pressKey(page, pause, "1");
          await pause(page, 1000);
          await press(page, point, pause, page.getByRole("button", { name: "Save and mark resolved" }), 0);
          await page.locator(".conflicts-fixed").waitFor({ timeout: 10_000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 1500);
        },
        // The files stay fixed: the end fades back to the start.
        { fadeBack: true, width: 900 },
      );
    } finally {
      await page.close();
      git(folder, ["merge", "--abort"]);
      git(folder, ["reset", "-q", "--hard", main]);
      git(folder, ["branch", "-q", "-D", "feature/storage-v4"]);
      git(folder, ["stash", "pop", "-q"]);
    }
  },
};
