// The smoke test: a branch whose remote branch was rebased elsewhere (on another computer, or
// by an AI working on it) while it still has the old commits: the mark on it, and taking the
// remote branch's version by double-clicking it, with a commit made since put on top. And a
// stash made on a branch that's rebased since: still shown, listed and usable.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { demoEnv } from "../../demo.mjs";

export default async function ({ page, demos, folder, step, expect, accessible, dismissToast, openNotebook }) {
  await openNotebook();
  // As Maya, with the demos' settings: not as whoever runs the test, nor signed as them.
  const maya = { GIT_AUTHOR_NAME: "Maya Chen", GIT_AUTHOR_EMAIL: "maya@example.com", GIT_COMMITTER_NAME: "Maya Chen", GIT_COMMITTER_EMAIL: "maya@example.com" };
  const git = (cwd, ...args) =>
    execFileSync("git", ["-C", cwd, "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", env: { ...process.env, ...demoEnv(demos), ...maya } }).trim();
  const notebook = (...args) => git(demos.notebook, ...args);
  const write = (cwd, file, text) => {
    mkdirSync(join(cwd, "rooms"), { recursive: true });
    writeFileSync(join(cwd, file), text);
  };

  // upstairs-rooms, two commits off main, pushed; then, elsewhere, main moves on and the
  // branch is rebased onto it and force-pushed; here, a fetch brings that in.
  const tree = join(folder, "rooms-worktree");
  notebook("worktree", "add", "-q", "-b", "upstairs-rooms", tree, "origin/main");
  for (const [file, text, message] of [
    ["rooms/landing.md", "A narrow landing.\n", "Add the upstairs landing"],
    ["rooms/bedrooms.md", "Three bedrooms.\n", "Sketch the three bedrooms"],
  ]) {
    write(tree, file, text);
    git(tree, "add", file);
    git(tree, "commit", "-q", "-m", message);
  }
  git(tree, "push", "-q", "-u", "origin", "upstairs-rooms");
  notebook("worktree", "remove", "--force", tree);
  const elsewhere = mkdtempSync(join(folder, "elsewhere-"));
  git(elsewhere, "clone", "-q", notebook("remote", "get-url", "origin"), ".");
  writeFileSync(join(elsewhere, "kitchen.md"), "A hearth.\n");
  git(elsewhere, "add", "kitchen.md");
  git(elsewhere, "commit", "-q", "-m", "Furnish the kitchen");
  git(elsewhere, "push", "-q", "origin", "HEAD");
  git(elsewhere, "checkout", "-q", "upstairs-rooms");
  git(elsewhere, "rebase", "-q", "origin/main");
  git(elsewhere, "push", "-q", "--force", "origin", "upstairs-rooms");
  notebook("fetch", "-q", "origin");
  const old = notebook("rev-parse", "upstairs-rooms");
  const rebased = notebook("rev-parse", "origin/upstairs-rooms");
  await page.keyboard.press("F5");

  const remoteLabel = page.locator('.commit-row .ref-pill[data-hint^="Branch origin/upstairs-rooms"]').first();
  const dialog = page.locator(".dialog", { hasText: "origin's" });
  // For a while after the dialog comes up over the label: no lane lit behind it. WebKit says
  // the pointer left the label only a moment later, so it could still light up, or stay lit.
  const noLaneBehind = async () => {
    for (const started = Date.now(); Date.now() - started < 400; await page.waitForTimeout(25)) {
      expect((await page.locator(".commit-list.lane-lit").count()) === 0, "the label's lane is lit behind the dialog");
    }
  };

  await step("marks a branch whose remote branch was rebased with its commits", async () => {
    const mark = page.locator(".sidebar-item", { hasText: "upstairs-rooms" }).locator(".sidebar-counts.rebased");
    await mark.waitFor({ timeout: 15_000 });
    const title = await mark.getAttribute("title");
    expect(
      title === "Rebased on origin/upstairs-rooms: all 2 of your commits are in its version. Double-click origin/upstairs-rooms to take it.",
      `the mark says "${title}"`,
    );
  });

  await step("offers the rebased version on a double-click, takes it, and undoes it", async () => {
    // Resting on the label first, as someone would, until its lane lights up (pointing at it
    // again if it doesn't): it's lit when the dialog comes up over it, and goes out with it.
    for (let tries = 0; (await page.locator(".commit-list.lane-lit").count()) === 0; tries++) {
      expect(tries < 3, "the label's lane doesn't light up");
      await page.mouse.move(0, 0);
      await remoteLabel.hover();
      await page.locator(".commit-list.lane-lit").waitFor({ timeout: 2000 }).catch(() => {});
    }
    await remoteLabel.dblclick();
    await dialog.getByRole("heading", { name: "Use origin's upstairs-rooms?" }).waitFor({ timeout: 10_000 });
    await noLaneBehind();
    expect((await dialog.locator(".rebased-row").count()) === 2, "it doesn't list both commits");
    expect((await dialog.locator(".prune-tag", { hasText: "In origin's" }).count()) === 2, "they aren't both in origin's version");
    await accessible("Use origin's version");
    await dialog.getByRole("button", { name: "Use origin's version" }).click();
    const toast = page.locator(".toast", { hasText: "upstairs-rooms now matches origin/upstairs-rooms" });
    await toast.waitFor({ timeout: 15_000 });
    expect(notebook("rev-parse", "upstairs-rooms") === rebased, "upstairs-rooms isn't origin's version");
    expect(notebook("branch", "--show-current") === "upstairs-rooms", "it isn't checked out");
    await toast.getByRole("button", { name: "Undo" }).click();
    await page.locator(".toast", { hasText: "Moved upstairs-rooms back" }).waitFor({ timeout: 15_000 });
    expect(notebook("rev-parse", "upstairs-rooms") === old, "Undo didn't put its own version back");
    await dismissToast();
  });

  await step("puts a commit made since on top of the rebased version", async () => {
    write(demos.notebook, "rooms/bath.md", "A tub by the window.\n");
    notebook("add", "rooms/bath.md");
    notebook("commit", "-q", "-m", "Add a bath by the window", "--", "rooms/bath.md");
    await page.keyboard.press("F5");
    // The mark was there before the refresh too: wait for the refresh itself (the new commit's
    // row, and the mark counting it), or the double-click can land as the rows below it move.
    await page.locator(".commit-row", { hasText: "Add a bath by the window" }).waitFor({ timeout: 15_000 });
    await page
      .locator(".sidebar-item", { hasText: "upstairs-rooms" })
      .locator(".sidebar-counts.rebased[title*=\"2 of your commits are in its version, and 1 isn't\"]")
      .waitFor({ timeout: 15_000 });
    // Straight to it this time: the lane doesn't light up behind the dialog either.
    await remoteLabel.dblclick();
    await dialog.getByRole("heading", { name: "1 of your commits isn't in origin's version" }).waitFor({ timeout: 10_000 });
    await noLaneBehind();
    const onlyHere = dialog.locator(".rebased-row.only-here");
    expect((await onlyHere.count()) === 1, "it doesn't list one commit only here");
    expect((await onlyHere.innerText()).includes("Add a bath by the window"), "the commit only here isn't the bath");
    await dialog.getByRole("button", { name: "Show" }).click();
    await dialog.locator(".prune-tag", { hasText: "In origin's" }).nth(1).waitFor({ timeout: 2000 });
    await dialog.getByRole("button", { name: "Put 1 commit on top" }).click();
    await page.locator(".toast", { hasText: "upstairs-rooms is now origin/upstairs-rooms with 1 commit of yours on top" }).waitFor({ timeout: 15_000 });
    expect(notebook("rev-parse", "upstairs-rooms^") === rebased, "the commit isn't on top of origin's version");
    expect(notebook("log", "-1", "--format=%s", "upstairs-rooms") === "Add a bath by the window", "the bath isn't on top");
    await dismissToast();
  });

  await step("still shows a stash made on a branch that's rebased since", async () => {
    // A stash on porch, then porch rebased onto main: the commit it was made from is on no
    // branch anymore.
    const porch = join(folder, "porch-worktree");
    notebook("worktree", "add", "-q", "-b", "porch", porch, "main~1");
    write(porch, "rooms/porch.md", "A porch.\n");
    git(porch, "add", "rooms/porch.md");
    git(porch, "commit", "-q", "-m", "Add a porch");
    const made = git(porch, "rev-parse", "HEAD");
    write(porch, "rooms/porch.md", "A porch with a swing.\n");
    git(porch, "stash", "push", "-q", "-m", "A swing on the porch");
    git(porch, "rebase", "-q", "main");
    notebook("worktree", "remove", "--force", porch);
    await page.keyboard.press("F5");

    // In the graph, joined to where porch started, and still made from its old commit.
    const row = page.locator(".commit-row", { hasText: "On porch: A swing on the porch" });
    await row.waitFor({ timeout: 15_000 });
    await row.click();
    const parent = page.locator(".parents .sha-link", { hasText: made.slice(0, 7) });
    await parent.waitFor({ timeout: 5000 });
    expect(await parent.isDisabled(), "the commit it was made from is shown as loaded");
    // Under Stashes, with its menu.
    const entry = page.locator(".sidebar .sidebar-item", { hasText: "A swing on the porch" });
    await entry.waitFor({ timeout: 5000 });
    await entry.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Apply stash" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
  });
}
