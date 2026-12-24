// The smoke test's graph steps, continued: where the branch labels go, beside the messages or under them.
import { execFileSync } from "node:child_process";

/** Runs among `graph.mjs`'s steps, on the same window and demos. */
export default async function ({ demos, page, step, accessible, expect, row }) {
  const list = page.locator(".commit-list");
  const heading = page.locator(".list-header .refs-heading");
  const panel = page.locator(".view-panel");
  /** One of the View panel's choices, picked; the panel stays open. */
  const choose = async (name) => {
    if (!(await panel.isVisible())) await page.getByRole("button", { name: "View options" }).click();
    await panel.getByRole("button", { name, exact: true }).click();
  };
  /** Closed with its button: Esc would put away the selected commit's details as well. */
  const closePanel = async () => {
    await page.getByRole("button", { name: "View options" }).click();
    await panel.waitFor({ state: "detached", timeout: 5000 });
  };

  await step("puts the branch labels beside the message, and back in their column", async () => {
    const messageWidth = () => page.locator(".list-header .message-heading").evaluate((element) => element.getBoundingClientRect().width);
    const before = await messageWidth();
    // From the View panel: the column goes, and its width is the messages'.
    await page.getByRole("button", { name: "View options" }).click();
    await panel.getByRole("button", { name: "Beside message" }).click();
    await heading.waitFor({ state: "detached", timeout: 5000 });
    expect((await list.locator(".refs-cell").count()) === 0, "the rows still have a branch and tag column");
    await page.waitForTimeout(400);
    const wider = (await messageWidth()) - before;
    expect(wider > 100, `the messages are only ${wider}px wider without the column`);
    await accessible("the View panel, with the labels beside the message");
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached", timeout: 5000 });
    // The checked-out branch's label: first in its message's cell, before the message, joined
    // to its commit's node by a line across the graph that ends where the label starts.
    const head = page.locator(".commit-row", { has: page.locator(".message-labels .ref-pill.current") }).first();
    await head.waitFor({ timeout: 5000 });
    const place = await head.evaluate((element) => {
      const cell = element.querySelector(".description");
      const label = cell.querySelector(".message-labels").getBoundingClientRect();
      const summary = cell.querySelector(".summary").getBoundingClientRect();
      const line = element.querySelector(".ref-connector").getBoundingClientRect();
      const node = element.querySelector(".graph-node")?.getBoundingClientRect() ?? null;
      return { first: cell.firstElementChild?.classList.contains("message-labels"), label, summary, line, node };
    });
    expect(place.first, "the label isn't first in the message's cell");
    expect(place.label.right <= place.summary.left, `the label (to ${place.label.right}px) runs into the message (from ${place.summary.left}px)`);
    expect(Math.abs(place.line.right - place.label.left) <= 1, `the line ends at ${place.line.right}px, not at the label (${place.label.left}px)`);
    if (place.node) expect(place.line.left <= place.node.right && place.line.left >= place.node.left, `the line starts at ${place.line.left}px, not under the node (${place.node.left} to ${place.node.right}px)`);
    await accessible("the commit list, with the labels beside the message");
    // Pointed at, a label beside the message lights up its branch's lanes, as in the column.
    await head.locator(".message-labels .ref-pill.current").hover();
    await page.locator(".commit-list.lane-lit").waitFor({ timeout: 5000 });
    await page.mouse.move(5, 5);
    await page.locator(".commit-list.lane-lit").waitFor({ state: "detached", timeout: 5000 });
    // A long name loses its folders first, and doesn't push the message out of the row.
    const themes = row("High-contrast theme");
    expect((await themes.locator(".message-labels .ref-name").innerText()).includes("themes"), "feature/themes' label isn't beside its message");
    // Back from the column headings' menu, which says where they are.
    await page.locator(".list-header .message-heading").click({ button: "right" });
    const besideItem = page.getByRole("menuitemcheckbox", { name: "Branch labels beside the message" });
    expect((await besideItem.getAttribute("aria-checked")) === "true", "the headings' menu doesn't say the labels are beside the message");
    await page.getByRole("menuitemcheckbox", { name: "Branch labels in a column" }).click();
    await heading.waitFor({ timeout: 5000 });
    expect((await list.locator(".message-labels").count()) === 0, "labels are still beside the messages");
    // And from the command palette, then back in Settings → Commit list.
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Commands" });
    await palette.locator("input").fill("branch labels beside");
    await palette.locator("li", { hasText: "Branch labels beside the message" }).first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Enter");
    await heading.waitFor({ state: "detached", timeout: 5000 });
    await page.keyboard.press("Control+,");
    const settings = page.locator(".dialog", { hasText: "Settings" }).first();
    await settings.locator(".settings-nav").getByText("Commit list").click();
    const select = settings.getByRole("combobox", { name: "Branch labels" });
    expect((await select.inputValue()) === "message", `Settings says the labels are ${await select.inputValue()}`);
    await select.selectOption("column");
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });
    await heading.waitFor({ timeout: 5000 });
  });

  await step("puts the branch labels under the message, on a second line with the author and the date", async () => {
    // Selected before the rows change height: it stays in view.
    await row("Fix the note counter in the sidebar").click();
    await choose("Under message");
    await heading.waitFor({ state: "detached", timeout: 5000 });
    for (const gone of [".author-heading", ".date-heading"]) expect((await page.locator(`.list-header ${gone}`).count()) === 0, `there's still a ${gone}`);
    for (const gone of [".refs-cell", ".message-labels", ".ref-connector", ".cell.author", ".cell.date"]) expect((await list.locator(gone).count()) === 0, `the rows still have a ${gone}`);
    await accessible("the View panel, with the labels under the message");
    await closePanel();
    // Every row is as tall, with its message on top and starting at the same place.
    const rows = await list.locator(".commit-row").evaluateAll((elements) =>
      elements.map((element) => {
        const box = (selector) => element.querySelector(selector)?.getBoundingClientRect();
        return { height: element.offsetHeight, message: box(".first-line"), second: box(".second-line"), label: box(".under-labels"), author: box(".second-line-author") };
      }),
    );
    expect(rows.every(({ height }) => height === 50), `rows of ${[...new Set(rows.map(({ height }) => height))]}px`);
    const starts = new Set(rows.map(({ message }) => message.left));
    expect(starts.size === 1, `messages start at ${[...starts]}px`);
    expect(rows.every(({ message, second }) => second.top >= message.bottom), "a second line runs into its message");
    const labelled = rows.filter(({ label }) => label);
    expect(labelled.length > 3, `only ${labelled.length} commits have labels`);
    expect(labelled.every(({ label, message }) => label.left === message.left), "a label doesn't start under its message");
    expect(labelled.every(({ label, author }) => !author || author.left > label.right), "an author runs into the labels");
    await row("Fix the note counter in the sidebar").and(page.locator(".selected")).waitFor({ timeout: 5000 });
    await accessible("the commit list, with the labels under the message");
    // A label there lights up its branch's lanes and opens its menu, as in the column.
    const themes = row("High-contrast theme").locator(".under-labels .ref-pill");
    expect((await themes.locator(".ref-name").innerText()) === "feature/themes", "feature/themes' label isn't whole");
    await themes.hover();
    await page.locator(".commit-list.lane-lit").waitFor({ timeout: 5000 });
    await themes.click({ button: "right" });
    await page.getByRole("menuitem", { name: "New branch from feature/themes…" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await page.locator(".context-menu").waitFor({ state: "detached", timeout: 5000 });
    await page.mouse.move(5, 5);
    await page.locator(".commit-list.lane-lit").waitFor({ state: "detached", timeout: 5000 });
  });

  await step("shows as many labels under a message as fit, and the rest behind +N", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const names = ["themes/first-try", "themes/second-try", "themes/third-try", "themes/fourth-try"];
    for (const name of names) git("branch", name, "feature/themes");
    const size = page.viewportSize();
    try {
      await page.keyboard.press("F5");
      const commit = row("High-contrast theme");
      const more = commit.locator(".under-labels .ref-pill.more");
      await more.waitFor({ timeout: 15_000 });
      /** The labels shown, whether any is cut short, and how many "+N" says there are besides. */
      const labels = async () => {
        const shown = commit.locator(".under-labels .ref-pill:not(.more) .ref-name");
        const cut = await commit.locator(".second-line").evaluate((line) => [...line.querySelectorAll(".ref-name, .second-line-text > span")].some((part) => part.scrollWidth > part.clientWidth + 1));
        return { shown: await shown.count(), cut, hidden: Number((await more.innerText()).slice(1)) };
      };
      const wide = await labels();
      expect(wide.shown > 1 && wide.shown + wide.hidden === 5, `${wide.shown} labels and +${wide.hidden}, of 5`);
      expect(!wide.cut, "something on the line is cut short while there are labels to put away");
      // In a narrower window there's room for fewer; back in this one, for as many as before.
      await page.setViewportSize({ width: 900, height: size.height });
      await page.waitForTimeout(500);
      const narrow = await labels();
      expect(narrow.shown >= 1 && narrow.shown < wide.shown && narrow.shown + narrow.hidden === 5, `in a narrow window, ${narrow.shown} labels and +${narrow.hidden}`);
      await accessible("a narrow commit list, with the labels under the message");
      await page.setViewportSize(size);
      let back = await labels();
      // Once the sidebar, folded away in the narrow window, is back beside the list.
      for (const until = Date.now() + 5000; (back.shown !== wide.shown || back.cut) && Date.now() < until; back = await labels()) await page.waitForTimeout(100);
      expect(back.shown === wide.shown && !back.cut, `back in the wider window, ${back.shown} labels, not ${wide.shown}`);
      // "+N" lists the others.
      await more.click();
      await page.locator(".context-menu", { hasText: "try" }).waitFor({ timeout: 5000 });
      await page.keyboard.press("Escape");
      await page.locator(".context-menu").waitFor({ state: "detached", timeout: 5000 });
    } finally {
      await page.setViewportSize(size);
      for (const name of names) git("branch", "-D", name);
      await page.keyboard.press("F5");
    }
    await row("High-contrast theme").locator(".ref-pill.more").waitFor({ state: "detached", timeout: 15_000 });
  });

  await step("shows where a dragged label would go, under the other commit's message", async () => {
    const source = row("High-contrast theme").locator(".under-labels .ref-pill").first();
    const from = await source.boundingBox();
    await page.mouse.move(from.x + 20, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + from.height / 2, { steps: 3 });
    const target = row("Fix the note counter in the sidebar");
    const to = await target.boundingBox();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    const copy = page.locator(".ref-pill.drop-preview");
    await copy.waitFor({ timeout: 5000 });
    const [label, line, message] = await Promise.all([copy, target.locator(".second-line"), target.locator(".first-line")].map((each) => each.boundingBox()));
    expect(Math.abs(label.x - line.x) <= 1, `the copy starts at ${label.x}px, the line at ${line.x}px`);
    expect(Math.abs(label.y + label.height / 2 - (line.y + line.height / 2)) <= 1, "the copy isn't on the second line");
    expect(label.y >= message.y + message.height - 2, "the copy covers the message");
    // Esc stops the drag: nothing moves.
    await page.keyboard.press("Escape");
    await copy.waitFor({ state: "detached", timeout: 5000 });
    await page.mouse.up();
    expect((await page.locator(".context-menu").count()) === 0, "a drag that was stopped opened a menu");
  });

  await step("makes the two lines compact, and puts the labels back in their column", async () => {
    await choose("Compact");
    await page.waitForFunction(() => [...document.querySelectorAll(".commit-row")].every((element) => element.offsetHeight === 40), null, { timeout: 5000 });
    await closePanel();
    await accessible("compact rows, with the labels under the message");
    await choose("Roomy");
    await closePanel();
    // The headings' menu, the command palette and Settings say where they are too.
    await page.locator(".list-header .message-heading").click({ button: "right" });
    expect((await page.getByRole("menuitemcheckbox", { name: "Branch labels under the message" }).getAttribute("aria-checked")) === "true", "the headings' menu doesn't say the labels are under the message");
    await page.getByRole("menuitemcheckbox", { name: "Branch labels beside the message" }).click();
    await list.locator(".message-labels").first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Commands" });
    await palette.locator("input").fill("branch labels under");
    await palette.locator("li", { hasText: "Branch labels under the message" }).first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Enter");
    await list.locator(".under-labels").first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Control+,");
    const settings = page.locator(".dialog", { hasText: "Settings" }).first();
    await settings.locator(".settings-nav").getByText("Commit list").click();
    const select = settings.getByRole("combobox", { name: "Branch labels" });
    expect((await select.inputValue()) === "under", `Settings says the labels are ${await select.inputValue()}`);
    await select.selectOption("column");
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });
    await heading.waitFor({ timeout: 5000 });
    for (const back of [".author-heading", ".date-heading"]) await page.locator(`.list-header ${back}`).waitFor({ timeout: 5000 });
    expect((await list.locator(".second-line").count()) === 0, "the rows still have two lines");
  });
}
