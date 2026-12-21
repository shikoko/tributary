// The smoke test's history steps, continued: a file's history, and its changes in a commit (marked words, copying code, newer and older commits, pictures).

/** Runs after `history/commits.mjs`, on the same window and demos. */
export default async function ({ page, step, accessible, expect, toast, dismissToast, row }) {
  await step("highlights a file's history, until Esc", async () => {
    await row("Speed up opening large notebooks").click();
    await page.locator(".details .file", { hasText: "store.ts" }).first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Show this file's history" }).click();
    const banner = page.locator(".view-banner", { hasText: "store.ts" });
    await banner.waitFor({ timeout: 10_000 });
    await banner.getByRole("button", { name: "Close (Esc)" }).waitFor({ timeout: 5000 });
    // Only its commits: the others leave the list, and their branches stay in the sidebar.
    const only = banner.getByRole("switch", { name: "Only these commits" });
    expect((await only.getAttribute("aria-checked")) === "false", "the switch starts off");
    await only.click();
    await page.locator(".view-banner", { hasText: "Showing the" }).waitFor({ timeout: 10_000 });
    await page.locator(".commit-row", { hasText: "Update dependencies" }).waitFor({ state: "detached", timeout: 10_000 });
    await row("Store notes in IndexedDB").waitFor({ timeout: 5000 });
    await row("Speed up opening large notebooks").waitFor({ timeout: 5000 });
    await page.locator(".sidebar-scroll", { hasText: "export-pdf" }).waitFor({ timeout: 5000 });
    await accessible("a file's history on its own");
    // Off again (it's remembered): every commit is back, the file's still highlighted.
    await only.click();
    await page.locator(".view-banner", { hasText: "Highlighting the" }).waitFor({ timeout: 10_000 });
    await row("Update dependencies").waitFor({ timeout: 10_000 });
    await page.locator("body").press("Escape");
    await banner.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("shows a file's changes in a commit, with the changed words marked", async () => {
    await row("Speed up opening large notebooks").click();
    await page.locator(".details .file", { hasText: "store.ts" }).first().click();
    const view = page.locator(".diff-view");
    await view.locator(".diff-row.added mark").first().waitFor({ timeout: 10_000 });
    const stats = await view.locator(".diff-stats").innerText();
    expect(/^\+\d+ −\d+$/.test(stats.trim()), `stats "${stats}"`);
    await accessible("a file's changes");
    // Side by side: a removed line next to the line that replaced it, then back to one column.
    await view.getByRole("button", { name: "Side by side" }).click();
    await view.locator(".diff-split-row", { has: page.locator(".diff-half.removed") }).filter({ has: page.locator(".diff-half.added") }).first().waitFor({ timeout: 5000 });
    expect((await view.locator(".diff-row").count()) === 0, "lines in one column while side by side");
    await view.getByRole("button", { name: "Side by side" }).click();
    await view.locator(".diff-row").first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // Esc closed the changes, not the details.
    await page.locator(".details", { hasText: "Priya Nair" }).waitFor({ timeout: 5000 });
  });

  await step("copies a commit's code without its line numbers and signs, and from one side when side by side", async () => {
    await row("Speed up opening large notebooks").click();
    await page.locator(".details .file", { hasText: "store.ts" }).first().click();
    const view = page.locator(".diff-view");
    await view.locator(".diff-row.added mark").first().waitFor({ timeout: 10_000 });
    // What's copied: by Ctrl+C (the copy event's text), and by the right-click menu (the clipboard).
    await page.evaluate(() => {
      window.__copied = null;
      window.__written = null;
      if (window.__copying) return;
      window.__copying = true;
      window.addEventListener("copy", (event) => (window.__copied = event.clipboardData.getData("text/plain")));
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => void (window.__written = text) } });
    });
    const read = async (what) => {
      for (let tries = 0; tries < 30 && (await page.evaluate((what) => window[what], what)) === null; tries++) await page.waitForTimeout(100);
      const text = await page.evaluate((what) => window[what], what);
      await page.evaluate((what) => (window[what] = null), what);
      return text;
    };
    const copied = async () => {
      await page.keyboard.press("ControlOrMeta+c");
      return read("__copied");
    };
    // Selects from a character of one line's code to a character of another's (by the lines' text).
    const select = (from, to) =>
      page.evaluate(
        ([from, to]) => {
          const cells = [...document.querySelectorAll(".diff-view .diff-text")];
          const point = ([text, at]) => {
            const cell = cells.find((each) => each.textContent === text);
            const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            let left = at;
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (left <= node.length) return [node, left];
              left -= node.length;
            }
            return [cell, cell.childNodes.length];
          };
          const range = document.createRange();
          range.setStart(...point(from));
          range.setEnd(...point(to));
          getSelection().removeAllRanges();
          getSelection().addRange(range);
        },
        [from, to],
      );
    const removed = "    upgrade(db) {";
    const between = '      db.createObjectStore("notes", { keyPath: "id" });';
    const added = "    upgrade(db, oldVersion, _newVersion, transaction) {";
    await select([removed, 4], [added, 15]);
    let text = await copied();
    expect(text === `upgrade(db) {\n${between}\n${added.slice(0, 15)}`, `Ctrl+C copied ${JSON.stringify(text)}`);

    // Right-click: the selection, the whole lines it reaches, or these changes.
    const menu = page.locator(".context-menu");
    const line = (code) => view.locator(".diff-row", { has: page.locator(".diff-text", { hasText: code }) }).first();
    await line(between).locator(".diff-text").click({ button: "right" });
    const items = (await menu.first().locator(".menu-item").allInnerTexts()).map((item) => item.split("\n")[0]);
    expect(items.join(", ") === "Copy, Copy whole lines, Copy these changes", `the menu has ${items.join(", ")}`);
    await menu.getByRole("menuitem", { name: "Copy whole lines" }).click();
    text = await read("__written");
    expect(text === [removed, between, added].join("\n"), `Copy whole lines copied ${JSON.stringify(text)}`);
    expect((await toast("Copied 3 lines")).includes("Copied 3 lines"), "no toast for the lines copied");
    await dismissToast();

    // With nothing selected: the line right-clicked (on its number), and its hunk.
    await page.evaluate(() => getSelection().removeAllRanges());
    const changes = async (choice) => {
      await line("const VERSION = 2;").locator(".diff-number").nth(1).click({ button: "right" });
      await menu.getByRole("menuitem", { name: "Copy these changes" }).click();
      await page.getByRole("menuitem", { name: choice }).click();
      return read("__written");
    };
    await line("const VERSION = 2;").locator(".diff-number").nth(1).click({ button: "right" });
    expect(await menu.locator(".menu-item").first().isDisabled(), "Copy isn't greyed with nothing selected");
    await menu.getByRole("menuitem", { name: "Copy this line" }).click();
    text = await read("__written");
    expect(text === "const VERSION = 2;", `Copy this line copied ${JSON.stringify(text)}`);
    await dismissToast();
    text = await changes("As a patch, with + and −");
    expect(/^@@ -\d+,\d+ \+\d+,\d+ @@/.test(text) && text.includes("\n-const VERSION = 1;\n+const VERSION = 2;\n"), `the patch: ${JSON.stringify(text.slice(0, 160))}`);
    await dismissToast();
    text = await changes("As they were");
    expect(text.includes("const VERSION = 1;") && !text.includes("PAGE_SIZE"), `as they were: ${JSON.stringify(text.slice(0, 160))}`);
    await dismissToast();
    text = await changes("As they are now");
    expect(text.includes("const PAGE_SIZE = 200;") && !text.includes("VERSION = 1"), `as they are now: ${JSON.stringify(text.slice(0, 160))}`);
    await dismissToast();

    // Ctrl+A: all of the code, and only the code.
    await line("const VERSION = 2;").locator(".diff-text").click();
    await page.keyboard.press("ControlOrMeta+a");
    text = await copied();
    const cells = await view.locator(".diff-text").count();
    expect(text.split("\n").length === cells && text.startsWith("import type { Note }") && !text.includes("⋯"), `Ctrl+A then Ctrl+C copied ${text.split("\n").length} lines of ${cells}`);

    // Side by side: dragged from the right down over the left, it keeps to the right.
    await page.evaluate(() => getSelection().removeAllRanges());
    await view.getByRole("button", { name: "Side by side" }).click();
    const half = (code) => view.locator(".diff-half", { has: page.locator(".diff-text", { hasText: code }) }).first().locator(".diff-text");
    const start = await half(added).boundingBox();
    const end = await half("    },").boundingBox();
    await page.mouse.move(start.x + 30, start.y + 8);
    await page.mouse.down();
    await page.mouse.move(start.x + 80, start.y + 30, { steps: 4 });
    await page.mouse.move(end.x + 40, end.y + 8, { steps: 8 });
    await page.mouse.up();
    text = await copied();
    expect(text.includes("oldVersion < 2") && !text.includes(removed.trim()), `side by side copied ${JSON.stringify(text)}`);
    await page.evaluate(() => getSelection().removeAllRanges());
    await view.getByRole("button", { name: "Side by side" }).click();
    await view.locator(".diff-row").first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });

    // A picture written into a line, folded into its label, is copied as its letters.
    await row("High-contrast theme").click();
    await page.locator(".details .file", { hasText: "icons.css" }).first().click();
    await view.locator(".diff-picture-chip").first().waitFor({ timeout: 10_000 });
    await page.evaluate(() => {
      const chip = document.querySelector(".diff-view .diff-picture-chip");
      const cell = chip.closest(".diff-text");
      const range = document.createRange();
      // From inside the label to the end of the line.
      range.setStart(chip.querySelector(".button-label").firstChild, 3);
      range.setEnd(cell, cell.childNodes.length);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    text = await copied();
    expect(/^data:image\/png;base64,[A-Za-z0-9+/]+=*/.test(text) && !text.includes("PNG picture"), `the picture copied as ${JSON.stringify(text.slice(0, 80))}`);
    await page.evaluate(() => getSelection().removeAllRanges());
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("steps to the same file in the newer and older commits, without closing it", async () => {
    await row("Speed up opening large notebooks").click();
    await page.locator(".details .file", { hasText: "store.ts" }).first().click();
    const view = page.locator(".diff-view");
    const bar = view.locator(".diff-commit-bar");
    await bar.locator(".diff-commit-summary", { hasText: "Speed up opening large notebooks" }).waitFor({ timeout: 10_000 });
    await accessible("a commit's file, with the way to the commits next to it");
    const place = async () => Number((await bar.locator(".diff-count").innerText()).match(/^Commit (\d+) of/)[1]);
    const at = await place();
    // Waits for what `read` reads to be `want`, for up to 5 seconds.
    const until = async (read, want, what) => {
      for (let tries = 0; tries < 50 && (await read()) !== want; tries++) await page.waitForTimeout(100);
      const got = await read();
      expect(got === want, `${what}: ${got}, not ${want}`);
    };
    const shown = async () => ({
      commit: (await bar.locator(".diff-commit-summary").innerText()).trim(),
      selected: (await page.locator(".commit-row.selected .summary").innerText()).trim(),
      details: (await page.locator(".details .details-summary").innerText()).trim(),
    });
    // Alt+↓: the commit before it (older), still with a file's changes open; it's selected,
    // and the details show it.
    await page.keyboard.press("Alt+ArrowDown");
    await until(place, at + 1, "the commit's place");
    let now = await shown();
    expect(now.commit !== "Speed up opening large notebooks", `still on the same commit: ${now.commit}`);
    await until(async () => (await shown()).selected, now.commit, "the commit selected");
    await until(async () => (await shown()).details, now.commit, "the commit in the details");
    // The button the other way, back to where it started, and the same file in it.
    await bar.getByRole("button", { name: "Newer commit" }).click();
    await until(place, at, "the commit's place");
    await view.locator(".diff-name", { hasText: "store.ts" }).waitFor({ timeout: 5000 });
    now = await shown();
    expect(now.commit === "Speed up opening large notebooks" && now.selected === now.commit, JSON.stringify(now));
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("shows an SVG as a picture, and pictures written into a stylesheet under their lines", async () => {
    await row("High-contrast theme").click();
    const view = page.locator(".diff-view");
    // The logo, a drawing: before and after at its own size, and line by line as well.
    await page.locator(".details .file", { hasText: "logo.svg" }).first().click();
    await view.locator(".diff-image img").nth(1).waitFor({ timeout: 10_000 });
    await view.locator(".diff-media-facts", { hasText: "64 × 64" }).first().waitFor({ timeout: 5000 });
    await view.getByRole("button", { name: "Text", exact: true }).click();
    await view.locator(".diff-row.added").first().waitFor({ timeout: 5000 });
    await view.getByRole("button", { name: "Picture", exact: true }).click();
    await view.locator(".diff-image img").first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // The theme icons, written into a stylesheet: each folded into a label, and the three
    // that changed shown before → after under their lines.
    await page.locator(".details .file", { hasText: "icons.css" }).first().click();
    await view.locator(".diff-picture-chip", { hasText: "PNG picture" }).first().waitFor({ timeout: 10_000 });
    const changed = await view.locator(".diff-picture-inline").count();
    expect(changed === 3, `${changed} pictures shown as changed`);
    expect((await view.locator(".diff-text", { hasText: "base64," }).count()) === 0, "a picture's letters still showing");
    await accessible("pictures written into a stylesheet");
    // Compared in full: a 32 × 32 icon, made bigger in whole steps.
    await view.getByRole("button", { name: "Compare" }).first().click();
    await view.locator(".diff-picture-inline .diff-image img").nth(1).waitFor({ timeout: 5000 });
    await view.locator(".diff-media-facts", { hasText: "32 × 32, shown 8× bigger" }).first().waitFor({ timeout: 5000 });
    // A label shows the letters it folded when clicked.
    await view.locator(".diff-picture-chip").first().click();
    await view.locator(".diff-text", { hasText: "data:image/png;base64," }).first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
  });
}
