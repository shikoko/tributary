// The smoke test: selecting several files in your changes, then staging, unstaging and discarding
// them together, by key, on the bar and from the menu (a part of changes.mjs).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const NAMES = ["cover", "ending", "map", "opening", "songs"];

export default async function ({ page, demos, step, accessible, expect, dismissToast }) {
  await step("selects several files, and stages, unstages and discards them together", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" });
    const sketches = join(demos.notebook, "sketches");
    const staged = () => git("diff", "--cached", "--name-only", "--", "sketches").trim().split("\n").filter(Boolean).map((path) => path.slice(9, -4)).join(" ");
    const kept = () => NAMES.filter((name) => existsSync(join(sketches, `${name}.txt`))).join(" ");
    mkdirSync(sketches);
    for (const name of NAMES) writeFileSync(join(sketches, `${name}.txt`), `Notes for the ${name}.\n`);
    const panel = page.locator("aside.details[aria-label='Uncommitted changes']");
    const bar = panel.getByRole("toolbar", { name: "Selected files" });
    const chosen = panel.locator(".file.chosen");
    /** A sketch's row in Staged (0) or Unstaged (1). */
    const row = (name, list = 1) => panel.locator("section.files").nth(list).locator(".file", { hasText: `${name}.txt` });
    try {
      await page.keyboard.press("F5");
      await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
      // From one file to another with Shift: the first one's changes stay open beside them.
      await row("cover").click();
      const view = page.locator(".diff-view");
      await view.locator(".diff-row.added", { hasText: "Notes for the cover." }).waitFor({ timeout: 10_000 });
      await row("opening").click({ modifiers: ["Shift"] });
      await bar.getByText("4 files", { exact: true }).waitFor({ timeout: 5000 });
      expect((await chosen.count()) === 4, `${await chosen.count()} rows look selected, not 4`);
      expect((await view.locator(".diff-row.added", { hasText: "Notes for the cover." }).count()) === 1, "Shift-clicking opened another file");
      await accessible("several files selected");
      // The whole bar is on screen, at the bottom of the panel, and covers no selected file at the end of the list.
      const [inside, around] = [await bar.boundingBox(), await panel.boundingBox()];
      expect(inside.x >= around.x && inside.x + inside.width <= around.x + around.width && inside.y + inside.height <= around.y + around.height, `the bar is at ${JSON.stringify(inside)} in ${JSON.stringify(around)}`);
      // Esc lets go of them first, then closes the changes.
      await page.keyboard.press("Escape");
      await bar.waitFor({ state: "detached", timeout: 5000 });
      expect(await view.isVisible(), "Esc closed the changes with files selected");
      await page.keyboard.press("Escape");
      await view.waitFor({ state: "detached", timeout: 5000 });
      // One by one with Ctrl (Command on a Mac), and S.
      await row("cover").click({ modifiers: ["ControlOrMeta"] });
      await row("map").click({ modifiers: ["ControlOrMeta"] });
      await row("songs").click({ modifiers: ["ControlOrMeta"] });
      await bar.getByText("3 files", { exact: true }).waitFor({ timeout: 5000 });
      await page.keyboard.press("s");
      await row("songs", 0).waitFor({ timeout: 10_000 });
      await bar.waitFor({ state: "detached", timeout: 5000 });
      expect(staged() === "cover map songs", `staged ${staged()}`);
      // In Staged, with the bar's button.
      await row("map", 0).click({ modifiers: ["ControlOrMeta"] });
      await row("songs", 0).click({ modifiers: ["Shift"] });
      await bar.getByRole("button", { name: "Unstage", exact: true }).click();
      await row("songs").waitFor({ timeout: 10_000 });
      expect(staged() === "cover", `still staged: ${staged()}`);
      // From the menu on one of them, and put back.
      await row("ending").click({ modifiers: ["ControlOrMeta"] });
      await row("songs").click({ modifiers: ["Shift"] });
      await bar.getByText("4 files", { exact: true }).waitFor({ timeout: 5000 });
      await row("map").click({ button: "right" });
      const menu = page.getByRole("menu");
      await menu.getByRole("menuitem", { name: "Stage 4 files" }).waitFor({ timeout: 5000 });
      await accessible("the menu for several files");
      await menu.getByRole("menuitem", { name: "Delete 4 files" }).click();
      await page.locator(".toast", { hasText: "4 files" }).waitFor({ timeout: 10_000 });
      expect(kept() === "cover", `left after discarding: ${kept()}`);
      await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
      await row("songs").waitFor({ timeout: 10_000 });
      expect(kept() === NAMES.join(" "), `came back: ${kept()}`);
      await dismissToast();
    } finally {
      // As it was, for the steps after.
      git("reset", "--quiet", "--", "sketches");
      rmSync(sketches, { recursive: true, force: true });
    }
    await page.keyboard.press("F5");
    await panel.locator(".file", { hasText: "sketches" }).first().waitFor({ state: "detached", timeout: 10_000 });
  });
}
