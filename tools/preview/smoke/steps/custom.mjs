// The smoke test: custom commands. Setting one up step by step in Settings from a commit's
// menu (the values offered after a "{", a value Tributary doesn't know, Try it), running it
// from there (asking first, then not), what it printed in the Activity panel's Custom
// commands tab (and the panel's header, its words on one line), a saved one's summary (its
// caption clear of Try it, room under its last part) and changing one part of it, the
// toolbar's Open menu,
// a quiet one asking for a value from the command palette, one that came with imported
// settings (saved before there was a choice of what it does), stopping one that's running,
// one that runs a while before it prints (no box until it does; the command copied from its
// row, what it printed from its box, and the same in the Git commands tab), one that fails, one that opens a file and one that opens a web page, and one put in a
// branch's menu itself, with a long one cut short under Custom commands. A program's arguments
// in boxes of their own (changed, added, filled in from { }, moved by dragging or the arrow keys,
// taken out), a file typed as the program (run by the program that opens it, or opened as a
// file), a command kept to some of the repositories Tributary knows, and a program that opens a
// window of its own, run as an app: picked for it, shown as open with its output until it closes.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { decodePng } from "../../../e2e/png.mjs";

/** Waits a moment for a box to say `want`, as it can after something else changes it. */
const settled = async (box, want) => {
  for (let tries = 0; tries < 20 && (await box.inputValue()) !== want; tries++) await new Promise((done) => setTimeout(done, 100));
};

/**
 * The rows of pixels the words of each element in `root` matching `selectors` are drawn on,
 * from the top of their capitals to their baseline: `[selector, first, last]`, in `root`'s
 * own screenshot. The words are swapped for H's for it, in their own font and place (flat on
 * the baseline, as tall as capitals), and put back. A row is theirs where, between their
 * ends, one pixel differs from the next by at least half the most any does.
 */
async function wordRows(page, root, selectors) {
  const box = await root.boundingBox();
  const words = await root.evaluate((element, selectors) => {
    window.__wordRows = [];
    // Every one swapped before any is measured: H's are narrower, and move what's after them.
    const swapped = selectors.flatMap((selector) =>
      [...element.querySelectorAll(selector)].flatMap((each) => {
        const walker = document.createTreeWalker(each, NodeFilter.SHOW_TEXT);
        let text = null;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.data.trim()) continue;
          window.__wordRows.push([node, node.data]);
          node.data = "H".repeat(Math.min(node.data.trim().length, 6));
          text = node;
        }
        return text ? [{ selector, text }] : [];
      }),
    );
    const left = element.getBoundingClientRect().left;
    return swapped.map(({ selector, text }) => {
      const range = document.createRange();
      range.selectNodeContents(text);
      const rect = range.getBoundingClientRect();
      return { selector, left: rect.left - left, right: rect.right - left };
    });
  }, selectors);
  const shot = decodePng(await page.screenshot({ clip: box }));
  await root.evaluate(() => {
    for (const [node, data] of window.__wordRows.reverse()) node.data = data;
  });
  const difference = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  return words.map(({ selector, left, right }) => {
    const ink = [];
    for (let y = 0; y < shot.height; y++) {
      let sharpest = 0;
      for (let x = Math.ceil(left) + 1; x < Math.min(Math.floor(right), shot.width); x++) sharpest = Math.max(sharpest, difference(shot.at(x, y), shot.at(x - 1, y)));
      ink.push(sharpest);
    }
    const full = Math.max(...ink);
    return [selector, ink.findIndex((value) => value >= full / 2), ink.length - 1 - [...ink].reverse().findIndex((value) => value >= full / 2)];
  });
}

/**
 * Waits until nothing in `locator` is moving: no animation with an end is running (one that
 * goes on, like a spinner, doesn't count), for a few frames in a row, as one can start when
 * another ends (a tab's list coming in once the last one has faded out).
 */
const still = (locator) =>
  locator.evaluate(async (element) => {
    for (let quiet = 0; quiet < 3; ) {
      const moving = element.getAnimations({ subtree: true }).filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime !== Infinity);
      if (moving.length > 0) {
        quiet = 0;
        await Promise.all(moving.map((animation) => animation.finished.catch(() => {})));
      } else {
        quiet++;
        await new Promise((done) => requestAnimationFrame(done));
      }
    }
  });

/**
 * The switches on screen whose highlight (SwitchHighlight) isn't exactly over their picked
 * button, or whose picked button still draws its own background under it, in a few words each.
 */
const highlightsOff = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".switch-highlight:not([hidden])")].flatMap((highlight) => {
      const picked = highlight.parentElement.querySelector(":scope > button.selected");
      if (!picked) return [`a highlight in .${highlight.parentElement.className.split(" ").join(".")} with no button picked`];
      const name = `"${picked.textContent.trim()}"`;
      const drawn = highlight.getBoundingClientRect();
      const button = picked.getBoundingClientRect();
      const off = ["left", "top", "width", "height"].filter((side) => Math.abs(drawn[side] - button[side]) > 0.02);
      const background = getComputedStyle(picked).backgroundColor;
      return [
        ...(off.length > 0 ? [`${name}'s highlight: ${off.map((side) => `${side} ${drawn[side].toFixed(2)}, not ${button[side].toFixed(2)}`).join(", ")}`] : []),
        ...(/^(transparent|rgba\(.*,\s*0\))$/.test(background) ? [] : [`${name} draws its own background too (${background})`]),
      ];
    }),
  );

/** Change a stored setting as the app does, so every place showing it follows. */
const setting = (page, key, value) =>
  page.evaluate(
    ([key, value]) => {
      localStorage.setItem(`tributary.${key}`, JSON.stringify(value));
      window.dispatchEvent(new CustomEvent("tributary:setting", { detail: { key, value } }));
    },
    [key, value],
  );

export default async function ({ browserName, page, demos, step, accessible, expect, dismissToast, row, openNotebook }) {
  const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
  await openNotebook();
  const menu = page.locator(".context-menu").first();
  const submenu = menu.locator(".context-menu");
  const panel = page.locator(".activity-panel");
  const palette = page.getByRole("dialog", { name: "Commands" });
  const fixed = git("log", "--all", "--format=%H", "--grep=Fix the note counter in the sidebar", "-1");
  const command = async (label) => {
    await page.keyboard.press("Control+k");
    await palette.locator("input").fill(label);
    const first = palette.locator("li").first();
    await first.waitFor({ timeout: 5000 });
    expect(((await first.textContent()) ?? "").startsWith(label), `the palette's first command is ${await first.textContent()}`);
    await page.keyboard.press("Enter");
    await palette.waitFor({ state: "detached", timeout: 5000 });
  };
  /** Starts counting the calls to the backend's `command`: the function it gives back stops, and says how many there were. */
  const counting = (command) => {
    let count = 0;
    const listener = (request) => {
      if (!request.url().endsWith("/__preview/invoke")) return;
      try {
        if (JSON.parse(request.postData() ?? "{}").command === command) count++;
      } catch {
        // Not a JSON call: not one of `command`'s.
      }
    };
    page.on("request", listener);
    return () => {
      page.off("request", listener);
      return count;
    };
  };
  /** The studio was opened before: Tributary knows it, from its recent repositories. */
  const studioOpenedBefore = () =>
    page.evaluate((repo) => {
      const key = "tributary.recentRepositories";
      const recent = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (!recent.some((one) => one.path === repo.path)) localStorage.setItem(key, JSON.stringify([...recent, repo]));
    }, { path: demos.studio, name: basename(demos.studio) });
  /** A run in the Activity panel's Custom commands tab, by its command's name. */
  const run = (name) => panel.locator(".custom-run", { has: page.locator(".custom-run-name", { hasText: name }) });
  const settings = page.getByRole("alertdialog", { name: "Settings" });
  const next = () => settings.getByRole("button", { name: "Next" }).click();
  const heading = (name) => settings.getByRole("heading", { name }).waitFor({ timeout: 5000 });
  const openSettings = async () => {
    await page.keyboard.press("Control+,");
    await settings.getByRole("tab", { name: "Custom commands", exact: true }).click();
  };
  const closeSettings = async () => {
    await settings.getByRole("button", { name: "Done" }).click();
    await settings.waitFor({ state: "detached", timeout: 5000 });
  };
  /** A new command that runs a program, from Settings → Custom commands: its line, where it's started, and its name. */
  const make = async (name, line, places, more = async () => {}) => {
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await heading("What should it do?");
    await next();
    await settings.getByRole("combobox", { name: "Command line" }).fill(line);
    await next();
    await heading("Where do you want to start it?");
    for (const [place, on] of Object.entries(places)) await settings.getByRole("checkbox", { name: new RegExp(`^${place}`) }).setChecked(on);
    await more();
    await next();
    await settings.getByRole("textbox", { name: "Name" }).fill(name);
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: `Added the custom command ${name}` }).waitFor({ timeout: 5000 });
    await dismissToast();
  };

  await step("offers to set up a custom command in a commit's menu, and makes one step by step in Settings", async () => {
    await row("Fix the note counter in the sidebar").click({ button: "right" });
    await menu.waitFor({ timeout: 5000 });
    await menu.getByRole("menuitem", { name: "Set up a custom command…" }).click();
    await settings.waitFor({ timeout: 5000 });
    // 1. What it does: running a program, unless another is picked.
    await heading("What should it do?");
    const steps = settings.getByRole("list", { name: "Steps" });
    expect((await steps.getByRole("listitem").count()) === 4, "there aren't four steps");
    expect((await settings.getByRole("radio", { name: /^Run a program/ }).getAttribute("aria-checked")) === "true", "running a program isn't picked");
    // The arrow keys pick another, as in any choice of one.
    await settings.getByRole("radio", { name: /^Run a program/ }).focus();
    await page.keyboard.press("ArrowUp");
    expect((await settings.getByRole("radio", { name: /^Open a web page/ }).getAttribute("aria-checked")) === "true", "the arrow didn't pick the one above");
    await page.keyboard.press("ArrowDown");
    await accessible("a new custom command's first step");
    await next();

    // 2. What it runs: one line, as in a terminal. Not without one.
    await heading("What should it run?");
    const line = settings.getByRole("combobox", { name: "Command line" });
    await next();
    await settings.getByRole("alert").filter({ hasText: "Choose the program it runs." }).waitFor({ timeout: 5000 });
    await line.fill('git show --no-patch "--format=%H %s"');
    // A value from the buttons goes in as an argument of its own, explained when the pointer is on it.
    const sha = settings.getByRole("button", { name: "Commit SHA {sha}" });
    await sha.hover();
    await settings.locator(".setup-explained", { hasText: "is the commit you right-click" }).waitFor({ timeout: 5000 });
    await sha.click();
    expect((await line.inputValue()) === 'git show --no-patch "--format=%H %s" {sha}', `the line is ${await line.inputValue()}`);
    // A "{" offers the values Tributary fills in, narrowed as it's typed.
    await line.press("End");
    await line.pressSequentially(" {");
    const offers = settings.getByRole("listbox", { name: "Values Tributary fills in" });
    await offers.waitFor({ timeout: 5000 });
    expect((await offers.getByRole("option").count()) === 6, `${await offers.getByRole("option").count()} values offered`);
    await accessible("the values offered after a {");
    await line.pressSequentially("bra");
    expect((await offers.getByRole("option").count()) === 1, "typing didn't narrow the values");
    await line.press("Enter");
    await offers.waitFor({ state: "detached", timeout: 5000 });
    expect((await line.inputValue()).endsWith(" {branch}"), `the line is ${await line.inputValue()}`);
    // One Tributary doesn't know, with the one most likely meant.
    await line.press("End");
    await line.pressSequentially(" {repoPath}");
    await settings.getByText("Tributary doesn't know {repoPath}. Did you mean {folder}?").waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Use {folder}" }).click();
    expect((await line.inputValue()).endsWith(" {branch} {folder}"), `the line is ${await line.inputValue()}`);
    await line.fill('git show --no-patch "--format=%H %s" {sha}');
    // The program, then its arguments. Its values aren't filled in: it isn't kept to a repository yet.
    const head = git("rev-parse", "HEAD");
    await settings.getByText("It runs:", { exact: true }).waitFor({ timeout: 5000 });
    await settings.locator(".setup-preview-name", { hasText: "git" }).waitFor({ timeout: 5000 });
    await settings.getByText("With these 4 arguments").waitFor({ timeout: 5000 });
    const arg = settings.getByRole("list", { name: "Arguments" }).getByRole("listitem");
    expect((await arg.count()) === 4, `${await arg.count()} argument boxes`);
    expect((await arg.nth(3).getByRole("textbox", { name: "Argument 4" }).inputValue()) === "{sha}", "the fourth box isn't {sha}");
    expect((await settings.locator(".setup-arg-fills").count()) === 0, "it fills in the open repository's values");
    // Trying it shows what it printed, there and then: on the open repository.
    await settings.getByRole("button", { name: "Try it" }).click();
    const subject = git("log", "-1", "--format=%s");
    await settings.getByLabel("What it printed").filter({ hasText: `${head} ${subject}` }).waitFor({ timeout: 15_000 });
    await settings.getByText("It worked", { exact: true }).waitFor({ timeout: 5000 });
    await accessible("a new custom command's second step");
    await next();

    // 3. Where it's started: the commit's menu, as it was set up from there, each with a picture.
    await heading("Where do you want to start it?");
    expect(await settings.getByRole("checkbox", { name: /^A commit's menu/ }).isChecked(), "a commit's menu isn't ticked");
    expect(!(await settings.getByRole("checkbox", { name: /^A branch's menu/ }).isChecked()), "a branch's menu is ticked");
    expect(!(await settings.getByRole("checkbox", { name: /^The command palette/ }).isChecked()), "the command palette is ticked");
    expect((await settings.locator(".place-picture").count()) === 4, "a place has no picture");
    // Each picture's menus are all in it, however long the command's name.
    const cut = await settings.locator(".place-picture").evaluateAll((pictures) =>
      pictures.flatMap((picture) => {
        const edge = picture.getBoundingClientRect();
        return [...picture.querySelectorAll(".context-menu, .palette")]
          .filter((one) => {
            const box = one.getBoundingClientRect();
            return box.left < edge.left - 1 || box.right > edge.right + 1 || box.bottom > edge.bottom + 1;
          })
          .map((one) => one.textContent.slice(0, 40));
      }),
    );
    expect(cut.length === 0, `cut off in a picture: ${cut.join("; ")}`);
    // Not none.
    await settings.getByRole("checkbox", { name: /^A commit's menu/ }).uncheck();
    await next();
    await settings.getByRole("alert").filter({ hasText: "Pick at least one place to start it from." }).waitFor({ timeout: 5000 });
    await settings.getByRole("checkbox", { name: /^A commit's menu/ }).check();
    await accessible("a new custom command's third step");
    await next();

    // 4. Its name, and how it runs.
    await heading("What should it be called?");
    expect(await settings.getByRole("checkbox", { name: /^Ask before it runs/ }).isChecked(), "it doesn't ask first");
    await settings.getByRole("button", { name: "Save" }).click();
    await settings.getByRole("alert").filter({ hasText: "Give it a name." }).waitFor({ timeout: 5000 });
    await settings.getByRole("textbox", { name: "Name" }).fill("Show the commit");
    await accessible("a new custom command's last step");
    // Back keeps what was typed.
    await settings.getByRole("button", { name: "Back" }).click();
    await heading("Where do you want to start it?");
    await next();
    expect((await settings.getByRole("textbox", { name: "Name" }).inputValue()) === "Show the commit", "going back lost the name");
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Added the custom command Show the commit" }).waitFor({ timeout: 5000 });
    // Back at the list, with it in.
    await settings.locator(".settings-code", { hasText: 'git show --no-patch "--format=%H %s" {sha}' }).waitFor({ timeout: 5000 });
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tributary.customCommands")));
    expect(stored.length === 1 && stored[0].kind === "run" && JSON.stringify(stored[0].args) === JSON.stringify(["show", "--no-patch", "--format=%H %s", "{sha}"]), `saved ${JSON.stringify(stored)}`);
    await closeSettings();
    // Only in the commit menu: a branch's label still offers to set one up.
    await page.locator(".commit-row .ref-pill", { hasText: "feature/themes" }).first().click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Set up a custom command…" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("runs it from a commit's Custom commands submenu, asking first, with what it printed in the Activity panel", async () => {
    await row("Fix the note counter in the sidebar").click({ button: "right" });
    const group = menu.getByRole("menuitem", { name: "Custom commands" });
    await group.hover();
    await submenu.waitFor({ timeout: 5000 });
    const item = submenu.getByRole("menuitem", { name: /^Show the commit/ });
    // Each one shows what it would run on this commit, its SHA short, and all of it on hover.
    expect(((await item.textContent()) ?? "").includes(`git show --no-patch "--format=%H %s" ${fixed.slice(0, 7)}`), `the item says ${await item.textContent()}`);
    expect((await item.getAttribute("title")) === `git show --no-patch "--format=%H %s" ${fixed}`, `on hover it says ${await item.getAttribute("title")}`);
    await submenu.getByRole("menuitem", { name: "Edit custom commands…" }).waitFor({ timeout: 5000 });
    await accessible("a commit's Custom commands submenu", page, { within: ".context-menu" });
    await item.click();
    const ask = page.getByRole("alertdialog", { name: "Show the commit?" });
    await ask.getByText("Tributary will run this in notebook:").waitFor({ timeout: 5000 });
    await ask.locator(".custom-line", { hasText: `git show --no-patch "--format=%H %s" ${fixed}` }).waitFor({ timeout: 5000 });
    await accessible("asking before a custom command runs");
    await ask.getByRole("button", { name: "Run" }).click();
    await ask.waitFor({ state: "detached", timeout: 5000 });
    // The Activity panel opens at Custom commands, with the run open and what it printed.
    await panel.waitFor({ timeout: 5000 });
    expect((await panel.getByRole("tab", { name: "Custom commands" }).getAttribute("aria-selected")) === "true", "the Custom commands tab isn't the one shown");
    const first = run("Show the commit").first();
    await first.locator(".activity-status.ok").waitFor({ timeout: 15_000 });
    await first.locator(".activity-output pre", { hasText: `${fixed} Fix the note counter in the sidebar` }).waitFor({ timeout: 5000 });
    await accessible("a custom command's run in the Activity panel");

    // Not asking again, from now on.
    await row("Fix the note counter in the sidebar").click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Custom commands" }).hover();
    await submenu.getByRole("menuitem", { name: /^Show the commit/ }).click();
    await ask.getByRole("checkbox", { name: "Don't ask again for this command" }).check();
    await ask.getByRole("button", { name: "Run" }).click();
    await run("Show the commit").nth(1).locator(".activity-status.ok").waitFor({ timeout: 15_000 });
    await row("Fix the note counter in the sidebar").click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Custom commands" }).hover();
    await submenu.getByRole("menuitem", { name: /^Show the commit/ }).click();
    await run("Show the commit").nth(2).locator(".activity-status.ok").waitFor({ timeout: 15_000 });
    expect((await page.getByRole("alertdialog").count()) === 0, "it asked again");
  });

  await step("keeps the Activity panel's title, what its tab shows and its checkbox on the line of its tabs' words", async () => {
    // "Activity" and what the tab shows were centred by their whole line, a pixel above the
    // words on the tabs and on Clear (two screen pixels at 150% and 200%), and so was the Git
    // commands tab's checkbox.
    const header = panel.locator(".activity-header");
    const selectors = [".activity-title", ".activity-about", ".activity-only-here", "[role=tab] .button-label", "button:not([role=tab]) .button-label"];
    for (const tab of ["Custom commands", "Git commands"]) {
      await panel.getByRole("tab", { name: tab }).click();
      // What the tab shows fades in, and the tabs' words brighten.
      await still(panel);
      const rows = await wordRows(page, header, selectors);
      const missing = selectors.filter((selector) => (tab === "Git commands" || selector !== ".activity-only-here") && !rows.some(([found]) => found === selector));
      expect(missing.length === 0, `on the ${tab} tab, no words in ${missing.join(", ")}`);
      // On the same baseline, and with their capitals' tops within a row of each other: with
      // the font hinted, as on the CI's Linux, bold and regular capitals can start a row apart.
      const [, first, last] = rows.find(([selector]) => selector === "[role=tab] .button-label");
      const off = rows.filter(([, top, bottom]) => Math.abs(top - first) > 1 || bottom !== last).map(([selector, top, bottom]) => `${selector} on rows ${top}-${bottom}`);
      expect(off.length === 0, `on the ${tab} tab, the tabs' words are on rows ${first}-${last}: ${off.join(", ")}`);
    }
    await panel.getByRole("tab", { name: "Custom commands" }).click();
  });

  await step("slides the Activity panel's highlight to the tab picked as its list fades across, and switches at once with reduced motion", async () => {
    /**
     * Clicks the tabs named, one straight after another (each as soon as the app has taken the
     * last), and says what moved just after: how many slides the highlight had and fades the
     * list had, where the highlight started and was going, and where it was half way.
     */
    const pick = (...names) =>
      panel.evaluate(async (element, names) => {
        const highlight = element.querySelector(".switch-highlight");
        const list = element.querySelector(".activity-list");
        const tab = (name) => [...element.querySelectorAll("[role=tab]")].find((each) => each.textContent.trim() === name);
        const from = highlight.getBoundingClientRect().left;
        const to = tab(names.at(-1)).getBoundingClientRect().left;
        for (const name of names) {
          tab(name).click();
          // React draws what a click changed just after it, and runs its effects then.
          await new Promise((done) => setTimeout(done));
        }
        // Not counting the hundredth of a millisecond every change takes with reduced motion (notices-more.css).
        const moving = (each) => each.getAnimations().filter((animation) => animation.effect.getComputedTiming().duration > 1);
        const slides = moving(highlight);
        const fades = moving(list);
        let middle = null;
        if (slides.length === 1) {
          slides[0].pause();
          slides[0].currentTime = slides[0].effect.getComputedTiming().duration / 2;
          middle = highlight.getBoundingClientRect().left;
          slides[0].play();
        }
        return { from, to, middle, slides: slides.length, fades: fades.length };
      }, names);
    /** The list's opacity and transform once it's still. */
    const settled = async () => {
      await still(panel);
      const { opacity, transform } = await panel.locator(".activity-list").evaluate((list) => ({ opacity: getComputedStyle(list).opacity, transform: getComputedStyle(list).transform }));
      expect(opacity === "1" && transform === "none", `the list was left at opacity ${opacity}, ${transform}`);
      const off = await highlightsOff(page);
      expect(off.length === 0, off.join("; "));
    };
    const commands = panel.locator(".activity-entry:not(.custom-run) .activity-command");
    const runs = panel.locator(".custom-run");

    await panel.getByRole("tab", { name: "Custom commands" }).click();
    await settled();
    const moved = await pick("Git commands");
    expect(moved.slides === 1 && moved.fades === 1, `just after Git commands was picked, the highlight had ${moved.slides} slides and the list ${moved.fades} fades`);
    expect(moved.middle > Math.min(moved.from, moved.to) + 1 && moved.middle < Math.max(moved.from, moved.to) - 1, `half way, the highlight was at ${moved.middle}, not between ${moved.from} and ${moved.to}`);
    // The last tab's list stays until it has faded out.
    expect((await runs.count()) > 0, "the Custom commands list went at once");
    await settled();
    await commands.first().waitFor({ timeout: 5000 });
    expect((await runs.count()) === 0, "the Custom commands list stayed");

    // Two picked one after another: the last one's list comes in.
    await pick("Your actions", "Custom commands");
    await settled();
    await runs.first().waitFor({ timeout: 5000 });
    expect((await commands.count()) === 0, "the Git commands list stayed");
    // The list's own tab picked again while it fades out: it stays, whole.
    await pick("Git commands", "Custom commands");
    await settled();
    expect((await runs.count()) > 0 && (await commands.count()) === 0, "the Custom commands list didn't stay");

    // With reduced motion, at once.
    await page.emulateMedia({ reducedMotion: "reduce" });
    try {
      const quick = await pick("Git commands");
      expect(quick.slides === 0 && quick.fades === 0, `with reduced motion, the highlight had ${quick.slides} slides and the list ${quick.fades} fades`);
      await still(panel);
      const off = await highlightsOff(page);
      expect(off.length === 0, `with reduced motion: ${off.join("; ")}`);
      await commands.first().waitFor({ timeout: 1000 });
    } finally {
      await page.emulateMedia({ reducedMotion: null });
    }

    // The commit's Details and Changes switch slides too, and ends over the button picked.
    await row("Fix the note counter in the sidebar").click();
    const details = page.locator(".details");
    await details.getByRole("button", { name: /^Changes/ }).click();
    await still(details);
    let off = await highlightsOff(page);
    expect(off.length === 0, `with Changes picked: ${off.join("; ")}`);
    await details.getByRole("button", { name: "Details", exact: true }).click();
    await still(details);
    off = await highlightsOff(page);
    expect(off.length === 0, `with Details picked: ${off.join("; ")}`);
    await panel.getByRole("tab", { name: "Custom commands" }).click();
    await settled();
  });

  await step("lists the commands in Settings, and runs a quiet one that asks for a value from the command palette", async () => {
    await openSettings();
    const list = page.locator(".settings");
    await list.locator(".settings-code", { hasText: 'git show --no-patch "--format=%H %s" {sha}' }).waitFor({ timeout: 5000 });
    await list.getByText("In the commit menu. Runs without asking.").waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await heading("What should it do?");
    await next();
    const line = settings.getByRole("combobox", { name: "Command line" });
    await line.fill("git branch --list");
    // "Ask me…" puts in a value to type each time, its label chosen to type over.
    await settings.getByRole("button", { name: "Ask me…" }).click();
    await page.keyboard.type("Pattern");
    expect((await line.inputValue()) === "git branch --list {ask:Pattern}", `the line is ${JSON.stringify(await line.inputValue())}`);
    // Its box marks it as a value; there's nothing to fill it in as until it's asked for.
    const asked = settings.getByRole("list", { name: "Arguments" }).getByRole("listitem").nth(2);
    await asked.locator(".setup-arg-value", { hasText: "{ask:Pattern}" }).waitFor({ timeout: 5000 });
    expect((await asked.locator(".setup-arg-fills").count()) === 0, "it says what a value it asks for fills in as");
    await next();
    // Set up in Settings: in the command palette, unless another is picked.
    expect(await settings.getByRole("checkbox", { name: /^The command palette/ }).isChecked(), "the command palette isn't ticked");
    // Only in a commit's or a branch's menu can it be in the menu itself.
    expect((await settings.getByRole("checkbox", { name: "Put it in the menu itself, not under Custom commands" }).count()) === 0, "it can be in a menu it isn't in");
    await next();
    await settings.getByRole("textbox", { name: "Name" }).fill("Find branches");
    // How it runs: three cards, its output shown unless another is picked (git doesn't open a window).
    const modes = settings.getByRole("radiogroup", { name: "When it runs" });
    expect(await modes.getByRole("radio", { name: /^Show its output/ }).isChecked(), "showing its output isn't picked");
    expect((await modes.getByText("Picked for you").count()) === 0, "git is picked to be an app");
    await modes.getByRole("radio", { name: /^Run in the background/ }).click();
    expect(await modes.getByRole("radio", { name: /^Run in the background/ }).isChecked(), "running in the background isn't picked");
    await settings.getByRole("textbox", { name: "Name" }).press("Enter");
    await page.locator(".toast", { hasText: "Added the custom command Find branches" }).waitFor({ timeout: 5000 });
    await list.getByText("In the command palette. Asks for “Pattern” first. Runs in the background.").waitFor({ timeout: 5000 });
    await accessible("Settings, Custom commands");
    await closeSettings();

    await command("Find branches…");
    const ask = page.getByRole("alertdialog", { name: "Find branches" });
    await ask.getByRole("textbox", { name: "Pattern" }).fill("feature/*");
    await ask.locator(".custom-line", { hasText: "git branch --list feature/*" }).waitFor({ timeout: 5000 });
    await accessible("asking for a custom command's value");
    await ask.getByRole("button", { name: "Run" }).click();
    // Quiet: a message when it's done, with a way to what it printed.
    const done = page.locator(".toast", { hasText: "Find branches is done" });
    await done.waitFor({ timeout: 15_000 });
    await done.getByRole("button", { name: "Show what it printed" }).click();
    await run("Find branches").locator(".activity-output pre", { hasText: "feature/themes" }).waitFor({ timeout: 5000 });
  });

  await step("shows a saved command's parts, each with Change, and puts it in the toolbar's Open menu", async () => {
    await openSettings();
    const list = page.locator(".settings");
    await settings.getByRole("button", { name: "Edit the custom command Show the commit" }).click();
    await heading("Show the commit");
    await settings.getByText("In the commit menu. Runs without asking.").waitFor({ timeout: 5000 });
    for (const part of ["What it does", "What it runs", "Where you start it", "Name and options"]) await settings.getByRole("button", { name: `Change ${part}` }).waitFor({ timeout: 5000 });
    // The same cards as when it was set up.
    await settings.getByText("With these 4 arguments").waitFor({ timeout: 5000 });
    expect((await settings.locator(".place-picture").count()) === 1, "it shows a place it isn't in");
    await accessible("a custom command's summary");
    // Changing a part opens its own screen; Cancel leaves it as it was.
    await settings.getByRole("button", { name: "Change What it runs" }).click();
    const line = settings.getByRole("combobox", { name: "Command line" });
    expect((await line.inputValue()) === 'git show --no-patch "--format=%H %s" {sha}', `the line is ${await line.inputValue()}`);
    await line.fill("git show");
    await settings.getByRole("button", { name: "Cancel" }).click();
    await heading("Show the commit");
    await settings.getByText("With these 4 arguments").waitFor({ timeout: 5000 });
    // Where it's started: the toolbar's Open menu too.
    await settings.getByRole("button", { name: "Change Where you start it" }).click();
    await heading("Where do you want to start it?");
    await settings.getByRole("checkbox", { name: /^The toolbar's Open menu/ }).check();
    await accessible("changing where a custom command is started");
    await settings.getByRole("button", { name: "Save" }).click();
    await heading("Show the commit");
    await settings.getByText("In the Open menu and the commit menu. Runs without asking.").waitFor({ timeout: 5000 });
    expect((await settings.locator(".place-picture").count()) === 2, "the summary's pictures didn't follow");
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tributary.customCommands")));
    const saved = stored.find((one) => one.name === "Show the commit");
    expect(JSON.stringify(saved.places) === JSON.stringify(["open", "commit"]) && saved.args.length === 4, `saved ${JSON.stringify(saved)}`);
    await settings.locator(".setup-back").click();
    await list.getByText("In the Open menu and the commit menu. Runs without asking.").waitFor({ timeout: 5000 });
    await closeSettings();

    // In the toolbar's Open menu, after the apps: it runs on the commit checked out.
    const head = git("rev-parse", "HEAD");
    await page.getByRole("button", { name: "Open the repository elsewhere" }).click();
    const item = menu.getByRole("menuitem", { name: "Show the commit" });
    await item.waitFor({ timeout: 5000 });
    expect((await item.getAttribute("title")) === `git show --no-patch "--format=%H %s" ${head}`, `on hover it says ${await item.getAttribute("title")}`);
    await accessible("the toolbar's Open menu with a custom command in it", page, { within: ".context-menu" });
    await item.click();
    await run("Show the commit").nth(3).locator(".activity-output pre", { hasText: head }).waitFor({ timeout: 15_000 });
  });

  await step("keeps a saved command's caption clear of Try it, and the page's own room under its last part when it scrolls", async () => {
    /**
     * A command's page in Settings scrolled all the way down: whether it scrolls, how far
     * its last part ends above the page's bottom edge, and the page's own padding there.
     */
    const roomUnder = () =>
      settings.locator(".settings-page").evaluate((panel) => {
        panel.scrollTop = panel.scrollHeight;
        const parts = [...panel.querySelectorAll(".setup > *")].filter((part) => part.getBoundingClientRect().height > 0);
        const style = getComputedStyle(panel);
        const bottom = panel.getBoundingClientRect().bottom - parseFloat(style.borderBottomWidth);
        return { scrolls: panel.scrollHeight > panel.clientHeight, room: bottom - parts.at(-1).getBoundingClientRect().bottom, padding: parseFloat(style.paddingBottom) };
      });
    await openSettings();
    await settings.getByRole("button", { name: "Edit the custom command Show the commit" }).click();
    await heading("Show the commit");
    // The caption under the name is well clear of Try it beside the name.
    const tryIt = await settings.getByRole("button", { name: "Try it" }).boundingBox();
    const caption = await settings.locator(".setup-title + .setup-about").boundingBox();
    expect(caption.y - (tryIt.y + tryIt.height) >= 10, `the caption is ${(caption.y - (tryIt.y + tryIt.height)).toFixed(1)}px under Try it`);
    // Remove this command, at the bottom, has the page's padding under it.
    const summary = await roomUnder();
    expect(summary.scrolls, "the summary doesn't scroll, so this doesn't check the room under it");
    expect(summary.room >= summary.padding - 0.5, `Remove this command is ${summary.room.toFixed(1)}px above the bottom, not the page's ${summary.padding}px`);
    expect(await settings.getByRole("button", { name: "Remove this command" }).isVisible(), "Remove this command isn't shown");
    // The same on a part's own screen, when it scrolls.
    await settings.getByRole("button", { name: "Change Where you start it" }).click();
    await heading("Where do you want to start it?");
    const places = await roomUnder();
    expect(!places.scrolls || places.room >= places.padding - 0.5, `the last place is ${places.room.toFixed(1)}px above the bottom, not the page's ${places.padding}px`);
    await settings.getByRole("button", { name: "Cancel" }).click();
    await heading("Show the commit");
    await settings.locator(".setup-back").click();
    await closeSettings();
  });

  await step("warns before the first run of an imported command, and stops one that's running", async () => {
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tributary.customCommands")));
    // As the version before this saved them: without what they do, so they run a program.
    const imported = (id, name, program, args, more = {}) => ({ id, name, program, args, places: ["palette"], repository: null, quiet: false, confirm: false, ...more });
    await setting(page, "customCommands", [
      ...stored,
      imported("wait", "Wait a while", "sleep", ["30"]),
      imported("missing", "Show a missing commit", "git", ["show", "no-such-commit"], { quiet: true }),
      imported("nowhere", "Run a missing program", "no-such-program-here", []),
    ]);
    await command("Wait a while");
    const ask = page.getByRole("alertdialog", { name: "Run a command you imported?" });
    await ask.getByText("“Wait a while” came with settings you imported, and it hasn't run on this computer yet.", { exact: false }).waitFor({ timeout: 5000 });
    await ask.locator(".custom-line", { hasText: "sleep 30" }).waitFor({ timeout: 5000 });
    await ask.getByText("It runs in notebook.").waitFor({ timeout: 5000 });
    await accessible("asking before an imported custom command runs");
    await ask.getByRole("button", { name: "Run" }).click();
    const waiting = run("Wait a while");
    await waiting.locator(".activity-badge", { hasText: "running" }).waitFor({ timeout: 5000 });
    const started = Date.now();
    await waiting.getByRole("button", { name: "Stop Wait a while" }).click();
    await waiting.locator(".activity-badge", { hasText: "stopped" }).waitFor({ timeout: 10_000 });
    expect(Date.now() - started < 10_000, "stopping it took as long as the command");
    await page.locator(".toast", { hasText: "Stopped Wait a while" }).waitFor({ timeout: 5000 });
    // It has run here now: no warning, and set not to ask, it runs straight away.
    await command("Wait a while");
    await waiting.nth(1).locator(".activity-badge", { hasText: "running" }).waitFor({ timeout: 5000 });
    expect((await page.getByRole("alertdialog").count()) === 0, "it warned again");
    await waiting.nth(1).getByRole("button", { name: "Stop Wait a while" }).click();
    await waiting.nth(1).locator(".activity-badge", { hasText: "stopped" }).waitFor({ timeout: 10_000 });
  });

  await step("opens a running command's box once it prints, and copies the command from its row and what it printed from its box", async () => {
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tributary.customCommands")));
    await setting(page, "customCommands", [
      ...stored,
      { id: "later", name: "Print in a moment", kind: "run", program: "sh", args: ["-c", "sleep 3; echo ready; sleep 30"], places: ["palette"], repositories: [], quiet: false, confirm: false, direct: false },
    ]);
    // What's copied, where the step can read it.
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => void (window.__written = text) } }));
    const written = () => page.evaluate(() => window.__written);
    await command("Print in a moment");
    await page.getByRole("alertdialog", { name: "Run a command you imported?" }).getByRole("button", { name: "Run" }).click();
    const later = run("Print in a moment");
    await later.locator(".activity-badge", { hasText: "running" }).waitFor({ timeout: 5000 });
    const toggle = later.locator(".activity-toggle");
    // Nothing printed yet: no empty box under it, though it opened by itself.
    expect((await later.locator(".activity-output").count()) === 0, "an empty box shows under a command that hasn't printed anything");
    expect((await toggle.getAttribute("aria-expanded")) === "false", "its row says its output is shown");
    // Its row's copy button: beside the command line, shown when you point at the row or reach it with the keyboard.
    const copy = later.getByRole("button", { name: "Copy the command" });
    // Its opacity once it's `want`, or after a second: WebKit takes a moment to see where the pointer is.
    const opacity = async (want) => {
      let value = "";
      for (let tries = 0; tries < 20 && (value = await copy.evaluate((button) => getComputedStyle(button).opacity)) !== want; tries++) await page.waitForTimeout(50);
      return value;
    };
    await panel.locator(".activity-header").hover({ position: { x: 4, y: 4 } });
    let seen = await opacity("0");
    expect(seen === "0", `the row's copy button shows (opacity ${seen}) with the pointer elsewhere`);
    await toggle.hover({ position: { x: 20, y: 12 } });
    seen = await opacity("1");
    expect(seen === "1", `the row's copy button doesn't show (opacity ${seen}) with the pointer on the row`);
    const line = await later.locator(".activity-command").boundingBox();
    const button = await copy.boundingBox();
    const after = button.x - (line.x + line.width);
    expect(after >= 0 && after <= 12, `the copy button is ${after.toFixed(1)}px after the command line`);
    expect(Math.abs(button.y + button.height / 2 - (line.y + line.height / 2)) <= 1, "the copy button isn't on the command line's line");
    await copy.click();
    const shownLine = await later.locator(".activity-command").innerText();
    expect((await written()) === shownLine, `copied "${await written()}", not the command "${shownLine}"`);
    expect((await toggle.getAttribute("aria-expanded")) === "false", "copying the command opened its output");
    await accessible("a running custom command's row with its copy button");
    // The keyboard: from the row to its copy button, which shows. (On a Mac, Tab reaches a
    // button only with the Mac's keyboard navigation on; Option-Tab always does.)
    await page.mouse.move(4, 4);
    seen = await opacity("0");
    expect(seen === "0", `the row's copy button stayed (opacity ${seen}) when the pointer left`);
    await toggle.focus();
    const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
    await page.keyboard.press(tab);
    expect(await copy.evaluate((button) => document.activeElement === button), `${tab} from the row didn't reach its copy button`);
    seen = await opacity("1");
    expect(seen === "1", `the row's copy button doesn't show (opacity ${seen}) when the keyboard reaches it`);
    // Once it prints, its box opens, with what it printed and a button that copies that.
    const box = later.locator(".activity-output");
    await box.locator("pre", { hasText: "ready" }).waitFor({ timeout: 15_000 });
    expect((await toggle.getAttribute("aria-expanded")) === "true", "its row doesn't say its output is shown");
    await box.getByRole("button", { name: "Copy the output" }).click();
    expect((await written()) === "ready\n", `the box's button copied "${await written()}"`);
    await later.getByRole("button", { name: "Stop Print in a moment" }).click();
    await later.locator(".activity-badge", { hasText: "stopped" }).waitFor({ timeout: 10_000 });
    expect((await box.count()) === 1, "its box closed when it was stopped");

    // The Git commands tab the same: the command from its row, and what git printed from its box (nothing to copy when git printed nothing).
    await panel.getByRole("tab", { name: "Git commands" }).click();
    const gitCommands = panel.locator(".activity-entry:not(.custom-run)");
    await gitCommands.last().locator(".activity-toggle").click({ position: { x: 20, y: 12 } });
    // The one opened, found by its box: git commands Tributary runs in the background (like
    // those Settings started) can still come in below it, and the last one is then another.
    const entry = gitCommands.filter({ has: page.locator(".activity-output") });
    const printed = entry.locator(".activity-output");
    await printed.waitFor({ timeout: 5000 });
    const text = await printed.locator("pre").innerText();
    const copyOutput = printed.getByRole("button", { name: "Copy the output" });
    if (text === "(no output)") expect((await copyOutput.count()) === 0, "there's a button that copies nothing");
    else {
      await copyOutput.click();
      expect((await written()) === (await printed.locator("pre").textContent()), "the box's button copied something else than what git printed");
    }
    await entry.locator(".activity-toggle").hover({ position: { x: 20, y: 12 } });
    await entry.getByRole("button", { name: "Copy the command" }).click();
    const gitLine = await entry.locator(".activity-command").innerText();
    expect(gitLine.startsWith("git ") && (await written()) === gitLine, `copied "${await written()}", not the command "${gitLine}"`);
    await accessible("a git command's row and box with their copy buttons");
    await panel.getByRole("tab", { name: "Custom commands" }).click();
    await later.waitFor({ timeout: 5000 });
  });

  await step("says why a command failed, or couldn't start", async () => {
    await command("Show a missing commit");
    await page.getByRole("alertdialog", { name: "Run a command you imported?" }).getByRole("button", { name: "Run" }).click();
    // Quiet, so a message with the last line it printed.
    const failed = page.locator(".toast", { hasText: "Show a missing commit failed: " });
    await failed.waitFor({ timeout: 15_000 });
    expect(/fatal: ambiguous argument 'no-such-commit'/.test((await failed.textContent()) ?? ""), `the message says ${await failed.textContent()}`);
    await failed.getByRole("button", { name: "Show what it printed" }).click();
    const missing = run("Show a missing commit");
    await missing.locator(".custom-run-code", { hasText: "Exit code 128" }).waitFor({ timeout: 5000 });
    expect((await missing.getAttribute("class"))?.includes("failed"), "the run isn't shown as failed");

    await command("Run a missing program");
    await page.getByRole("alertdialog", { name: "Run a command you imported?" }).getByRole("button", { name: "Run" }).click();
    await page.locator(".toast", { hasText: "Run a missing program couldn't start: Couldn't find no-such-program-here on this computer." }).waitFor({ timeout: 15_000 });
    // Clear leaves none that finished.
    await panel.getByRole("button", { name: "Clear" }).click();
    await panel.getByText("No custom commands have run yet.").waitFor({ timeout: 5000 });
  });

  await step("opens a file with its own app, and a web page in the browser, from the toolbar's Open menu", async () => {
    await page.context().route("https://example.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Example</title>" }));
    await openSettings();
    const list = page.locator(".settings");
    // A file.
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await settings.getByRole("radio", { name: /^Open a file/ }).click();
    await settings.getByRole("list", { name: "Steps" }).getByText("What it opens").waitFor({ timeout: 5000 });
    await next();
    await heading("Which file should it open?");
    await next();
    await settings.getByRole("alert").filter({ hasText: "Choose the file it opens." }).waitFor({ timeout: 5000 });
    const file = settings.getByRole("combobox", { name: "File" });
    await file.fill("no-such-file.md");
    await settings.getByRole("button", { name: "Try it" }).click();
    await settings.getByRole("alert").filter({ hasText: "no-such-file.md isn't there." }).waitFor({ timeout: 5000 });
    await file.fill("README.md");
    await settings.locator(".setup-preview", { hasText: "README.md" }).getByText("in the repository's folder").waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Try it" }).click();
    await settings.getByRole("status").filter({ hasText: "Opened README.md" }).waitFor({ timeout: 5000 });
    await accessible("a custom command that opens a file");
    await next();
    await settings.getByRole("checkbox", { name: /^The command palette/ }).uncheck();
    await settings.getByRole("checkbox", { name: /^The toolbar's Open menu/ }).check();
    await next();
    // Named after what it opens, ready to keep or change; nothing to say about how it runs.
    expect((await settings.getByRole("textbox", { name: "Name" }).inputValue()) === "Open README.md", "it isn't named after the file");
    expect((await settings.getByRole("combobox", { name: "When it runs" }).count()) === 0, "it asks how a file runs");
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Added the custom command Open README.md" }).waitFor({ timeout: 5000 });
    await list.getByText("In the Open menu.", { exact: true }).waitFor({ timeout: 5000 });

    // A web page, with the branch in its address.
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await settings.getByRole("radio", { name: /^Open a web page/ }).click();
    await next();
    await heading("Which web page should it open?");
    const address = settings.getByRole("combobox", { name: "Address" });
    await address.fill("example.com/tree/");
    await next();
    await settings.getByRole("alert").filter({ hasText: "A web page's address starts with https:// or http://." }).waitFor({ timeout: 5000 });
    await address.fill("https://example.com/tree/");
    await settings.getByRole("button", { name: "Branch {branch}" }).click();
    expect((await address.inputValue()) === "https://example.com/tree/{branch}", `the address is ${await address.inputValue()}`);
    await settings.locator(".setup-preview", { hasText: "example.com" }).locator(".setup-filled", { hasText: "{branch}" }).waitFor({ timeout: 5000 });
    await accessible("a custom command that opens a web page");
    await next();
    await settings.getByRole("checkbox", { name: /^The command palette/ }).uncheck();
    await settings.getByRole("checkbox", { name: /^The toolbar's Open menu/ }).check();
    await next();
    expect((await settings.getByRole("textbox", { name: "Name" }).inputValue()) === "Open example.com", "it isn't named after the site");
    await settings.getByRole("checkbox", { name: /^Ask before it opens/ }).uncheck();
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Added the custom command Open example.com" }).waitFor({ timeout: 5000 });
    await list.getByText("In the Open menu. Opens without asking.").waitFor({ timeout: 5000 });
    await closeSettings();

    // From the Open menu: the file asks first, then opens with its app.
    await page.getByRole("button", { name: "Open the repository elsewhere" }).click();
    await menu.getByRole("menuitem", { name: "Open README.md" }).click();
    const ask = page.getByRole("alertdialog", { name: "Open README.md?" });
    await ask.getByText("Tributary will open this file with its app:").waitFor({ timeout: 5000 });
    await ask.locator(".custom-line", { hasText: "README.md" }).waitFor({ timeout: 5000 });
    await accessible("asking before a custom command opens a file");
    await ask.getByRole("button", { name: "Open" }).click();
    await page.locator(".toast", { hasText: "Opened README.md" }).waitFor({ timeout: 5000 });
    await dismissToast();
    // The page opens straight away, filled in.
    await page.getByRole("button", { name: "Open the repository elsewhere" }).click();
    const popup = page.waitForEvent("popup", { timeout: 5000 });
    await menu.getByRole("menuitem", { name: "Open example.com" }).click();
    const opened = await popup;
    await opened.waitForURL("https://example.com/tree/main", { timeout: 5000 });
    await opened.close();
  });

  await step("puts a command in a branch's menu itself, keeps Custom commands last, and cuts a long one short with all of it on hover", async () => {
    const themes = git("rev-parse", "feature/themes");
    await page.keyboard.press("Control+,");
    await page.getByRole("alertdialog", { name: "Settings" }).getByRole("tab", { name: "Custom commands", exact: true }).click();
    const list = page.locator(".settings");
    const direct = async () => {
      const inMenu = settings.getByRole("checkbox", { name: "Put it in the menu itself, not under Custom commands" });
      await inMenu.check();
      await accessible("where a custom command is started, in the menu itself");
    };
    await make("Show the branch", 'git log -1 "--format=%H %s" {branch}', { "The command palette": false, "A branch's menu": true }, direct);
    await list.getByText("In the branch menu. In the menu itself, not under Custom commands.").waitFor({ timeout: 5000 });
    await make("List the tags on it", 'git for-each-ref --sort=-creatordate "--format=%(refname:short) %(objectname:short) %(subject)" --contains={sha} refs/tags/', {
      "The command palette": false,
      "A branch's menu": true,
    });
    await closeSettings();

    // Right-clicking a label selects its row and a resting pointer opens its card: from the top left.
    await page.mouse.move(5, 5);
    await page.locator(".commit-row .ref-pill", { hasText: /themes$/ }).first().click({ button: "right" });
    await menu.waitFor({ timeout: 5000 });
    const top = await menu.evaluate((root) =>
      [...root.querySelectorAll(".menu-item")].filter((item) => item.closest(".context-menu") === root).map((item) => ({ text: item.querySelector(".menu-label")?.textContent, title: item.getAttribute("title") })),
    );
    expect(top.at(-1).text === "Custom commands", `the menu ends with ${top.at(-1).text}`);
    const own = top.at(-2);
    expect(own.text === "Show the branch", `before Custom commands is ${own.text}`);
    expect(own.title === 'git log -1 "--format=%H %s" feature/themes', `its title is ${own.title}`);
    await accessible("a branch's menu with a custom command in it");
    await menu.getByRole("menuitem", { name: "Custom commands" }).hover();
    const long = submenu.getByRole("menuitem", { name: /^List the tags on it/ });
    await long.waitFor({ timeout: 5000 });
    expect(!(await submenu.getByRole("menuitem", { name: /^Show the branch/ }).count()), "the one in the menu itself is under Custom commands too");
    const shown = (await long.locator(".menu-detail").textContent()) ?? "";
    expect(shown.includes(" … ") && shown.length <= 64, `under its name: ${shown}`);
    expect(shown.startsWith("git for-each-ref") && shown.endsWith("refs/tags/"), `under its name: ${shown}`);
    const whole = (await long.getAttribute("title")) ?? "";
    expect(whole.includes(`--contains=${themes}`), `on hover: ${whole}`);
    // The menu stays narrow.
    const width = await submenu.evaluate((element) => element.getBoundingClientRect().width);
    expect(width < 520, `Custom commands is ${width}px wide`);
    await accessible("a long custom command cut short");

    // It runs from the menu itself.
    await menu.getByRole("menuitem", { name: "Show the branch", exact: true }).click();
    const ask = page.getByRole("alertdialog", { name: "Show the branch?" });
    await ask.locator(".custom-line", { hasText: 'git log -1 "--format=%H %s" feature/themes' }).waitFor({ timeout: 5000 });
    await ask.getByRole("button", { name: "Run" }).click();
    await run("Show the branch").locator(".activity-output pre", { hasText: themes }).waitFor({ timeout: 15_000 });
  });

  await step("puts a program's arguments in boxes to change, move, fill in and take out, and the line follows", async () => {
    await openSettings();
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await heading("What should it do?");
    await next();
    // The remotes' addresses (for {remote}) are read once for the page, not again each time
    // the window is drawn: reading them runs git, which the Activity panel lists, which draws it.
    const reads = counting("remotes");
    await page.waitForTimeout(1500);
    const read = reads();
    expect(read <= 1, `it read the remotes ${read} times in 1.5 seconds`);
    const line = settings.getByRole("combobox", { name: "Command line" });
    await line.fill("git log -1 --format=%s");
    const boxes = settings.getByRole("list", { name: "Arguments" });
    const box = (number) => boxes.getByRole("textbox", { name: `Argument ${number}`, exact: true });
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    const is = async (want) => {
      await settled(line, want);
      const now = await line.inputValue();
      expect(now === want, `the line is ${now}, not ${want}`);
    };
    await box(3).waitFor({ timeout: 5000 });
    expect((await box(1).inputValue()) === "log", `the first box is ${await box(1).inputValue()}`);
    // Changed in its box.
    await box(2).fill("-2");
    await is("git log -2 --format=%s");
    // One more at the end, and Enter makes another after it.
    await settings.getByRole("button", { name: "Add an argument" }).click();
    await page.keyboard.type("--no-merges");
    await is("git log -2 --format=%s --no-merges");
    await page.keyboard.press("Enter");
    expect((await focused()) === "Argument 5", `Enter put the focus on ${await focused()}`);
    // A value from its { } menu, with what it fills in as here. Pressing { } leaves the focus in
    // the new box, which goes once the focus leaves its row: on a Mac, a click doesn't focus a
    // button (mac-focus.mjs does the same on other systems).
    const put = await settings.getByRole("button", { name: "Put a value in argument 5" }).boundingBox();
    await page.mouse.move(put.x + put.width / 2, put.y + put.height / 2);
    await page.mouse.down();
    expect((await focused()) === "Argument 5", `pressing { } put the focus on ${await focused()}`);
    await page.mouse.up();
    const values = settings.getByRole("menu", { name: "Put a value in argument 5" });
    await values.waitFor({ timeout: 5000 });
    expect((await values.getByRole("menuitem").count()) === 6, `${await values.getByRole("menuitem").count()} values offered`);
    await accessible("the values an argument's { } menu puts in");
    await values.getByRole("menuitem", { name: "Branch {branch}" }).click();
    await values.waitFor({ state: "detached", timeout: 5000 });
    await is("git log -2 --format=%s --no-merges {branch}");
    // Not filled in: it's for every repository so far.
    expect((await boxes.locator(".setup-arg-fills").count()) === 0, "it fills in the open repository's values");
    // Escape closes the menu, not Settings.
    await settings.getByRole("button", { name: "Put a value in argument 1" }).click();
    await settings.getByRole("menu", { name: "Put a value in argument 1" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await settings.getByRole("menu").waitFor({ state: "detached", timeout: 5000 });
    expect(await settings.isVisible(), "Escape closed Settings");
    // Its { } closes it again, with the focus on { }.
    await settings.getByRole("button", { name: "Put a value in argument 1" }).click();
    await settings.getByRole("menu", { name: "Put a value in argument 1" }).waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Put a value in argument 1" }).click();
    await settings.getByRole("menu").waitFor({ state: "detached", timeout: 5000 });
    expect((await focused()) === "Put a value in argument 1", `closing the menu put the focus on ${await focused()}`);
    // Moved with the arrow keys on its handle, which keeps the focus.
    await settings.getByRole("button", { name: "Move argument 5" }).focus();
    await page.keyboard.press("ArrowUp");
    await is("git log -2 --format=%s {branch} --no-merges");
    expect((await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "Move argument 4", "the handle lost the focus");
    // Dragged by its handle, to the top.
    const grip = await settings.getByRole("button", { name: "Move argument 5" }).boundingBox();
    const top = await boxes.getByRole("listitem").first().boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    for (let at = 1; at <= 8; at++) await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - ((grip.y - top.y + 4) * at) / 8);
    await page.mouse.up();
    await is("git --no-merges log -2 --format=%s {branch}");
    // Taken out.
    await settings.getByRole("button", { name: "Take out argument 1" }).click();
    await is("git log -2 --format=%s {branch}");
    expect((await boxes.getByRole("listitem").count()) === 4, `${await boxes.getByRole("listitem").count()} boxes`);
    await accessible("a program's arguments, each in a box");
    // One emptied and taken out goes alone, not with the one after it.
    await box(2).fill("");
    await is('git log "" --format=%s {branch}');
    await settings.getByRole("button", { name: "Take out argument 2" }).click();
    await is("git log --format=%s {branch}");
    expect((await focused()) === "Argument 2", `taking one out put the focus on ${await focused()}`);
    // A new one taken out before anything's typed in it: the focus goes to the one before.
    await settings.getByRole("button", { name: "Add an argument" }).click();
    await box(4).waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Take out argument 4" }).click();
    await box(4).waitFor({ state: "detached", timeout: 5000 });
    expect((await focused()) === "Argument 3", `taking out the new one put the focus on ${await focused()}`);
    await is("git log --format=%s {branch}");
    // Typed in the line, the boxes follow.
    await line.fill('git log "--format=%h %s"');
    expect((await box(2).inputValue()) === "--format=%h %s", `the second box is ${await box(2).inputValue()}`);
    expect((await boxes.getByRole("listitem").count()) === 2, "the boxes didn't follow the line");
    // A saved one's summary only shows them.
    await next();
    await next();
    await settings.getByRole("textbox", { name: "Name" }).fill("Last commits");
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Added the custom command Last commits" }).waitFor({ timeout: 5000 });
    await dismissToast();
    await settings.getByRole("button", { name: "Edit the custom command Last commits" }).click();
    await heading("Last commits");
    await settings.getByText("With these 2 arguments").waitFor({ timeout: 5000 });
    expect((await settings.getByRole("list", { name: "Arguments" }).count()) === 0, "the summary has boxes to change");
    await settings.locator(".setup-back").click();
    await closeSettings();
  });

  await step("says a file typed as the program can't run, and runs it with the program that opens it or opens it as a file", async () => {
    const uproject = join(dirname(demos.notebook), "Feast.uproject");
    writeFileSync(uproject, "{}\n");
    const quoted = (text) => (/\s/.test(text) ? `"${text}"` : text);
    // For the next step, which goes on from this one's command: Settings reads the
    // repositories Tributary knows when it's drawn.
    await studioOpenedBefore();
    await openSettings();
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await heading("What should it do?");
    await next();
    const line = settings.getByRole("combobox", { name: "Command line" });
    // A program is fine.
    await line.fill("git status");
    await settings.getByText("With this argument", { exact: true }).waitFor({ timeout: 5000 });
    await page.waitForTimeout(600);
    expect((await settings.locator(".setup-not-program").count()) === 0, "it says git isn't a program");
    // A file isn't, found with {folder} too, though the line's values aren't filled in yet.
    const warning = settings.getByRole("alert").filter({ hasText: "Feast.uproject isn't a program, so it can't be run." });
    await line.fill("{folder}/../Feast.uproject -game");
    await warning.waitFor({ timeout: 5000 });
    // Two ways to start it.
    await line.fill(`${quoted(uproject)} -game`);
    await warning.waitFor({ timeout: 5000 });
    await warning.getByText("which leaves out -game").waitFor({ timeout: 5000 });
    await accessible("a file typed as the program");
    // The program that opens it, with the file first: the warning goes, with a check on the line.
    await page.evaluate((program) => {
      window.__PREVIEW__.pick = program;
    }, process.execPath);
    await warning.getByRole("button", { name: "Choose the program that opens it…" }).click();
    const fixed = `${quoted(process.execPath)} ${quoted(uproject)} -game`;
    await settled(line, fixed);
    expect((await line.inputValue()) === fixed, `the line is ${await line.inputValue()}`);
    await settings.locator(".setup-not-program").waitFor({ state: "detached", timeout: 5000 });
    await settings.locator(".setup-fixed").waitFor({ state: "attached", timeout: 5000 });
    expect((await settings.getByRole("status").filter({ hasText: "It can run now." }).count()) === 1, "it doesn't say it can run now");
    // As a file instead: what it does changes, and the arguments go.
    await line.fill(quoted(uproject));
    await warning.waitFor({ timeout: 5000 });
    expect(!(await warning.textContent()).includes("leaves out"), "it says it leaves out arguments there are none of");
    await warning.getByRole("button", { name: "Open it as a file instead" }).click();
    await heading("Which file should it open?");
    await settings.getByRole("list", { name: "Steps" }).getByText("What it opens").waitFor({ timeout: 5000 });
    const file = settings.getByRole("combobox", { name: "File" });
    expect((await file.inputValue()) === quoted(uproject), `the file is ${await file.inputValue()}`);
    await settings.getByRole("button", { name: "Try it" }).click();
    await settings.getByRole("status").filter({ hasText: "Opened Feast.uproject" }).waitFor({ timeout: 5000 });
    await page.evaluate((folder) => {
      window.__PREVIEW__.pick = folder;
    }, demos.notebook);
    await next();
    await next();
    expect((await settings.getByRole("textbox", { name: "Name" }).inputValue()) === "Open Feast.uproject", "it isn't named after the file");
  });

  await step("keeps a command to the repositories picked from the ones Tributary knows, or another folder", async () => {
    const notebook = basename(demos.notebook);
    const studio = basename(demos.studio);
    // The studio was opened before (it's in Settings from the last step's start).
    await studioOpenedBefore();
    // Going on from the last step's new command, at its name, if it's still there.
    if (!(await settings.getByRole("textbox", { name: "Name" }).count())) {
      await openSettings();
      await settings.getByRole("button", { name: "Add a custom command" }).click();
      await next();
      await settings.getByRole("combobox", { name: "Command line" }).fill("git status");
      await next();
      await next();
    }
    await heading("What should it be called?");
    const repos = settings.locator(".setup-repos");
    const chips = () => repos.locator(".setup-repo-chip .chip-text").allTextContents();
    await repos.getByText("Every repository", { exact: true }).waitFor({ timeout: 5000 });
    const add = settings.getByRole("button", { name: "Add a repository" });
    const picker = settings.getByRole("dialog", { name: "Add a repository" });
    const known = picker.getByRole("listbox", { name: "Repositories Tributary knows" });
    // The open one first, then the others Tributary knows.
    await add.click();
    await known.getByRole("option").first().waitFor({ timeout: 5000 });
    const offered = await known.getByRole("option").evaluateAll((options) => options.map((option) => [option.querySelector(".menu-label").textContent, option.querySelector(".menu-detail").textContent]));
    expect(offered.length === 2 && offered[0][0] === notebook && offered[0][1] === "Open now" && offered[1][0] === studio, `it offers ${JSON.stringify(offered)}`);
    expect((await picker.getByRole("button", { name: "Every repository" }).count()) === 0, "it offers every repository when that's what it is");
    await accessible("the repositories a custom command can be kept to");
    // Found by typing, picked with Enter.
    await picker.getByRole("combobox", { name: "Find a repository" }).fill("stu");
    expect((await known.getByRole("option").count()) === 1, "typing didn't narrow the list");
    await page.keyboard.press("Enter");
    await picker.waitFor({ state: "detached", timeout: 5000 });
    expect(JSON.stringify(await chips()) === JSON.stringify([studio]), `the chips are ${await chips()}`);
    // Another by a click; then one taken out.
    await add.click();
    await known.getByRole("option", { name: new RegExp(`^${notebook}`) }).click();
    expect(JSON.stringify(await chips()) === JSON.stringify([studio, notebook]), `the chips are ${await chips()}`);
    await add.click();
    await picker.getByText("No other repositories").waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "detached", timeout: 5000 });
    expect(await settings.isVisible(), "Escape closed Settings");
    await settings.getByRole("button", { name: `Take out ${notebook}` }).click();
    expect(JSON.stringify(await chips()) === JSON.stringify([studio]), `the chips are ${await chips()}`);
    // A folder Tributary doesn't know yet.
    await add.click();
    await picker.getByRole("button", { name: "Another folder…" }).click();
    await picker.waitFor({ state: "detached", timeout: 5000 });
    expect(JSON.stringify(await chips()) === JSON.stringify([studio, notebook]), `the chips are ${await chips()}`);
    // Every repository takes them out.
    await add.click();
    await picker.getByRole("button", { name: "Every repository" }).click();
    await repos.getByText("Every repository", { exact: true }).waitFor({ timeout: 5000 });
    expect((await chips()).length === 0, `the chips are ${await chips()}`);
    // Only the studio, then.
    await add.click();
    await picker.getByRole("combobox", { name: "Find a repository" }).fill(studio);
    await page.keyboard.press("Enter");
    await accessible("a custom command kept to one repository");
    const name = await settings.getByRole("textbox", { name: "Name" }).inputValue();
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: `Added the custom command ${name}` }).waitFor({ timeout: 5000 });
    await dismissToast();
    await page.locator(".settings").getByText(`Only in ${studio}.`).waitFor({ timeout: 5000 });
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tributary.customCommands")));
    const saved = stored.find((one) => one.name === name);
    expect(JSON.stringify(saved.repositories) === JSON.stringify([demos.studio]) && !("repository" in saved), `saved ${JSON.stringify(saved)}`);
    await closeSettings();
    // Not offered in the notebook.
    await page.keyboard.press("Control+k");
    await palette.locator("input").fill(name);
    await palette.getByText("No matching commands").waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("shows a command kept to another repository with that one's folder and branch, and tries it there", async () => {
    const studio = basename(demos.studio);
    const inStudio = (...args) => execFileSync("git", ["-C", demos.studio, ...args], { encoding: "utf8" }).trim();
    const branch = inStudio("branch", "--show-current");
    const tip = inStudio("rev-parse", branch);
    await studioOpenedBefore();
    await openSettings();
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await heading("What should it do?");
    await next();
    // A name right after {folder}, which has no slash at the end: a warning, with a button that puts one in.
    const line = settings.getByRole("combobox", { name: "Command line" });
    await line.fill("ls {folder}tools");
    const slash = settings.locator(".setup-warning", { hasText: "{folder} doesn't end with a slash, so put one after it." });
    await slash.waitFor({ timeout: 5000 });
    await accessible("the warning that {folder} has no slash at the end");
    await slash.getByRole("button", { name: "Add the slash" }).click();
    await slash.waitFor({ state: "detached", timeout: 5000 });
    expect((await line.inputValue()) === "ls {folder}/tools", `the line is ${await line.inputValue()}`);
    // Pointing at Folder says so too, with a folder like a repository's, as none is filled in yet.
    await settings.getByRole("button", { name: "Folder {folder}" }).hover();
    await settings.locator(".setup-explained", { hasText: "is the repository's folder, with no slash at the end, like " }).waitFor({ timeout: 5000 });
    // Written before it's kept to one: its values stay as they're typed.
    await line.fill("git -C {folder} rev-parse --show-toplevel {branch}");
    await settings.getByText("It runs:", { exact: true }).waitFor({ timeout: 5000 });
    await settings.getByText("With these 5 arguments").waitFor({ timeout: 5000 });
    expect((await settings.locator(".setup-arg-fills").count()) === 0, "it fills in the open repository's values");
    await next();
    await heading("Where do you want to start it?");
    await next();
    await heading("What should it be called?");
    await settings.getByRole("textbox", { name: "Name" }).fill("Where it runs");
    await settings.getByRole("button", { name: "Add a repository" }).click();
    const picker = settings.getByRole("dialog", { name: "Add a repository" });
    await picker.getByRole("combobox", { name: "Find a repository" }).fill(studio);
    await page.keyboard.press("Enter");
    await picker.waitFor({ state: "detached", timeout: 5000 });
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Added the custom command Where it runs" }).waitFor({ timeout: 5000 });
    await dismissToast();

    // Its summary, with the notebook open: the studio's folder and branch, read once.
    const summaries = counting("repo_summary");
    await settings.getByRole("button", { name: "Edit the custom command Where it runs" }).click();
    await heading("Where it runs");
    await settings.locator(".setup-shown-in", { hasText: `In ${studio}, on ${branch}:` }).waitFor({ timeout: 5000 });
    const filled = () => settings.locator(".setup-preview .setup-filled").allTextContents();
    const values = await filled();
    expect(JSON.stringify(values) === JSON.stringify([demos.studio, branch]), `it fills in ${JSON.stringify(values)}`);
    await page.waitForTimeout(1500);
    const read = summaries();
    expect(read >= 1 && read <= 2, `it read the studio ${read} times in 1.5 seconds`);
    await accessible("a custom command kept to a repository that isn't open");
    // Tried in the studio, not the notebook.
    await settings.getByRole("button", { name: "Try it" }).click();
    const printed = settings.getByLabel("What it printed");
    await printed.filter({ hasText: tip }).waitFor({ timeout: 15_000 });
    await settings.getByText("It worked", { exact: true }).waitFor({ timeout: 5000 });
    const output = await printed.textContent();
    expect(output.includes(studio) && !output.includes(basename(demos.notebook)), `it printed ${output}`);

    // Changing what it runs: the studio's values, under each box with one, and which it is.
    await settings.getByRole("button", { name: "Change What it runs" }).click();
    await heading("What should it run?");
    await settings.getByText(`In ${studio}, on ${branch}, it runs:`).waitFor({ timeout: 5000 });
    const fills = await settings.locator(".setup-arg-fills").allTextContents();
    expect(fills.length === 2 && fills[0].includes(demos.studio) && fills[1].includes(branch), `under the boxes: ${JSON.stringify(fills)}`);
    // Kept to the notebook too: no longer one repository's values.
    await settings.getByRole("button", { name: "Cancel" }).click();
    await heading("Where it runs");
    await settings.getByRole("button", { name: "Change Name and options" }).click();
    await settings.getByRole("button", { name: "Add a repository" }).click();
    await picker.getByRole("option", { name: new RegExp(`^${basename(demos.notebook)}`) }).click();
    await settings.getByRole("button", { name: "Save" }).click();
    await heading("Where it runs");
    await settings.locator(".setup-preview .setup-filled", { hasText: "{folder}" }).waitFor({ timeout: 5000 });
    expect((await settings.locator(".setup-shown-in").count()) === 0, "it says which repository's values it shows");
    expect(JSON.stringify(await filled()) === JSON.stringify(["{folder}", "{branch}"]), `it fills in ${JSON.stringify(await filled())}`);
    await settings.locator(".setup-back").click();
    await closeSettings();
  });

  await step("runs a program that opens a window of its own as an app: picked for it, shown as open with its output until it closes", async () => {
    // A program in a macOS app (Editor.app/Contents/MacOS), which Tributary takes for one on any
    // system: it says it's ready, and stays open until it's told to close.
    const app = join(dirname(demos.notebook), "apps", "Editor.app", "Contents", "MacOS");
    const editor = join(app, "editor");
    const quit = join(dirname(app), "quit");
    mkdirSync(app, { recursive: true });
    writeFileSync(editor, `#!/bin/sh\necho "Editor: ready in $1"\nwhile [ ! -f '${quit}' ]; do sleep 0.1; done\necho 'Editor: closing'\n`);
    chmodSync(editor, 0o755);
    await openSettings();
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await heading("What should it do?");
    await next();
    await settings.getByRole("combobox", { name: "Command line" }).fill(`${editor} {folder}`);
    await next();
    await heading("Where do you want to start it?");
    await next();
    await heading("What should it be called?");
    await settings.getByRole("textbox", { name: "Name" }).fill("Open the editor");
    // An app that stays open, picked for it, and it says so.
    const modes = settings.getByRole("radiogroup", { name: "When it runs" });
    const asApp = modes.getByRole("radio", { name: /^An app that stays open/ });
    await modes.getByText("Picked for you").waitFor({ timeout: 5000 });
    expect(await asApp.isChecked(), "it isn't picked to be an app");
    expect((await modes.getByRole("radio", { checked: true }).count()) === 1, "more than one way it runs is picked");
    await accessible("the three ways a command runs, an app picked for it");
    // The arrow keys move between them, as in any group of choices.
    await asApp.focus();
    await page.keyboard.press("ArrowUp");
    expect(await modes.getByRole("radio", { name: /^Run in the background/ }).isChecked(), "the up arrow didn't pick the card above");
    expect((await modes.getByText("Picked for you").count()) === 0, "it says the app was picked for it once another is");
    await page.keyboard.press("ArrowDown");
    expect(await asApp.isChecked(), "the down arrow didn't pick the app again");
    await modes.getByText("Picked for you").waitFor({ timeout: 5000 });
    await settings.getByRole("checkbox", { name: /^Ask before it runs/ }).uncheck();
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Added the custom command Open the editor" }).waitFor({ timeout: 5000 });
    await dismissToast();
    await settings.getByRole("button", { name: "Edit the custom command Open the editor" }).click();
    await heading("Open the editor");
    await settings.getByText("In the command palette. Stays open, like an app. Runs without asking.").waitFor({ timeout: 5000 });
    await settings.locator(".setup-about", { hasText: "In every repository · An app that stays open · Runs without asking" }).waitFor({ timeout: 5000 });
    await settings.locator(".setup-back").click();
    await closeSettings();

    // Run: the Activity panel shows it as open, with what it printed, no spinner and nothing to stop.
    await command("Open the editor");
    const opened = run("Open the editor").last();
    await opened.locator(".activity-badge.custom-open", { hasText: "open" }).waitFor({ timeout: 10_000 });
    await opened.locator("pre", { hasText: `Editor: ready in ${demos.notebook}` }).waitFor({ timeout: 10_000 });
    expect((await opened.locator(".activity-status.open").count()) === 1, "it has no dot for an open app");
    expect((await opened.locator(".spin").count()) === 0, "it spins while it's open");
    expect((await opened.getByRole("button", { name: /^Stop/ }).count()) === 0, "it can be stopped while it's open");
    expect((await opened.getByText("running", { exact: true }).count()) === 0, "it says it's running");
    await accessible("an app a custom command started, open");
    // It closes: done, with how long it was open, and what it printed last.
    writeFileSync(quit, "");
    await opened.locator(".activity-status.ok:not(.open)").waitFor({ timeout: 10_000 });
    await opened.locator("pre", { hasText: "Editor: closing" }).waitFor({ timeout: 10_000 });
    expect((await opened.locator(".activity-badge").count()) === 0, "it still says it's open, or another state, once it's closed");
    expect(((await opened.locator(".activity-duration").textContent()) ?? "").trim() !== "", "it doesn't say how long it was open");

    // Set to show its output instead: no longer an app, and nothing says one was picked.
    await openSettings();
    await settings.getByRole("button", { name: "Edit the custom command Open the editor" }).click();
    await heading("Open the editor");
    await settings.getByRole("button", { name: "Change Name and options" }).click();
    await heading("What should it be called?");
    await modes.getByText("Picked for you").waitFor({ timeout: 5000 });
    await modes.getByRole("radio", { name: /^Show its output/ }).click();
    expect((await modes.getByText("Picked for you").count()) === 0, "it says the app was picked for it once another is");
    await settings.getByRole("button", { name: "Save" }).click();
    await heading("Open the editor");
    await settings.locator(".setup-about", { hasText: "In every repository · Shows its output · Runs without asking" }).waitFor({ timeout: 5000 });
    await settings.locator(".setup-back").click();
    await closeSettings();
  });
}
