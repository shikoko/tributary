// The smoke test: Bisecting, resolving conflicts, comparing branches, blame and searching history.
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { decodePng } from "../../../e2e/png.mjs";

/**
 * Where the search box's kind of search ("Everything") is drawn in its box, in `page`'s own
 * screen pixels: the rows of the box above its capitals and below them, and the row of their
 * baseline and of the baseline of what's typed beside it (the box's placeholder). The words are
 * swapped for H's for it, in their own font and place (flat on the baseline, as tall as
 * capitals), and put back. The box's rows are those, in a column just after the H's, unlike
 * the search box's background above it; a row is the H's where, between their ends, one pixel
 * differs from the next by at least half the most any does. Their baseline is the last such
 * row. The rows above them are what's left of the box over the capitals' height in whole
 * screen pixels (the name's own height, --cap-pixels), as in centred.mjs: their top row is
 * only partly covered, and with the font hinted, as on the CI's Linux, it can be too faint to
 * count.
 */
async function searchKindRows(page) {
  const scale = await page.evaluate(() => devicePixelRatio);
  const where = await page.evaluate(() => {
    const label = document.querySelector(".search-mode-label");
    const input = document.querySelector(".search input");
    window.__searchKind = [label.firstChild.data, input.placeholder];
    label.firstChild.data = "HH";
    input.placeholder = "HH";
    const range = document.createRange();
    range.selectNodeContents(label);
    const words = range.getBoundingClientRect();
    const box = label.parentElement.getBoundingClientRect();
    const capitals = label.getBoundingClientRect().height;
    // The placeholder's H's, from where the box's words start, as wide as the name's.
    const typed = input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingLeft);
    return { top: box.top, bottom: box.bottom, left: words.left, right: words.right, typed, capitals };
  });
  let shot;
  try {
    shot = decodePng(await page.screenshot());
  } finally {
    await page.evaluate(() => {
      const [name, placeholder] = window.__searchKind;
      document.querySelector(".search-mode-label").firstChild.data = name;
      document.querySelector(".search input").placeholder = placeholder;
    });
  }
  const difference = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const column = Math.round((where.right + 4) * scale);
  const outside = shot.at(column, Math.round((where.top - 2) * scale));
  let [top, bottom] = Array(2).fill(Math.round(((where.top + where.bottom) / 2) * scale));
  while (difference(shot.at(column, top - 1), outside) > 6) top--;
  while (difference(shot.at(column, bottom + 1), outside) > 6) bottom++;
  /** The last row of the H's between `left` and `right` (CSS pixels): their baseline. */
  const baseline = (left, right) => {
    const rows = [];
    for (let y = top; y <= bottom; y++) {
      let sharpest = 0;
      for (let x = Math.ceil(left * scale) + 1; x < Math.floor(right * scale); x++) sharpest = Math.max(sharpest, difference(shot.at(x, y), shot.at(x - 1, y)));
      rows.push(sharpest);
    }
    const full = Math.max(...rows);
    return bottom - [...rows].reverse().findIndex((value) => value >= full / 2);
  };
  const last = baseline(where.left, where.right);
  const height = bottom - top + 1;
  const below = bottom - last;
  return { height, above: height - below - Math.round(where.capitals * scale), below, baseline: last, typedBaseline: baseline(where.typed, where.typed + where.right - where.left) };
}

export default async function ({ browserName, browser, userAgent, preview, page, demos, folder, locks, step, accessible, expect, dismissToast, row, scrollList, openNotebook }) {
  await openNotebook();

  await step("starts bisecting from the menu bar, from the newest tag before the checked-out commit", async () => {
    await page.locator(".menu-bar-item", { hasText: "Repository" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: /^History$/ }).hover();
    await page.locator(".menu-item", { hasText: "Find What Broke (Bisect)…" }).click();
    const dialog = page.locator(".dialog", { hasText: "Find the commit that broke it" });
    await dialog.waitFor({ timeout: 5000 });
    const chosen = await dialog.locator("select").evaluate((select) => select.selectedOptions[0]?.textContent ?? "");
    expect(chosen.startsWith("v0.2.0"), `it offered "${chosen}" first, not the v0.2.0 tag`);
    // Another commit to start from: how many commits it'll test follows it.
    const said = () => dialog.locator(".dialog-note-line").innerText();
    const before = await said();
    await dialog.locator("select").selectOption({ label: await dialog.locator("option").last().innerText() });
    expect((await said()) !== before, "choosing another commit didn't change how many there are to test");
    await accessible("starting a bisect from the menu bar");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("bisects to the first bad commit", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const head = git("rev-parse", "HEAD");
    // Bisecting checks out older commits: the demo's changes go aside meanwhile. (The app
    // may be reading the repository right then, holding one of git's locks for a moment, so
    // it's tried again for a few seconds whatever went wrong.)
    for (let tries = 0; ; tries++) {
      try {
        git("stash", "push", "-q", "--include-untracked", "-m", "smoke: bisect");
        break;
      } catch (e) {
        if (tries >= 20) throw e;
        await page.waitForTimeout(150);
      }
    }
    try {
      await page.keyboard.press("F5");
      // Once the app has read the repository again, with the stash: its row goes in near the
      // top and the commits below move down one. A right-click while they move landed on the
      // row that took the commit's place (High-contrast theme, on feature/themes, not in
      // main's history), and bisecting from there failed.
      await row("smoke: bisect").waitFor({ timeout: 10_000 });
      await row("Fix the note counter in the sidebar").click({ button: "right" });
      await page.locator(".menu-item", { hasText: "Find what broke since this commit (bisect)…" }).click();
      const dialog = page.locator(".dialog", { hasText: "Find the commit that broke it" });
      await dialog.waitFor({ timeout: 5000 });
      expect((await dialog.innerText()).includes("Fix the note counter in the sidebar"), `bisecting from the wrong commit: ${(await dialog.innerText()).replace(/\s+/g, " ")}`);
      await dialog.getByRole("button", { name: "Start bisecting" }).click();
      const bar = page.locator(".bisect-bar");
      const prompt = bar.filter({ hasText: "then say whether it's good or bad" });
      const failed = page.locator(".error-banner");
      // Started, or said why not: either way, without waiting the whole time for it.
      await prompt.or(failed).first().waitFor({ timeout: 15_000 }).catch(() => {});
      if (!(await prompt.count())) {
        // What the bar, an error and git said, so a failure here says why.
        const said = async (locator) => ((await locator.count()) ? (await locator.first().innerText()).replace(/\s+/g, " ").trim() : "nothing");
        let log;
        try {
          log = git("bisect", "log").split("\n").filter((line) => !line.startsWith("#")).join("; ");
        } catch {
          log = "not bisecting";
        }
        throw new Error(`no bisect prompt. The bar: ${await said(bar)}. An error: ${await said(failed)}. git bisect log: ${log}. git status: ${git("status", "--short") || "clean"}`);
      }
      // Everything after the good commit is bad: the first one after it is the culprit. Each
      // answer waits for the bar to be ready for it, or to have found the culprit: once found,
      // the bar has no Bad button (clicking it then, just as git finished, waited in vain).
      const found = bar.filter({ hasText: "Found it" });
      const ready = bar.getByRole("button", { name: "Bad", exact: true }).and(page.locator(":enabled"));
      for (let tries = 0; tries < 8; tries++) {
        await found.or(ready).first().waitFor({ timeout: 15_000 });
        if (await found.count()) break;
        const testing = await bar.locator(".mono").first().innerText();
        await ready.click();
        // Until git has taken the answer: the next commit to test, or the culprit.
        await page.waitForFunction(
          (before) => {
            const now = document.querySelector(".bisect-bar");
            return !!now && (now.textContent.includes("Found it") || (now.querySelector(".mono")?.textContent ?? before) !== before);
          },
          testing,
          { timeout: 15_000 },
        );
      }
      await bar.filter({ hasText: "Found it" }).filter({ hasText: "Use the editor kit's faster rendering" }).waitFor({ timeout: 10_000 });
      await page.locator(".bisect-tag.found").first().waitFor({ timeout: 5000 });
      await page.locator(".bisect-tag.good").first().waitFor({ timeout: 5000 });
      await bar.getByRole("button", { name: "Done" }).click();
      await bar.waitFor({ state: "detached", timeout: 10_000 });
      expect(git("rev-parse", "HEAD") === head && git("branch", "--show-current") === "main", "not back on main");
      await dismissToast();
    } finally {
      git("stash", "pop", "-q", "--index");
      await page.keyboard.press("F5");
    }
  });

  await step("resolves a merge conflict here, conflict by conflict, and undoes it", async () => {
    const folder = demos.notebook;
    const who = { GIT_AUTHOR_NAME: "Priya Nair", GIT_AUTHOR_EMAIL: "priya@example.com", GIT_COMMITTER_NAME: "Priya Nair", GIT_COMMITTER_EMAIL: "priya@example.com" };
    const git = (args, env = {}, input) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", env: { ...process.env, ...who, ...env }, input });
    const store = join(folder, "src", "store.ts");
    const before = readFileSync(store, "utf8");
    const head = git(["rev-parse", "HEAD"]).trim();
    const staged = git(["diff", "--cached", "--name-only"]).trim().split("\n").filter(Boolean);
    // Theirs, on a branch made without checking it out; mine, committed on main.
    const blob = git(["hash-object", "-w", "--stdin"], {}, before.replace("const VERSION = 2;", "const VERSION = 4;"));
    const index = join(folder, ".git", "smoke-theirs.index");
    git(["read-tree", "HEAD"], { GIT_INDEX_FILE: index });
    git(["update-index", "--cacheinfo", `100644,${blob.trim()},src/store.ts`], { GIT_INDEX_FILE: index });
    const tree = git(["write-tree"], { GIT_INDEX_FILE: index }).trim();
    rmSync(index, { force: true });
    git(["branch", "smoke/version", git(["commit-tree", tree, "-p", "HEAD", "-m", "Version 4"]).trim()]);
    writeFileSync(store, before.replace("const VERSION = 2;", "const VERSION = 3;"));
    git(["commit", "-q", "-m", "Version 3", "--", "src/store.ts"]);
    // A merge needs nothing staged.
    if (staged.length) git(["reset", "-q", "--", ...staged]);
    try {
      git(["merge", "smoke/version"]);
    } catch {
      // It stops with the conflict, as it should.
    }
    expect(git(["ls-files", "-u"]).includes("src/store.ts"), "no conflict to resolve");
    await page.keyboard.press("F5");
    await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
    await page.locator(".details .conflicts .file", { hasText: "store.ts" }).click();
    const card = page.locator(".conflict-card").first();
    await card.waitFor({ timeout: 10_000 });
    const save = page.getByRole("button", { name: "Save and mark resolved" });
    expect(await save.isDisabled(), "saving before every conflict was resolved");
    await card.getByRole("button", { name: "Theirs", exact: true }).click();
    await save.click();
    await page.locator(".toast", { hasText: "Resolved the conflicts in store.ts" }).waitFor({ timeout: 10_000 });
    expect(git(["ls-files", "-u"]).trim() === "", "still conflicted after saving");
    expect(readFileSync(store, "utf8").includes("const VERSION = 4;"), "theirs wasn't kept");
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    await page.locator(".toast", { hasText: "Put the conflicts back" }).waitFor({ timeout: 10_000 });
    expect(readFileSync(store, "utf8").includes("<<<<<<<"), "the conflict didn't come back");
    await dismissToast();
    await page.keyboard.press("Escape");
    // Back as it was, for the steps after this one.
    git(["merge", "--abort"]);
    git(["reset", "-q", "--soft", head]);
    git(["reset", "-q", "--", "src/store.ts"]);
    writeFileSync(store, before);
    if (staged.length) git(["add", "--", ...staged]);
    git(["branch", "-q", "-D", "smoke/version"]);
    await page.keyboard.press("F5");
    await page.locator(".operation-bar").waitFor({ state: "detached", timeout: 10_000 });
  });

  await step("compares a branch with the checked-out one, and opens a file's change", async () => {
    await page.locator(".commit-list .ref-pill:is([title^='Branch feature/export (local'], [data-hint^='Branch feature/export (local'])").first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Compare with main" }).click();
    const panel = page.locator(".compare-panel");
    await panel.locator(".file", { hasText: "zip.ts" }).click({ timeout: 10_000 });
    const facts = await panel.locator(".compare-facts").innerText();
    expect(/feature\/export has \d+ commits? that main doesn't/.test(facts), `facts "${facts}"`);
    const view = page.locator(".diff-view");
    await view.locator(".diff-source", { hasText: "main → feature/export" }).waitFor({ timeout: 10_000 });
    await view.locator(".diff-row.added").first().waitFor({ timeout: 10_000 });
    // Esc closes the file's changes, then the comparison.
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    await panel.getByRole("button", { name: "Directly" }).click();
    await panel.locator(".files h3", { hasText: /different files/ }).waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("lists the commits a branch is missing, marks the ones cherry-picked onto it already, and selects the rest", async () => {
    const folder = demos.notebook;
    const git = (args, env = {}, input) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", env: { ...process.env, ...env }, input }).trim();
    // smoke/stable: main before "Speed up opening large notebooks", with a cherry-picked copy
    // of feature/themes' "Add a theme picker" (the same change, another commit), made
    // without touching the working tree. Dated as the original, below feature/themes' tip.
    const base = git(["log", "-1", "--format=%H", "--grep=^Merge pull request #18", "main"]);
    const theme = git(["log", "-1", "--format=%H", "--grep=^Add a theme picker", "feature/themes"]);
    const index = join(folder, ".git", "smoke-stable.index");
    git(["read-tree", base], { GIT_INDEX_FILE: index });
    git(["apply", "--cached"], { GIT_INDEX_FILE: index }, `${git(["diff", "--binary", `${theme}^`, theme])}\n`);
    const tree = git(["write-tree"], { GIT_INDEX_FILE: index });
    rmSync(index, { force: true });
    const [name, email, date] = git(["log", "-1", "--format=%an%x00%ae%x00%aI", theme]).split("\0");
    const who = { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_COMMITTER_DATE: date };
    git(["branch", "smoke/stable", git(["commit-tree", tree, "-p", base, "-m", "Add a theme picker"], who)]);
    const banner = page.locator(".missing-banner");
    try {
      await page.keyboard.press("F5");
      const tip = (branch) => page.locator(".commit-row", { has: page.locator(".ref-pill", { hasText: new RegExp(`^${branch}$`) }) });
      await tip("smoke/stable").waitFor({ timeout: 10_000 });
      // The two branches' tips, compared: what feature/themes has that smoke/stable doesn't.
      await row("High-contrast theme").click();
      await tip("smoke/stable").click({ modifiers: ["ControlOrMeta"] });
      await tip("smoke/stable").click({ button: "right" });
      await page.locator(".menu-item", { hasText: "Compare these two commits" }).click();
      const panel = page.locator(".compare-panel");
      const show = panel.locator(".compare-history");
      await show.waitFor({ timeout: 10_000 });
      const facts = (await panel.locator(".compare-facts p").first().innerText()).replace(/\s+/g, " ");
      expect(facts === "feature/themes has 3 commits that smoke/stable doesn't, and smoke/stable has 1 commit that feature/themes doesn't.", `facts "${facts}"`);
      expect((await show.innerText()) === "Show feature/themes's 3 commits in the history", `the button says "${await show.innerText()}"`);
      await show.click();
      expect((await show.getAttribute("aria-pressed")) === "true", "the button doesn't show it's pressed");

      // Only those three are listed, the one smoke/stable has a copy of greyed and marked.
      await banner.getByText("1 of them was cherry-picked onto smoke/stable already.").waitFor({ timeout: 10_000 });
      const said = (await banner.innerText()).replace(/\s+/g, " ");
      expect(said.startsWith("The 3 commits feature/themes has that smoke/stable doesn't."), `the banner says "${said}"`);
      await page.waitForFunction(() => document.querySelectorAll(".commit-row").length === 3, null, { timeout: 10_000 });
      const listed = await page.locator(".commit-row .summary").allInnerTexts();
      expect(["High-contrast theme", "Add a theme picker", "Speed up opening large notebooks"].every((summary) => listed.includes(summary)), `listed: ${listed.join(" | ")}`);
      const picked = page.locator(".commit-row.picked");
      expect((await picked.count()) === 1, `${await picked.count()} rows are marked as picked`);
      const pickedRow = await picked.innerText();
      expect(pickedRow.includes("Add a theme picker") && pickedRow.includes("In smoke/stable"), `the picked row: ${pickedRow.replace(/\s+/g, " ")}`);
      await accessible("the commits a branch is missing, one of them picked already");

      // A list of ids pasted from a column searches only these commits.
      const box = page.getByLabel("Search commits");
      const search = page.locator(".search-banner");
      await box.focus();
      await box.evaluate((input, text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }, "#15\r\n#18\r\n");
      expect((await box.inputValue()) === "#15 #18", `pasted as "${await box.inputValue()}"`);
      await search.getByText("No commits mention any of the 2 IDs.").waitFor({ timeout: 10_000 });
      await box.press("Escape");
      await box.press("Escape");
      await search.waitFor({ state: "detached", timeout: 5000 });

      // The other two, selected together: the selection's panel takes the comparison's place.
      await banner.getByRole("button", { name: "Select the 2 not in smoke/stable" }).click();
      await panel.waitFor({ state: "detached", timeout: 5000 });
      await page.getByText("2 commits selected", { exact: false }).first().waitFor({ timeout: 5000 });
      const selected = await page.locator(".commit-row.selected .summary").allInnerTexts();
      expect(selected.length === 2 && !selected.includes("Add a theme picker"), `selected: ${selected.join(" | ")}`);
      await page.locator(".commit-row.selected").first().click({ button: "right" });
      await page.locator(".menu-item", { hasText: "Cherry-pick 2 commits onto main" }).waitFor({ timeout: 5000 });
      await page.keyboard.press("Escape");
      await page.locator('[role="menu"]').waitFor({ state: "detached", timeout: 5000 });

      // Esc drops the selection, then lists the whole history again.
      await page.keyboard.press("Escape");
      expect((await banner.count()) === 1, "the first Esc closed the list of missing commits, not the selection");
      await page.keyboard.press("Escape");
      await banner.waitFor({ state: "detached", timeout: 5000 });
      await page.locator(".commit-row", { hasText: "Uncommitted changes" }).waitFor({ timeout: 10_000 });

      // In the whole history, the ids find the merges that mention them, and the one none
      // does is named.
      await box.fill("#15, #18, #99");
      await search.getByText("2 commits mention 2 of the 3 IDs.").waitFor({ timeout: 10_000 });
      await search.getByText("#99 isn't in any commit.").waitFor({ timeout: 5000 });
      expect(/of 2$/.test(await page.locator(".search-count").innerText()), `count: "${await page.locator(".search-count").innerText()}"`);
      await box.press("Escape");
      await box.press("Escape");
    } finally {
      if (await banner.count()) await banner.getByRole("button", { name: "Close (Esc)" }).click();
      await page.keyboard.press("Escape");
      await page.locator(".compare-panel").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
      git(["branch", "-q", "-D", "smoke/stable"]);
      await page.keyboard.press("F5");
      await scrollList("top");
    }
  });

  await step("shows who changed each line of a file, and goes to their commit", async () => {
    await row("Speed up opening large notebooks").click();
    await page.locator(".details .file", { hasText: "store.ts" }).first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Who changed each line" }).click();
    const view = page.locator(".blame-view");
    await view.locator(".blame-gutter", { hasText: "Maya Chen" }).first().waitFor({ timeout: 10_000 });
    expect((await view.locator(".blame-gutter", { hasText: "Priya Nair" }).count()) > 0, "Priya's lines aren't credited to her");
    await accessible("who changed each line");
    // Step back to the version before Priya's change: those lines were Maya's then.
    const priya = view.locator(".blame-gutter-cell", { has: page.locator(".blame-gutter", { hasText: "Priya Nair" }) }).first();
    await priya.hover();
    await priya.locator(".blame-back").click();
    await view.locator(".diff-source", { hasText: /^Before / }).waitFor({ timeout: 10_000 });
    await view.locator(".blame-gutter", { hasText: "Maya Chen" }).first().waitFor({ timeout: 10_000 });
    expect((await view.locator(".blame-gutter", { hasText: "Priya Nair" }).count()) === 0, "Priya's change is still there before it");
    await view.getByRole("button", { name: "Back", exact: true }).click();
    await view.locator(".blame-gutter", { hasText: "Priya Nair" }).first().waitFor({ timeout: 10_000 });
    // Maya's lines come from "Store notes in IndexedDB": clicking goes there.
    await view.locator(".blame-gutter", { hasText: "Maya Chen" }).first().click();
    await page.locator(".details", { hasText: "Store notes in IndexedDB" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // Back near the top, where the next steps expect the list.
    await scrollList("top");
    await row("Speed up opening large notebooks").click();
  });

  await step("searches every branch for commits that changed a file, or some code", async () => {
    const box = page.getByLabel("Search commits");
    const count = page.locator(".search-count");
    const settled = () =>
      page.waitForFunction(() => {
        const text = document.querySelector(".search-count")?.textContent ?? "";
        return text !== "" && !text.includes("Searching");
      }, null, { timeout: 10_000 });
    await page.getByLabel("Search in").selectOption("files");
    await box.fill("store");
    await settled();
    expect(/of 2/.test(await count.innerText()), `files: "${await count.innerText()}"`);
    await page.locator(".commit-row.primary", { hasText: "Speed up opening large notebooks" }).waitFor({ timeout: 5000 });
    await page.getByLabel("Search in").selectOption("code");
    await box.fill("PAGE_SIZE");
    await page.waitForTimeout(100);
    await settled();
    expect(/1 of 1/.test(await count.innerText()), `code: "${await count.innerText()}"`);
    await box.press("Escape");
    await page.getByLabel("Search in").selectOption("everything");
    await box.press("Escape");
  });

  await step("keeps the kind of search in the middle of its box, on the line of what's typed beside it, at 100% to 200%", async () => {
    // The menu's own words were centred by the font's whole line, and drawn high in its box:
    // at 150%, in the app's window on Windows, "Everything" had 9 screen pixels of the box
    // above it and 11 below (12 and 15 at 200%). Where the room is an odd number of pixels
    // (at 100% and 200%), the extra one is above, never below, and the name is on the baseline
    // of what's typed beside it. In a browser of its own at each scale, as a display set to it
    // gives one (a page scaled by Playwright is laid out in CSS pixels, and rounds otherwise),
    // with the window's content a pixel lower too: where the box starts, on an odd or an even
    // screen pixel, decides which way things round. The option is Chromium's.
    if (browserName !== "chromium") return;
    for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
      const scaled = await browser.browserType().launch({ args: [`--force-device-scale-factor=${scale}`, "--window-size=1440,860"] });
      try {
        const page = await scaled.newPage({ viewport: null, userAgent });
        await page.addInitScript((pick) => {
          window.__PREVIEW__ = { pick, pullRequests: [] };
          localStorage.setItem("tributary.fetch.auto", "false");
          localStorage.setItem("tributary.whatsNew.seen", JSON.stringify("999.0.0"));
          localStorage.setItem("tributary.tours.off", "true");
          localStorage.setItem("tributary.ai.offered", "true");
        }, demos.notebook);
        await page.goto(preview.url);
        await page.getByText("Open repository").first().click();
        await page.waitForSelector(".commit-row");
        await page.evaluate(() => document.fonts.ready);
        expect((await page.evaluate(() => devicePixelRatio)) === scale, `the page's scale is ${await page.evaluate(() => devicePixelRatio)}, not ${scale}`);
        await page.mouse.move(700, 855);
        const found = [];
        for (const lower of [0, 1]) {
          await page.evaluate((lower) => {
            const root = document.getElementById("root");
            root.style.marginTop = lower ? `${lower}px` : "";
            root.style.height = lower ? `calc(100% - ${lower}px)` : "";
          }, lower);
          for (const kind of ["everything", "messages", "code"]) {
            const menu = page.getByLabel("Search in");
            await menu.selectOption(kind);
            await menu.blur();
            await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"), null, { timeout: 3000 }).catch(() => {});
            const { height, above, below, baseline, typedBaseline } = await searchKindRows(page);
            const whole = Number.isInteger(22 * scale);
            const name = `${kind}${lower ? ", a pixel lower" : ""}`;
            if (Math.abs(above - below) > 1 || (whole && above < below)) found.push(`${name}: ${above} above, ${below} below (of ${height})`);
            if (whole && baseline !== typedBaseline) found.push(`${name}: its baseline is on row ${baseline}, what's typed beside it on row ${typedBaseline}`);
          }
          await page.getByLabel("Search in").selectOption("everything");
        }
        expect(found.length === 0, `at ${scale * 100}%: ${found.join("; ")}`);
      } finally {
        await scaled.close();
      }
    }
  });

  await step("searches everything at once, and lists what it found by kind beside the history", async () => {
    const box = page.getByLabel("Search commits");
    await box.fill("export");
    const results = page.locator(".search-results");
    await results.waitFor({ timeout: 5000 });
    const group = (title) => results.locator(".search-results-group", { has: page.locator(".search-results-title", { hasText: title }) });
    await group("Messages").locator(".search-result", { hasText: "Export notes as Markdown" }).waitFor({ timeout: 10_000 });
    await group("Branches and tags").locator(".search-result", { hasText: "feature/export" }).first().waitFor({ timeout: 5000 });
    await group("Files").locator(".search-result", { hasText: "src/export/markdown.ts" }).waitFor({ timeout: 5000 });
    // In the sidebar's place and as wide: the history, and the search box above it, stay put.
    const left = async (selector) => Math.round((await page.locator(selector).first().boundingBox()).x);
    expect(Math.abs((await left(".search")) - (await left(".commit-list"))) <= 1, `the search box starts at ${await left(".search")}px, the history at ${await left(".commit-list")}px`);
    // Code comes last: once it's there, nothing is still being searched.
    await page.waitForFunction(() => !document.querySelector(".search-results")?.textContent?.includes("searching…"), null, { timeout: 15_000 });
    // The results (the history beside them is faded on purpose, but for the matches).
    await accessible("the results of a search of everything", page, { within: ".search-results" });
    // A message found goes to its commit in the history.
    await group("Messages").locator(".search-result", { hasText: "Export notes as Markdown" }).click();
    await page.locator(".commit-row.selected", { hasText: "Export notes as Markdown" }).waitFor({ timeout: 5000 });
    // A file found searches the commits that changed it.
    await group("Files").locator(".search-result", { hasText: "src/export/markdown.ts" }).click();
    expect((await page.getByLabel("Search in").inputValue()) === "files", "a file found didn't search files");
    expect((await box.inputValue()) === "src/export/markdown.ts", `searching "${await box.inputValue()}"`);
    await results.waitFor({ state: "detached", timeout: 5000 });
    // A prefix searches one kind.
    await page.getByLabel("Search in").selectOption("everything");
    await box.fill("author:priya");
    expect((await page.getByLabel("Search in").inputValue()) === "authors", "author: didn't search authors");
    expect((await box.inputValue()) === "priya", `searching "${await box.inputValue()}"`);
    await page.getByLabel("Search in").selectOption("everything");
    await box.press("Escape");
    await box.press("Escape");
  });

  await step("shows only a search's matches, and Shift-click picks a range of them", async () => {
    const box = page.getByLabel("Search commits");
    const rows = page.locator(".commit-row");
    const bar = page.locator(".search-banner");
    const only = bar.getByRole("switch", { name: "Only these commits" });
    const texts = () => rows.evaluateAll((list) => list.map((each) => each.textContent ?? ""));
    await page.getByLabel("Search in").selectOption("messages");
    await box.fill("sync");
    await page.waitForFunction(() => /of \d|\d match/.test(document.querySelector(".search-count")?.textContent ?? ""), null, { timeout: 10_000 });
    const total = Number(/(\d+)(?: match|$)/.exec((await page.locator(".search-count").innerText()).trim())?.[1]);
    expect(total >= 5, `"sync" matched ${total} commits`);
    expect((await rows.count()) > total, "every commit is listed before the switch is on");
    expect((await bar.innerText()).includes(`${total} commits match sync`), `the bar says "${await bar.innerText()}"`);
    expect((await only.getAttribute("aria-checked")) === "false", "the switch started on");

    await only.click();
    await page.waitForFunction((total) => document.querySelectorAll(".commit-row").length === total, total, { timeout: 10_000 }).catch(() => {});
    const shown = await texts();
    expect(shown.length === total, `with the switch on, ${shown.length} rows are listed for ${total} matches`);
    expect(shown.every((text) => /sync/i.test(text)), `a row that doesn't match is listed: ${shown.find((text) => !/sync/i.test(text))}`);
    expect((await only.getAttribute("aria-checked")) === "true", "the switch didn't stay on");
    await bar.getByText(`Showing the ${total} commits that match sync`).waitFor({ timeout: 5000 });
    expect(!(await page.locator(".commit-row", { hasText: "Uncommitted changes" }).count()), "the uncommitted changes are listed");

    // Shift-click: a range of matches, and nothing in between.
    await row("Add a sync client skeleton").click();
    await row("Sync deleted notes").click({ modifiers: ["Shift"] });
    await page.getByText(/\d commits selected/i).first().waitFor({ timeout: 5000 });
    const selected = await page.locator(".commit-row.selected").evaluateAll((list) => list.map((each) => each.textContent ?? ""));
    expect(selected.length >= 2 && selected.every((text) => /sync/i.test(text)), `selected: ${selected.join(" | ")}`);
    await row("Retry failed sync requests").click({ button: "right" });
    await page.locator(".menu-item", { hasText: `Cherry-pick ${selected.length} commits` }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");

    // Another search keeps the switch on: its matches replace them.
    await box.fill("export");
    await page.waitForFunction(() => {
      const list = [...document.querySelectorAll(".commit-row")];
      return list.length > 0 && list.every((each) => /export/i.test(each.textContent ?? ""));
    }, null, { timeout: 10_000 });

    // The bar's Close (Esc) lists everything again; the switch stays on for the next search,
    // until it's turned off.
    await bar.getByRole("button", { name: "Close (Esc)" }).click();
    await bar.waitFor({ state: "detached", timeout: 5000 });
    await page.locator(".commit-row", { hasText: "Uncommitted changes" }).waitFor({ timeout: 10_000 });
    await box.fill("sync");
    await bar.getByText(/Showing the \d+ commits/).waitFor({ timeout: 10_000 });
    await only.click();
    expect((await only.getAttribute("aria-checked")) === "false", "the switch didn't turn off");
    await page.locator(".commit-row", { hasText: "Uncommitted changes" }).waitFor({ timeout: 10_000 });
    await page.getByLabel("Search in").selectOption("everything");
    await box.press("Escape");
    await box.press("Escape");
  });
}
