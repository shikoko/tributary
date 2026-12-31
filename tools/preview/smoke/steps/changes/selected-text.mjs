// The smoke test: staging, unstaging and discarding the lines text is selected in, by key and
// on the bar, dragging over the code as a person does (a part of changes.mjs).
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function ({ page, demos, step, accessible, expect, dismissToast }) {
  await step("stages, unstages and discards the lines text is selected in, with S, U and R", async () => {
    const store = join(demos.notebook, "src", "store.ts");
    const before = readFileSync(store, "utf8");
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" });
    writeFileSync(store, `${before.replace("const VERSION = 2;", "const VERSION = 3;")}\n// Old notes are compacted once a week.\n`);
    await page.keyboard.press("F5");
    await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
    // In Unstaged: until the changes are read again, it can still be in Staged from the step before.
    await page.locator(".details section.files").nth(1).locator(".file", { hasText: "store.ts" }).click();
    const view = page.locator(".diff-view");
    const bar = view.locator(".line-bar");
    const code = (sign, text) => view.locator(`.diff-row.${sign} .diff-text`, { hasText: text });
    /** Drags over the code from the start of one line to the end of another's words. `meanwhile` happens before the button is let go. */
    const drag = async (from, to, meanwhile) => {
      await from.waitFor({ timeout: 10_000 });
      const [start, end] = [await from.locator("[data-at]").first().boundingBox(), await to.locator("[data-at]").last().boundingBox()];
      await page.mouse.move(start.x + 1, start.y + start.height / 2);
      await page.mouse.down();
      await page.mouse.move(end.x + end.width - 1, end.y + end.height / 2, { steps: 5 });
      expect((await bar.count()) === 0, "the bar came up in the middle of a drag");
      await meanwhile?.();
      await page.mouse.up();
    };
    // The file changes on disk during the drag: its changes are loaded again, and the bar still waits.
    await drag(code("removed", "VERSION = 2"), code("added", "VERSION = 3"), async () => {
      appendFileSync(store, "// Saved during a drag.\n");
      await page.keyboard.press("F5");
      await code("added", "Saved during a drag").waitFor({ timeout: 10_000 });
      await page.waitForTimeout(300);
      expect((await bar.count()) === 0, "the bar came up when the file changed in the middle of a drag");
    });
    await bar.getByText("2 lines selected", { exact: true }).waitFor({ timeout: 5000 });
    await accessible("the bar for selected text");
    // Esc lets go of the text, and the changes stay open.
    await page.keyboard.press("Escape");
    await bar.waitFor({ state: "detached", timeout: 5000 });
    await drag(code("removed", "VERSION = 2"), code("added", "VERSION = 3"));
    await page.keyboard.press("s");
    await page.locator(".toast", { hasText: "Staged 2 lines of src/store.ts" }).waitFor({ timeout: 10_000 });
    const staged = git("show", ":src/store.ts");
    expect(staged.includes("const VERSION = 3;") && !staged.includes("compacted"), "staged more than the two lines");
    await bar.waitFor({ state: "detached", timeout: 5000 });
    await dismissToast();
    // No focus ring around the changes for the key pressed after dragging: only once Tab reaches them.
    const ring = () => view.locator(".diff-body").evaluate((body) => document.activeElement === body && getComputedStyle(body).outlineStyle !== "none");
    expect(!(await ring()), "the changes have a focus ring after selecting text in them");
    await view.locator("header button").last().focus();
    await page.keyboard.press("Tab");
    expect(await ring(), "the changes have no focus ring when Tab reaches them");
    // The comment at the end, discarded with its hunk, and put back.
    await drag(code("added", "compacted"), code("added", "compacted"));
    await page.keyboard.press("Shift+R");
    await page.locator(".toast", { hasText: "Discarded" }).waitFor({ timeout: 10_000 });
    expect(!readFileSync(store, "utf8").includes("compacted"), "the lines weren't discarded");
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    await page.locator(".toast", { hasText: "Put the discarded lines back" }).waitFor({ timeout: 10_000 });
    await dismissToast();
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // In what's staged, side by side, where the text is on one side: the button on the bar.
    await page.locator(".details section.files").first().locator(".file", { hasText: "store.ts" }).click();
    await view.getByRole("button", { name: "Side by side", exact: true }).click();
    const after = view.locator(".diff-half.added .diff-text", { hasText: "VERSION = 3" });
    await drag(after, after);
    await bar.getByText("1 line selected", { exact: true }).waitFor({ timeout: 5000 });
    await bar.getByRole("button", { name: "Unstage 1 line" }).click();
    await page.locator(".toast", { hasText: "Unstaged 1 line of src/store.ts" }).waitFor({ timeout: 10_000 });
    expect(!git("show", ":src/store.ts").includes("const VERSION = 3;"), "the line is still staged");
    await dismissToast();
    await view.getByRole("button", { name: "Side by side", exact: true }).click();
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // Back as it was, for the steps after this one.
    git("reset", "-q", "--", "src/store.ts");
    writeFileSync(store, before);
  });
}
