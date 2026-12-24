// The smoke test: rebasing the checked-out branch from a menu: onto any commit, from the
// commit's own, and onto a branch, from its label's.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { demoEnv } from "../../demo.mjs";

export default async function ({ page, demos, step, expect, accessible, dismissToast, row, openNotebook }) {
  await openNotebook();
  // As Maya, with the demos' settings: not as whoever runs the test, nor signed as them.
  const maya = { GIT_AUTHOR_NAME: "Maya Chen", GIT_AUTHOR_EMAIL: "maya@example.com", GIT_COMMITTER_NAME: "Maya Chen", GIT_COMMITTER_EMAIL: "maya@example.com" };
  const git = (...args) => execFileSync("git", ["-C", demos.notebook, "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", env: { ...process.env, ...demoEnv(demos), ...maya } }).trim();
  /** The same for what changes the files: again for a few seconds when the app, reading the repository, holds one of git's locks right then. */
  const change = async (...args) => {
    for (let tries = 0; ; tries++) {
      try {
        return git(...args);
      } catch (error) {
        if (tries >= 20 || !String(error.stderr).includes(".lock")) throw error;
        await page.waitForTimeout(150);
      }
    }
  };
  const branchWith = async (name, file, text, message) => {
    await change("checkout", "-q", "-b", name, start);
    writeFileSync(join(demos.notebook, file), text);
    await change("add", file);
    await change("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };

  // Two branches with a commit each, started before main's last four: one that goes on top of
  // them cleanly, and one that changes what "Fix the note counter in the sidebar" did. The
  // demo's own changes are out of the way, as they'd be in a rebase's.
  const start = git("rev-parse", "main~4");
  const COUNTER = "Fix the note counter in the sidebar";
  const counter = git("rev-parse", `:/${COUNTER}`);
  await change("stash", "push", "-q", "--include-untracked");
  await change("stash", "drop", "-q");
  await branchWith("try/sidebar-count", "src/ui/sidebar.tsx", "export const Sidebar = () => null;\n", "Try the sidebar without a count");
  const own = await branchWith("fix/print-margins", "print-margins.css", "@page { margin: 18mm; }\n", "Give printed notes wider margins");
  await page.keyboard.press("F5");
  await row("Give printed notes wider margins").waitFor({ timeout: 15_000 });

  const menu = page.locator(".context-menu").first();
  const submenu = menu.locator(".context-menu");
  const rebaseHere = page.getByRole("menuitem", { name: /^Rebase \S+ onto this commit/ });
  const openMenu = async (summary) => {
    await row(summary).locator(".summary").click({ button: "right" });
    await menu.waitFor({ timeout: 5000 });
  };
  const closeMenu = async () => {
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached", timeout: 5000 });
  };
  const toast = (text) => page.locator(".toast", { hasText: text });

  await step("rebases the checked-out branch onto any commit from its menu, once it says it won't conflict, and undoes it", async () => {
    await openMenu(COUNTER);
    await rebaseHere.locator(".menu-detail", { hasText: "1 commit to replay, no conflicts expected" }).waitFor({ timeout: 15_000 });
    const labels = await menu.locator(".menu-label").allInnerTexts();
    const at = labels.indexOf("Rebase fix/print-margins onto this commit");
    expect(at > 0 && labels[at - 1] === "Cherry-pick onto fix/print-margins", `the menu has ${labels.join(", ")}`);
    await accessible("a commit's menu, with a rebase onto it", page, { within: ".context-menu" });
    await rebaseHere.click();
    await toast(`Rebased fix/print-margins onto ${counter.slice(0, 7)}`).waitFor({ timeout: 15_000 });
    expect(git("rev-parse", "fix/print-margins^") === counter, "the branch doesn't start from that commit");
    expect(git("log", "-1", "--format=%s", "fix/print-margins") === "Give printed notes wider margins", "its commit isn't on top");
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    for (const until = Date.now() + 15_000; git("rev-parse", "fix/print-margins") !== own; ) {
      expect(Date.now() < until, "Undo didn't put the branch back");
      await page.waitForTimeout(200);
    }
    await row("Give printed notes wider margins").locator(".sha", { hasText: own.slice(0, 7) }).waitFor({ timeout: 15_000 });
    await dismissToast();
  });

  await step("says there's nothing to rebase onto a commit the branch already has", async () => {
    await openMenu("Document the sync protocol");
    await rebaseHere.locator(".menu-detail", { hasText: "Already on top of it: nothing to rebase" }).waitFor({ timeout: 5000 });
    expect(await rebaseHere.isDisabled(), "it can be picked all the same");
    await closeMenu();
    // Nor onto itself, which goes without saying.
    await openMenu("Give printed notes wider margins");
    expect(await rebaseHere.isDisabled(), "the checked-out commit can be rebased onto itself");
    expect((await rebaseHere.locator(".menu-detail").count()) === 0, "the checked-out commit's says something under it");
    await closeMenu();
  });

  await step("rebases onto a branch from Merge or rebase in its label's menu, with the keyboard", async () => {
    await page.locator('.commit-row .ref-pill[data-hint^="Branch main"]').first().click({ button: "right" });
    await menu.waitFor({ timeout: 5000 });
    await page.keyboard.press("m");
    const focused = () => page.evaluate(() => document.activeElement?.closest(".menu-item")?.querySelector(".menu-label")?.textContent ?? "nothing");
    expect((await focused()) === "Merge or rebase", `"m" went to "${await focused()}"`);
    await page.keyboard.press("ArrowRight");
    await submenu.waitFor({ timeout: 5000 });
    await page.keyboard.press("r");
    expect((await focused()) === "Rebase fix/print-margins onto main", `"r" went to "${await focused()}"`);
    await page.keyboard.press("Enter");
    await toast("Rebased fix/print-margins onto main").waitFor({ timeout: 15_000 });
    expect(git("rev-parse", "fix/print-margins^") === git("rev-parse", "main"), "the branch doesn't start from main");
    await dismissToast();
  });

  await step("says which file a rebase onto a commit may stop at, and stops there", async () => {
    await change("checkout", "-q", "try/sidebar-count");
    const before = git("rev-parse", "HEAD");
    await page.keyboard.press("F5");
    await page.locator(".commit-row .ref-pill.current", { hasText: "sidebar-count" }).waitFor({ timeout: 15_000 });
    await openMenu(COUNTER);
    await rebaseHere.locator(".menu-detail .bad", { hasText: "May stop at conflicts in sidebar.tsx" }).waitFor({ timeout: 15_000 });
    await rebaseHere.click();
    const bar = page.locator(".operation-bar");
    await bar.getByRole("button", { name: "Abort rebase" }).waitFor({ timeout: 15_000 });
    // While it's stopped, no other rebase can start.
    await openMenu("Speed up opening large notebooks");
    expect(await page.getByRole("menuitem", { name: /^Rebase .+ onto this commit/ }).isDisabled(), "another rebase can start in the middle of one");
    await closeMenu();
    await bar.getByRole("button", { name: "Abort rebase" }).click();
    await bar.waitFor({ state: "detached", timeout: 15_000 });
    expect(git("rev-parse", "try/sidebar-count") === before, "aborting didn't put the branch back");
  });
}
