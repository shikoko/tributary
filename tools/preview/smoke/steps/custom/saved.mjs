// The smoke test's custom command steps, continued: saved commands in Settings (their parts, each
// with Change, and their caption and room), a quiet one asking for a value from the command palette,
// one that came with imported settings, stopping one that's running, one that runs a while before it
// prints (its box, and copying the command and what it printed), and one that fails.

/** Change a stored setting as the app does, so every place showing it follows. */
const setting = (page, key, value) =>
  page.evaluate(
    ([key, value]) => {
      localStorage.setItem(`tributary.${key}`, JSON.stringify(value));
      window.dispatchEvent(new CustomEvent("tributary:setting", { detail: { key, value } }));
    },
    [key, value],
  );

/** Runs after `custom/activity-panel.mjs`, on the same window and demos. */
export default async function ({ browserName, page, step, accessible, expect }, { git, menu, panel, command, run, settings, next, heading, openSettings, closeSettings }) {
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
}
