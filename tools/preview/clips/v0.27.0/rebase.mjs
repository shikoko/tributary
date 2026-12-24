// 0.27.0's scene of rebasing onto a commit from its menu (see clips/v0.27.0.mjs).
import { execFileSync } from "node:child_process";
import { cpSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { press, rest } from "./common.mjs";

/** 16:10, high enough for the whole menu. */
const WINDOW = { width: 1040, height: 650 };
const BRANCH = "fix/print-margins";

/** A copy of the notebook, so the other scenes' stays as it is, on a branch with a commit of its own that main's last four came after. */
function onBranch(notebook) {
  const folder = join(dirname(notebook), "rebasing", "notebook");
  cpSync(notebook, folder, { recursive: true });
  const maya = { GIT_AUTHOR_NAME: "Maya Chen", GIT_AUTHOR_EMAIL: "maya@example.com", GIT_COMMITTER_NAME: "Maya Chen", GIT_COMMITTER_EMAIL: "maya@example.com" };
  const git = (...args) => execFileSync("git", ["-C", folder, "-c", "commit.gpgsign=false", ...args], { env: { ...process.env, ...maya } });
  // Its own changes and stash out of the way, and its submodule, which main's commits move on.
  git("stash", "push", "-q", "--include-untracked");
  git("stash", "clear");
  git("submodule", "--quiet", "deinit", "--force", "--all");
  git("checkout", "-q", "-b", BRANCH, "main~4");
  writeFileSync(join(folder, "print-margins.css"), "@page { margin: 18mm; }\n");
  git("add", "print-margins.css");
  git("commit", "-q", "-m", "Give printed notes wider margins");
  return folder;
}

export default {
  /**
   * main has moved on since the branch started. A right-click on its latest commit says the
   * branch would go on top of it without conflicts, and does it: the branch's commit is above
   * main's now.
   */
  async "rebase-onto-a-commit"({ open, point, pause, demos, record }) {
    // No cards over the commits the pointer passes.
    const page = await open(onBranch(demos.notebook), { ...WINDOW, storage: { "tributary.previews": false, "tributary.sidebar.open": false } });
    const target = page.locator(".commit-row", { hasText: "Prepare the 0.3 release notes" }).first().locator(".summary");
    const rebase = page.getByRole("menuitem", { name: `Rebase ${BRANCH} onto this commit` });
    // Selected already, so its details don't push the list aside as the menu opens.
    await target.click();
    await page.locator(".details", { hasText: "Prepare the 0.3 release notes" }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(900);
    const away = { x: WINDOW.width * 0.45, y: WINDOW.height * 0.75 };
    await rest(page, away);
    await record(page, { x: 0, y: 0, ...WINDOW }, async () => {
      await pause(page, 900);
      await point(page, target);
      await pause(page, 300);
      await page.mouse.click(page.pointerAt.x, page.pointerAt.y, { button: "right" });
      await rebase.locator(".menu-detail", { hasText: "no conflicts expected" }).waitFor({ timeout: 10_000 });
      await pause(page, 900);
      await press(page, point, pause, rebase, 0);
      await page.locator(".toast", { hasText: `Rebased ${BRANCH}` }).waitFor({ timeout: 15_000 });
      await point(page, away);
      await pause(page, 2400);
    }, { fadeBack: true, width: 940 });
    await page.close();
  },
};
