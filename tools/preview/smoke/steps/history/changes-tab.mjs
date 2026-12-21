// The smoke test's history steps, continued: the Changes tab's list of every file's changes, folding a commit's details, and wrapping long lines.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Runs after `history/diffs.mjs`, on the same window and demos. */
export default async function ({ page, demos, step, accessible, expect, row }) {
  await step("shows every file's changes in the Changes tab, folds them, and goes from file to file", async () => {
    await row("High-contrast theme").click();
    const panel = page.locator(".details");
    const frame = page.locator(".details-frame");
    const width = () => frame.evaluate((element) => Math.round(element.getBoundingClientRect().width));
    const narrow = await width();
    await panel.getByRole("button", { name: /^Changes/ }).click();
    const changes = panel.locator(".commit-changes");
    const file = (name) => changes.locator(".changes-file", { hasText: name });
    await file("logo.svg").waitFor({ timeout: 5000 });
    expect((await changes.locator(".changes-file").count()) === 3, "not three files");
    // Text line by line, the stylesheet's pictures folded into labels, and the logo, a
    // picture, to open over the commit list.
    await file("contrast.ts").locator(".diff-row.added").first().waitFor({ timeout: 10_000 });
    await file("icons.css").locator(".diff-picture-chip", { hasText: "PNG picture" }).first().waitFor({ timeout: 10_000 });
    await file("logo.svg").locator(".changes-note", { hasText: "A picture" }).waitFor({ timeout: 10_000 });
    const wide = await width();
    expect(wide > narrow + 100, `the Changes tab is ${wide}px wide, the details ${narrow}px`);
    await accessible("a commit's changes, file after file");
    // ] goes to the next file (the first is under the commit's summary), [ back.
    const focused = () => page.evaluate(() => document.activeElement?.closest(".changes-file")?.getAttribute("aria-label") ?? "");
    await page.keyboard.press("]");
    await page.keyboard.press("]");
    expect((await focused()) === "Changes to src/ui/themes/icons.css", `] went to "${await focused()}"`);
    const scrolled = await changes.evaluate((element) => element.scrollTop);
    expect(scrolled > 0, "] didn't scroll");
    await page.keyboard.press("[");
    expect((await focused()) === "Changes to src/ui/themes/contrast.ts", `[ went to "${await focused()}"`);
    // Folded one at a time, then all at once, and open again.
    await file("icons.css").locator(".changes-fold").click();
    await file("icons.css").locator(".diff-lines").waitFor({ state: "detached", timeout: 5000 });
    expect((await file("icons.css").locator(".changes-fold").getAttribute("aria-expanded")) === "false", "icons.css didn't fold");
    await changes.getByRole("button", { name: "Expand all" }).click();
    await file("icons.css").locator(".diff-lines").waitFor({ timeout: 5000 });
    await changes.getByRole("button", { name: "Collapse all" }).click();
    await changes.locator(".diff-lines").first().waitFor({ state: "detached", timeout: 5000 });
    expect((await changes.locator(".changes-note").count()) === 0, "a folded file still shows something");
    await changes.getByRole("button", { name: "Expand all" }).click();
    // A file opens over the commit list, with everything there is to do with it.
    await file("logo.svg").getByRole("button", { name: "Open logo.svg over the commit list" }).click();
    const view = page.locator(".diff-view");
    await view.locator(".diff-image img").nth(1).waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // Back to the details, at their own width (the steps after expect them).
    await panel.getByRole("button", { name: "Details", exact: true }).click();
    await panel.locator(".file", { hasText: "logo.svg" }).first().waitFor({ timeout: 5000 });
    await page.waitForFunction((narrow) => Math.round(document.querySelector(".details-frame").getBoundingClientRect().width) === narrow, narrow, { timeout: 5000 });
  });

  await step("keeps Collapse all and Expand all in the Changes tab for the next commits, and remembers them", async () => {
    await row("High-contrast theme").click();
    const panel = page.locator(".details");
    const frame = page.locator(".details-frame");
    const narrow = await frame.evaluate((element) => Math.round(element.getBoundingClientRect().width));
    await panel.getByRole("button", { name: /^Changes/ }).click();
    const changes = panel.locator(".commit-changes");
    const file = (name) => changes.locator(".changes-file", { hasText: name });
    const showing = (summary) => changes.locator(".changes-summary", { hasText: summary }).waitFor({ timeout: 5000 });
    const folds = async () => ({
      open: await changes.locator(".changes-fold[aria-expanded='true']").count(),
      folded: await changes.locator(".changes-fold[aria-expanded='false']").count(),
    });
    const stored = () => page.evaluate(() => localStorage.getItem("tributary.changes.all"));
    await file("contrast.ts").locator(".diff-row.added").first().waitFor({ timeout: 10_000 });
    // Collapse all: every file down to its name, and remembered.
    await changes.getByRole("button", { name: "Collapse all" }).click();
    await changes.locator(".diff-lines").first().waitFor({ state: "detached", timeout: 5000 });
    expect((await stored()) === "false", `remembered as ${await stored()}`);
    // Another commit shows its files folded too, with nothing of their changes read.
    await row("Add a theme picker").click();
    await showing("Add a theme picker");
    await file("theme.tsx").waitFor({ timeout: 5000 });
    let now = await folds();
    expect(now.open === 0 && now.folded > 0, `the next commit has ${now.open} files open and ${now.folded} folded`);
    expect((await changes.locator(".changes-body").count()) === 0, "a folded file shows its changes");
    await changes.getByRole("button", { name: "Expand all" }).waitFor({ timeout: 5000 });
    await accessible("a commit's files folded to their names, from the commit before");
    // A file opened by itself is only for its commit.
    await file("theme.tsx").locator(".changes-fold").click();
    await file("theme.tsx").locator(".diff-row").first().waitFor({ timeout: 10_000 });
    await row("High-contrast theme").click();
    await showing("High-contrast theme");
    await file("contrast.ts").waitFor({ timeout: 5000 });
    now = await folds();
    expect(now.open === 0 && now.folded === 3, `back on the first commit, ${now.open} files open and ${now.folded} folded`);
    // Going through the history with the arrow keys keeps them folded.
    await row("High-contrast theme").locator(".summary").click();
    await page.keyboard.press("ArrowDown");
    await changes.locator(".changes-summary", { hasNotText: "High-contrast theme" }).waitFor({ timeout: 5000 });
    await changes.locator(".changes-file").first().waitFor({ timeout: 5000 });
    now = await folds();
    expect(now.open === 0 && now.folded > 0, `a step down the history, ${now.open} files open and ${now.folded} folded`);
    // The Details tab and back: still folded.
    await row("High-contrast theme").click();
    await panel.getByRole("button", { name: "Details", exact: true }).click();
    await panel.locator(".file", { hasText: "logo.svg" }).first().waitFor({ timeout: 5000 });
    await panel.getByRole("button", { name: /^Changes/ }).click();
    await file("contrast.ts").waitFor({ timeout: 5000 });
    now = await folds();
    expect(now.open === 0, `after the Details tab, ${now.open} files open`);
    // Expand all: open for the next commits, and remembered.
    await changes.getByRole("button", { name: "Expand all" }).click();
    await file("contrast.ts").locator(".diff-row.added").first().waitFor({ timeout: 10_000 });
    expect((await stored()) === "true", `remembered as ${await stored()}`);
    await row("Add a theme picker").click();
    await showing("Add a theme picker");
    await file("theme.tsx").locator(".diff-row").first().waitFor({ timeout: 10_000 });
    now = await folds();
    expect(now.folded === 0 && now.open > 0, `after Expand all, the next commit has ${now.folded} files folded`);
    await changes.getByRole("button", { name: "Collapse all" }).waitFor({ timeout: 5000 });
    // Back to the details, at their own width (the steps after expect them).
    await row("High-contrast theme").click();
    await panel.getByRole("button", { name: "Details", exact: true }).click();
    await panel.locator(".file", { hasText: "logo.svg" }).first().waitFor({ timeout: 5000 });
    await page.waitForFunction((narrow) => Math.round(document.querySelector(".details-frame").getBoundingClientRect().width) === narrow, narrow, { timeout: 5000 });
  });

  await step("folds a commit's people and details to a line each, for every commit, and opens them again", async () => {
    await row("High-contrast theme").click();
    const panel = page.locator(".details");
    const part = (name) => panel.locator(`.details-section[data-part="${name}"]`);
    const fold = (name) => part(name).locator(".details-fold");
    const files = panel.locator(".details-section.files h3");
    const filesAt = async () => (await files.boundingBox()).y;
    await panel.locator(".people").waitFor({ timeout: 5000 });
    const before = await filesAt();
    await fold("people").click();
    await panel.locator(".people").waitFor({ state: "detached", timeout: 5000 });
    await fold("details").click();
    await panel.locator(".meta").waitFor({ state: "detached", timeout: 5000 });
    expect((await fold("people").getAttribute("aria-expanded")) === "false", "the author's heading doesn't say it's folded");
    const people = await part("people").locator(".details-fold-summary").innerText();
    expect(people === "Maya Chen", `the folded author says "${people}"`);
    const details = await part("details").locator(".details-fold-summary").innerText();
    expect(/^[0-9a-f]{7} · parent [0-9a-f]{7}$/.test(details), `the folded details say "${details}"`);
    const after = await filesAt();
    expect(after < before - 80, `the files only came up from ${before}px to ${after}px`);
    await accessible("a commit's details, with parts folded");
    // Folded for the next commit too, and remembered.
    await row("Add a theme picker").click();
    await panel.locator(".details-summary", { hasText: "Add a theme picker" }).waitFor({ timeout: 5000 });
    expect((await part("people").getAttribute("class")).includes("folded"), "the next commit's author isn't folded");
    expect((await part("details").getAttribute("class")).includes("folded"), "the next commit's details aren't folded");
    const stored = await page.evaluate(() => localStorage.getItem("tributary.details.folded"));
    expect(stored === JSON.stringify(["people", "details"]), `remembered as ${stored}`);
    // Open again.
    await fold("people").click();
    await fold("details").click();
    await panel.locator(".people").waitFor({ timeout: 5000 });
    await panel.locator(".meta").waitFor({ timeout: 5000 });
    expect((await fold("details").getAttribute("aria-expanded")) === "true", "the details' heading doesn't say they're open");
  });

  await step("wraps long lines when asked, and remembers it", async () => {
    const store = join(demos.notebook, "src", "store.ts");
    const before = readFileSync(store, "utf8");
    writeFileSync(store, `${before}// ${"How notebooks are kept, a note that goes on and on. ".repeat(6).trim()}\n`);
    try {
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
      const open = async () => {
        await page.locator(".details .file", { hasText: "store.ts" }).first().click();
        await view.locator(".diff-row.added", { hasText: "goes on and on" }).waitFor({ timeout: 10_000 });
      };
      const close = async () => {
        await view.getByRole("button", { name: "Close the changes" }).click();
        await view.waitFor({ state: "detached", timeout: 5000 });
      };
      const view = page.locator(".diff-view");
      const wrap = view.getByRole("button", { name: "Wrap lines" });
      const pressed = async () => (await wrap.getAttribute("aria-pressed")) === "true";
      const sideways = () => view.locator(".diff-body").evaluate((element) => element.scrollWidth > element.clientWidth + 1);
      await open();
      expect(!(await pressed()) && (await sideways()), "the long line didn't need scrolling to");
      await wrap.click();
      expect(!(await sideways()), "wrapped, the changes still scroll sideways");
      const tall = (await view.locator(".diff-row.added", { hasText: "goes on and on" }).boundingBox()).height;
      expect(tall >= 40, `the wrapped line is ${tall}px tall`);
      // Remembered the next time.
      await close();
      await open();
      expect(await pressed(), "Wrap lines wasn't remembered");
      // Side by side, lines always wrap: pressed, and not to be turned off there.
      await view.getByRole("button", { name: "Side by side" }).click();
      await view.locator(".diff-split-row").first().waitFor({ timeout: 5000 });
      expect((await pressed()) && (await wrap.isDisabled()), "side by side, Wrap lines isn't pressed and greyed");
      await view.getByRole("button", { name: "Side by side" }).click();
      await view.locator(".diff-row").first().waitFor({ timeout: 5000 });
      await wrap.click();
      expect(await sideways(), "unwrapped again, the long line doesn't need scrolling to");
      await close();
    } finally {
      writeFileSync(store, before);
    }
  });
}
