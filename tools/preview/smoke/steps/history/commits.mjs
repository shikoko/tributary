// The smoke test's history steps, continued: resetting to a commit, and editing, squashing and changing older commits in the details panel.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** Runs after `history.mjs`'s first steps, on the same window and demos. */
export default async function ({ page, demos, step, accessible, expect, toast, dismissToast, row }) {
  await step("soft resets main from a commit's menu, keeping the changes staged, and undoes it", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const lines = (text) => text.split("\n").filter(Boolean);
    const tip = git("rev-parse", "main");
    const target = git("rev-parse", "main~2");
    await row("Fix the note counter in the sidebar").click({ button: "right" });
    await page.locator(".menu-item", { hasText: /^Reset main to here/ }).click();
    const item = page.locator(".menu-item", { hasText: "Soft reset main to this commit" });
    await item.locator(".menu-detail", { hasText: "Keeps the changes of the commits after it" }).waitFor({ timeout: 5000 });
    await item.click();
    // main is protected: its name is typed first.
    await page.getByLabel("Type main to confirm").fill("main");
    await accessible("soft resetting a protected branch");
    await page.getByRole("button", { name: "Reset it" }).click();
    const said = await toast("Moved main back");
    expect(said.startsWith(`Moved main back to ${target.slice(0, 7)}; the changes are staged`), `the toast says "${said}"`);
    expect(git("rev-parse", "main") === target, "main didn't move back");
    // What the two commits changed is staged now.
    const staged = lines(git("diff", "--cached", "--name-only"));
    const changed = lines(git("diff", "--name-only", target, tip));
    expect(changed.every((file) => staged.includes(file)), `staged ${staged}, the commits changed ${changed}`);
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    for (const until = Date.now() + 10_000; git("rev-parse", "main") !== tip; ) {
      expect(Date.now() < until, "undo didn't put main back");
      await page.waitForTimeout(200);
    }
    // The undo's own toast, gone before the next step reads its own.
    await toast(`Moved main back to ${tip.slice(0, 7)}`);
    await dismissToast();
  });

  await step("edits an older commit's message in the details panel, and undoes it", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const tip = git("rev-parse", "main");
    const open = async () => {
      await row("Fix the note counter in the sidebar").click({ button: "right" });
      await page.locator(".menu-item", { hasText: /^Change this commit/ }).click();
      await page.locator(".menu-item", { hasText: "Edit this commit's message…" }).click();
      // Off the list: resting on a row opens its preview, which can cover the details panel.
      await page.mouse.move(10, 10);
      await page.locator(".commit-preview").waitFor({ state: "detached", timeout: 5000 });
      return page.getByLabel("Commit summary");
    };
    // Esc puts the message back as it was.
    await open();
    await page.keyboard.press("Escape");
    await page.locator(".message-edit").waitFor({ state: "detached", timeout: 5000 });
    const summary = await open();
    const note = await page.locator(".message-edit-note").innerText();
    expect(note.startsWith("The 2 commits after it are made again on top of it."), `the note says "${note}"`);
    expect((await summary.inputValue()) === "Fix the note counter in the sidebar", "the summary didn't start from the commit's");
    await summary.fill("Fix the note counter in nested folders");
    await accessible("editing a commit's message");
    await page.locator(".message-edit").getByRole("button", { name: "Save message" }).click();
    // main is protected: its name is typed first.
    await page.getByLabel("Type main to confirm").fill("main");
    await page.locator(".dialog").getByRole("button", { name: "Save message" }).click();
    const said = await toast("Edited the message");
    expect(said.startsWith("Edited the message: Fix the note counter in nested folders"), `the toast says "${said}"`);
    expect(git("log", "--format=%s", "-3").split("\n")[2] === "Fix the note counter in nested folders", "main's history didn't get the new message");
    // The commit made in its place is the one shown.
    await page.locator(".details-summary", { hasText: "Fix the note counter in nested folders" }).waitFor({ timeout: 5000 });
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    for (const until = Date.now() + 10_000; git("rev-parse", "main") !== tip; ) {
      expect(Date.now() < until, "undo didn't put main back");
      await page.waitForTimeout(200);
    }
    // The undo's own toast, gone before the next step reads its own.
    await toast(`Moved main back to ${tip.slice(0, 7)}`);
    await dismissToast();
  });

  await step("squashes two selected commits into one in the details panel, and undoes it", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const tip = git("rev-parse", "main");
    const below = git("rev-parse", "main~3");
    // One by one: a range would take in the other branches' commits between them.
    await row("Use the editor kit's faster rendering").click();
    await row("Fix the note counter in the sidebar").click({ modifiers: ["ControlOrMeta"] });
    await page.locator(".details").getByText("2 commits selected").waitFor({ timeout: 5000 });
    await row("Fix the note counter in the sidebar").click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Squash 2 commits into one…" }).click();
    // It starts from the oldest one's message, lists the other and credits its author.
    const summary = page.getByLabel("Commit summary");
    await summary.waitFor({ timeout: 5000 });
    expect((await summary.inputValue()) === "Fix the note counter in the sidebar", "the summary didn't start from the oldest commit's");
    const body = await page.getByLabel("Commit description").inputValue();
    expect(body === "- Use the editor kit's faster rendering\n\nCo-authored-by: Priya Nair <priya@example.com>", `the description starts as "${body}"`);
    const note = await page.locator(".message-edit-note").innerText();
    expect(note.includes("The commit after them is made again on top of it."), `the note says "${note}"`);
    await accessible("squashing commits");
    await page.locator(".message-edit").getByRole("button", { name: "Squash 2 commits" }).click();
    // main is protected: its name is typed first.
    await page.getByLabel("Type main to confirm").fill("main");
    await page.locator(".dialog").getByRole("button", { name: "Squash them" }).click();
    const said = await toast("Squashed 2 commits into one");
    expect(said.startsWith("Squashed 2 commits into one"), `the toast says "${said}"`);
    const log = git("log", "--format=%an: %s", "-2").split("\n");
    expect(log[1] === "Lena Fischer: Fix the note counter in the sidebar", `main's history is ${log}`);
    expect(git("rev-parse", "main~2") === below, "the squashed commit isn't on the one before them");
    expect(git("rev-parse", "main^{tree}") === git("rev-parse", `${tip}^{tree}`), "the files changed");
    // The commit made in their place is the one shown.
    await page.locator(".details-summary", { hasText: "Fix the note counter in the sidebar" }).waitFor({ timeout: 5000 });
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    for (const until = Date.now() + 10_000; git("rev-parse", "main") !== tip; ) {
      expect(Date.now() < until, "undo didn't put main back");
      await page.waitForTimeout(200);
    }
    // The undo's own toast, gone before the next step reads its own.
    await toast(`Moved main back to ${tip.slice(0, 7)}`);
    await dismissToast();
  });

  await step("edits an older commit's contents in the details panel, saves it, undoes it, and gives up on it", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const tip = git("rev-parse", "main");
    const before = git("status", "--porcelain");
    const edit = async () => {
      await row("Fix the note counter in the sidebar").click({ button: "right" });
      await page.locator(".menu-item", { hasText: /^Change this commit/ }).click();
      await page.locator(".menu-item", { hasText: "Edit this commit's contents…" }).click();
      // main is protected: its name is typed first.
      await page.getByLabel("Type main to confirm").fill("main");
      await page.getByRole("button", { name: "Edit it" }).click();
      await page.locator(".operation-bar.editing").waitFor({ timeout: 15_000 });
      await toast("Editing");
      await dismissToast();
    };
    await edit();
    // Only its own changes are there, staged; the uncommitted ones are put aside. The
    // submodule, as main's newest commit has it, isn't one of them.
    const status = git("status", "--porcelain", "--ignore-submodules=all");
    expect(status === "A  src/ui/sidebar.tsx", `git status says "${status}"`);
    expect((await page.locator(".details").getByText("editor-kit").count()) === 0, "the submodule is listed as a change");
    const card = await page.locator(".editing-card").innerText();
    expect(card.includes("the 2 commits after it are made again on top"), `the card says "${card}"`);
    const summary = await page.getByLabel("Commit summary").inputValue();
    expect(summary === "Fix the note counter in the sidebar", `the summary starts as "${summary}"`);
    const tags = (await page.locator(".commit-list .edit-tag").allInnerTexts()).join(", ");
    expect(tags === "editing, to replay, to replay, original", `the history says "${tags}"`);
    // A file added to it.
    writeFileSync(join(demos.notebook, "CHANGELOG-sidebar.md"), "The note counter counts notes in folders too.\n");
    await page.keyboard.press("F5");
    await page.locator(".details").getByRole("button", { name: "Stage all", exact: true }).click();
    for (const until = Date.now() + 10_000; !git("diff", "--cached", "--name-only").includes("CHANGELOG-sidebar.md"); ) {
      expect(Date.now() < until, "the new file wasn't staged");
      await page.waitForTimeout(200);
    }
    await page.locator(".details").getByText("CHANGELOG-sidebar.md").first().waitFor({ timeout: 10_000 });
    await accessible("editing a commit's contents");
    await page.locator(".details").getByRole("button", { name: "Save commit" }).click();
    const said = await toast("Saved the edited commit");
    expect(said.startsWith("Saved the edited commit: Fix the note counter in the sidebar"), `the toast says "${said}"`);
    const files = git("show", "--name-only", "--format=", "main~2").split("\n");
    expect(files.includes("CHANGELOG-sidebar.md") && files.includes("src/ui/sidebar.tsx"), `the edited commit has ${files}`);
    const made = git("log", "-1", "--format=%an: %s", "main~2");
    expect(made === "Lena Fischer: Fix the note counter in the sidebar", `the edited commit is "${made}"`);
    expect(git("status", "--porcelain") === before, "the uncommitted changes didn't come back as they were");
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    for (const until = Date.now() + 10_000; git("rev-parse", "main") !== tip; ) {
      expect(Date.now() < until, "undo didn't put main back");
      await page.waitForTimeout(200);
    }
    await toast(`Moved main back to ${tip.slice(0, 7)}`);
    await dismissToast();
    // Given up, it's as it was.
    await edit();
    await page.locator(".operation-bar.editing").getByRole("button", { name: "Stop editing" }).click();
    await page.locator(".dialog").getByRole("button", { name: "Stop editing" }).click();
    await toast("Stopped editing");
    await page.locator(".operation-bar.editing").waitFor({ state: "detached", timeout: 10_000 });
    expect(git("rev-parse", "main") === tip, "main moved");
    expect(git("status", "--porcelain") === before, "the uncommitted changes didn't come back as they were");
    await dismissToast();
  });

  await step("offers a hard reset from a branch label, and uses your own colours", async () => {
    await page.locator(".commit-list .ref-pill:is([title^='Branch feature/export (local'], [data-hint^='Branch feature/export (local'])").first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: /^Merge or rebase/ }).click();
    await page.locator(".menu-item", { hasText: "Hard reset main to feature/export…" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+,");
    const settings = page.locator(".dialog", { hasText: "Settings" }).first();
    await settings.locator(".settings-nav").getByText("Graph").click();
    await settings.getByRole("radio", { name: /Your own/ }).click();
    expect((await settings.locator(".lane-editor-swatch").count()) >= 8, "your own colours didn't start from the vivid ones");
    // Drag the first colour to the third's place, then move it back with the keyboard.
    const colours = () => settings.locator(".lane-editor-swatch input").evaluateAll((inputs) => inputs.map((input) => input.value));
    const before = await colours();
    const swatches = settings.locator(".lane-editor-swatch");
    const from = await swatches.nth(0).boundingBox();
    const to = await swatches.nth(2).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 3 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    const dragged = await colours();
    expect(dragged[2] === before[0] && dragged[0] === before[1] && dragged[1] === before[2], `dragging didn't move the colour (${dragged.slice(0, 3)})`);
    await swatches.nth(2).locator("input").focus();
    for (const place of [1, 0]) {
      await page.keyboard.press("Alt+ArrowLeft");
      // The focus goes with it, a frame later.
      await page.waitForFunction((place) => [...document.querySelectorAll(".lane-editor-swatch input")].indexOf(document.activeElement) === place, place, { timeout: 5000 });
    }
    expect(JSON.stringify(await colours()) === JSON.stringify(before), "Alt+arrows didn't move it back");
    // Back up to Appearance from the title ("Appearance › Graph").
    await settings.locator(".settings-panel-parent", { hasText: "Appearance" }).click();
    await settings.getByLabel("Accent colour, as a hex code").fill("#e8702a");
    const accent = () => page.evaluate(() => document.documentElement.style.getPropertyValue("--accent"));
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--accent") === "#e8702a", null, { timeout: 5000 });
    await settings.getByRole("button", { name: "Reset appearance" }).click();
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--accent") === "#1fb5ff", null, { timeout: 5000 });
    expect((await accent()) === "#1fb5ff", "the accent wasn't reset");
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });
  });
}
