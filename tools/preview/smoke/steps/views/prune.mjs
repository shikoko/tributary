// The smoke test: pruning branches, here and on the remote.
import { execFileSync } from "node:child_process";

/** Untick every branch: each one unticked, the next is the first that's ticked. */
async function untickAll(dialog) {
  const ticked = dialog.locator(".prune-row input:checked");
  while ((await ticked.count()) > 0) await ticked.first().uncheck();
}

export default async function ({ page, demos, step, expect, accessible, dismissToast, row }) {
  await step("offers old branches to prune when asked, with how long they've gone without commits, and undoes it", async () => {
    // The tab that was open, to go back to.
    const was = (await page.locator('.tabs > .tab[aria-selected="true"]').textContent()).trim();
    await page.locator(".tab", { hasText: "studio" }).dispatchEvent("mousedown", { button: 0 });
    await row("Add a tavern chair").waitFor({ timeout: 10_000 });
    // A branch with a commit of its own that nobody has touched since March 2024.
    const when = "2024-03-01T12:00:00Z";
    const git = (...args) =>
      execFileSync("git", ["-C", demos.studio, ...args], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } }).trim();
    const old = git("commit-tree", git("rev-parse", "HEAD^{tree}"), "-p", "HEAD", "-m", "Try a lantern on the sign");
    git("branch", "spike/lantern", old);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.getByRole("button", { name: "Prune branches" }).click();
    const dialog = page.locator(".dialog", { hasText: "Prune branches" });
    const idle = dialog.locator(".prune-idle select");
    await idle.waitFor({ timeout: 20_000 });
    const lantern = dialog.locator(".prune-row", { hasText: "spike/lantern" });
    expect((await lantern.count()) === 0, "an old branch was offered without asking");
    await idle.selectOption("6");
    await lantern.waitFor({ timeout: 10_000 });
    const said = await lantern.innerText();
    expect(/no commits for over (a|\d+) years?/.test(said), `the old branch says "${said.replace(/\s+/g, " ")}"`);
    const lanternHere = dialog.getByRole("checkbox", { name: "Delete spike/lantern here" });
    expect(!(await lanternHere.isChecked()), "the old branch, with a commit in no other branch, was ticked");
    // Just it: deleted, then back with Undo.
    await untickAll(dialog);
    await lanternHere.check();
    await dialog.getByRole("button", { name: "Delete 1 branch" }).click();
    await page.locator(".toast", { hasText: "Deleted branch spike/lantern" }).waitFor({ timeout: 10_000 });
    expect(git("branch", "--list", "spike/lantern") === "", "the branch is still there");
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    for (let tries = 0; tries < 20 && git("branch", "--list", "spike/lantern") === ""; tries++) await page.waitForTimeout(250);
    expect(git("rev-parse", "spike/lantern") === old, "Undo didn't bring the branch back");
    await dismissToast();
    git("branch", "-D", "spike/lantern");
    await page.evaluate(() => localStorage.removeItem("tributary.prune.idleMonths"));
    await page.locator(".tabs > .tab[data-path]").filter({ hasText: new RegExp(`^${was}$`) }).dispatchEvent("mousedown", { button: 0 });
    await page.locator('.tabs > .tab[aria-selected="true"]', { hasText: was }).waitFor({ timeout: 10_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
  });

  await step("prunes merged branches here and on origin, from a branch's menu, and puts both back", async () => {
    const was = (await page.locator('.tabs > .tab[aria-selected="true"]').textContent()).trim();
    await page.locator(".tab", { hasText: /^notebook$/ }).dispatchEvent("mousedown", { button: 0 });
    await row("Export notes as Markdown").waitFor({ timeout: 10_000 });
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const onOrigin = () =>
      git("ls-remote", "--heads", "origin", "prune/*")
        .split("\n")
        .map((line) => line.split("refs/heads/")[1])
        .filter(Boolean)
        .join(" ");
    const here = () => git("branch", "--list", "prune/*", "--format=%(refname:short)").split("\n").filter(Boolean).join(" ");
    // One in both places and one only on origin, merged into main; and one only in feature/export.
    const merged = git("rev-parse", "origin/main~3");
    const exporting = git("rev-parse", "feature/export");
    git("branch", "prune/both", merged);
    git("push", "-q", "-u", "origin", "prune/both", `${merged}:refs/heads/prune/only-there`);
    git("branch", "prune/exporting", exporting);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));

    await page.locator(".sidebar").getByText("main", { exact: true }).first().click({ button: "right" });
    await page.getByText("Rename, protect or delete").click();
    await page.getByText("Delete branches merged into main…").click();
    const dialog = page.locator(".dialog", { hasText: "Prune branches" });
    const tick = (name) => dialog.getByRole("checkbox", { name, exact: true });
    await tick("Delete prune/both here").waitFor({ timeout: 20_000 });
    // What's merged is ticked here, and nothing on origin.
    expect(await tick("Delete prune/both here").isChecked(), "a merged branch wasn't ticked");
    expect((await dialog.getByRole("checkbox", { name: /^Delete .* from origin$/, checked: true }).count()) === 0, "a branch on origin was ticked");
    expect((await tick("Delete prune/only-there here").count()) === 0, "a branch that's only on origin has a tick for here");
    expect((await dialog.locator(".prune-row", { hasText: "prune/exporting" }).count()) === 0, "a branch that isn't in main was listed");
    await accessible("the Prune branches window");

    // Into another branch: others are listed.
    await dialog.getByRole("button", { name: "Merged into main" }).click();
    const list = dialog.getByRole("listbox");
    await list.getByRole("option", { name: /main.*\d+ merged/ }).waitFor({ timeout: 10_000 });
    await accessible("the list of branches they were merged into");
    await page.keyboard.type("feature/export");
    await page.keyboard.press("Enter");
    await tick("Delete prune/exporting here").waitFor({ timeout: 10_000 });
    await dialog.getByRole("button", { name: "Merged into feature/export" }).click();
    await page.keyboard.type("main");
    await page.keyboard.press("Enter");
    await tick("Delete prune/exporting here").waitFor({ state: "detached", timeout: 10_000 });

    // Just these, in both places.
    await untickAll(dialog);
    for (const name of ["Delete prune/both here", "Delete prune/both from origin", "Delete prune/only-there from origin"]) await tick(name).check();
    await dialog.getByRole("button", { name: "Delete 1 here and 2 from origin" }).click();
    await page.locator(".toast", { hasText: "Deleted 1 branch here and 2 from origin" }).waitFor({ timeout: 15_000 });
    expect(here() === "prune/exporting" && onOrigin() === "", `after pruning there's "${here()}" here and "${onOrigin()}" on origin`);
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    await page.locator(".toast", { hasText: "Restored 1 branch here and 2 on origin" }).waitFor({ timeout: 15_000 });
    expect(here() === "prune/both prune/exporting" && onOrigin() === "prune/both prune/only-there", `after Undo there's "${here()}" here and "${onOrigin()}" on origin`);
    expect(git("rev-parse", "--abbrev-ref", "prune/both@{upstream}") === "origin/prune/both", "the branch put back doesn't follow origin's");

    await dismissToast();
    git("branch", "-D", "prune/both", "prune/exporting");
    git("push", "-q", "origin", "--delete", "prune/both", "prune/only-there");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.locator(".tabs > .tab[data-path]").filter({ hasText: new RegExp(`^${was}$`) }).dispatchEvent("mousedown", { button: 0 });
    await page.locator('.tabs > .tab[aria-selected="true"]', { hasText: was }).waitFor({ timeout: 10_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
  });
}
