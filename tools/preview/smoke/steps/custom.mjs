// The smoke test: custom commands. Setting one up from a commit's menu, running it from
// there (asking first, then not), what it printed in the Activity panel's Custom commands
// tab, Settings → Custom commands, a quiet one asking for a value from the command palette,
// one that came with imported settings, stopping one that's running, one that fails, and one
// put in a branch's menu itself, with a long one cut short under Custom commands.
import { execFileSync } from "node:child_process";

/** Change a stored setting as the app does, so every place showing it follows. */
const setting = (page, key, value) =>
  page.evaluate(
    ([key, value]) => {
      localStorage.setItem(`tributary.${key}`, JSON.stringify(value));
      window.dispatchEvent(new CustomEvent("tributary:setting", { detail: { key, value } }));
    },
    [key, value],
  );

export default async function ({ page, demos, step, accessible, expect, row, openNotebook }) {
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
  /** A run in the Activity panel's Custom commands tab, by its command's name. */
  const run = (name) => panel.locator(".custom-run", { has: page.locator(".custom-run-name", { hasText: name }) });

  await step("offers to set up a custom command in a commit's menu, and makes one in its window", async () => {
    await row("Fix the note counter in the sidebar").click({ button: "right" });
    await menu.waitFor({ timeout: 5000 });
    const setUp = menu.getByRole("menuitem", { name: "Set up a custom command…" });
    await setUp.click();
    const dialog = page.getByRole("alertdialog", { name: "New command" });
    await dialog.waitFor({ timeout: 5000 });
    // Offered where it was asked for.
    expect(await dialog.getByRole("checkbox", { name: "The commit menu" }).isChecked(), "the commit menu isn't ticked");
    expect(!(await dialog.getByRole("checkbox", { name: "The branch menu" }).isChecked()), "the branch menu is ticked");
    expect(await dialog.getByRole("checkbox", { name: "Ask before it runs" }).isChecked(), "it doesn't ask first");
    // Saving without a name says so.
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.getByText("Give it a name.").waitFor({ timeout: 5000 });
    await dialog.getByRole("textbox", { name: "Name" }).fill("Show the commit");
    await dialog.getByRole("textbox", { name: "Program" }).fill("git");
    const args = dialog.getByRole("textbox", { name: "Arguments, one on each line" });
    await args.fill("show\n--no-patch\n--format=%H %s");
    // A value from the buttons goes on its own line, as each argument has one.
    await args.press("End");
    await dialog.getByRole("button", { name: "SHA", exact: true }).click();
    expect((await args.inputValue()) === "show\n--no-patch\n--format=%H %s\n{sha}", `the arguments are ${JSON.stringify(await args.inputValue())}`);
    // What it would run in the open repository, quoted as a terminal would need.
    const head = git("rev-parse", "HEAD");
    await dialog.locator(".custom-line", { hasText: `git show --no-patch '--format=%H %s' ${head}` }).waitFor({ timeout: 5000 });
    await dialog.getByText("On main, it runs:").waitFor({ timeout: 5000 });
    await accessible("a new custom command's window");
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    await page.locator(".toast", { hasText: "Added the custom command Show the commit" }).waitFor({ timeout: 5000 });
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tributary.customCommands")));
    expect(stored.length === 1 && JSON.stringify(stored[0].args) === JSON.stringify(["show", "--no-patch", "--format=%H %s", "{sha}"]), `saved ${JSON.stringify(stored)}`);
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
    expect(((await item.textContent()) ?? "").includes(`git show --no-patch '--format=%H %s' ${fixed.slice(0, 7)}`), `the item says ${await item.textContent()}`);
    expect((await item.getAttribute("title")) === `git show --no-patch '--format=%H %s' ${fixed}`, `on hover it says ${await item.getAttribute("title")}`);
    await submenu.getByRole("menuitem", { name: "Edit custom commands…" }).waitFor({ timeout: 5000 });
    await accessible("a commit's Custom commands submenu", page, { within: ".context-menu" });
    await item.click();
    const ask = page.getByRole("alertdialog", { name: "Show the commit?" });
    await ask.getByText("Tributary will run this in notebook:").waitFor({ timeout: 5000 });
    await ask.locator(".custom-line", { hasText: `git show --no-patch '--format=%H %s' ${fixed}` }).waitFor({ timeout: 5000 });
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

  await step("lists the commands in Settings, and runs a quiet one that asks for a value from the command palette", async () => {
    await page.keyboard.press("Control+,");
    await page.getByRole("alertdialog", { name: "Settings" }).getByRole("tab", { name: "Custom commands", exact: true }).click();
    const settings = page.locator(".settings");
    await settings.locator(".settings-code", { hasText: "git show --no-patch '--format=%H %s' {sha}" }).waitFor({ timeout: 5000 });
    await settings.getByText("In the commit menu. Runs without asking.").waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    const dialog = page.getByRole("alertdialog", { name: "New command" });
    await dialog.getByRole("textbox", { name: "Name" }).fill("Find branches");
    await dialog.getByRole("textbox", { name: "Program" }).fill("git");
    const args = dialog.getByRole("textbox", { name: "Arguments, one on each line" });
    await args.fill("branch\n--list\n");
    await args.press("End");
    // "Ask me…" puts in a value to type each time, its label chosen to type over.
    await dialog.getByRole("button", { name: "Ask me…" }).click();
    await page.keyboard.type("Pattern");
    expect((await args.inputValue()) === "branch\n--list\n{ask:Pattern}", `the arguments are ${JSON.stringify(await args.inputValue())}`);
    await dialog.locator(".custom-line", { hasText: "git branch --list '<Pattern>'" }).waitFor({ timeout: 5000 });
    await dialog.getByRole("checkbox", { name: "The commit menu" }).uncheck();
    await dialog.getByRole("checkbox", { name: "The branch menu" }).uncheck();
    await dialog.getByText("It isn't in any menu yet.").waitFor({ timeout: 5000 });
    await dialog.getByRole("checkbox", { name: "The command palette" }).check();
    await dialog.getByRole("combobox", { name: "When it runs" }).selectOption({ label: "Run quietly, tell me when it's done" });
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    await settings.getByText("In the command palette. Asks for “Pattern” first. Runs quietly.").waitFor({ timeout: 5000 });
    await accessible("Settings, Custom commands");
    await page.getByRole("button", { name: "Done" }).click();
    await settings.waitFor({ state: "detached", timeout: 5000 });

    await command("Find branches…");
    const ask = page.getByRole("alertdialog", { name: "Find branches" });
    await ask.getByRole("textbox", { name: "Pattern" }).fill("feature/*");
    await ask.locator(".custom-line", { hasText: "git branch --list 'feature/*'" }).waitFor({ timeout: 5000 });
    await accessible("asking for a custom command's value");
    await ask.getByRole("button", { name: "Run" }).click();
    // Quiet: a message when it's done, with a way to what it printed.
    const done = page.locator(".toast", { hasText: "Find branches is done" });
    await done.waitFor({ timeout: 15_000 });
    await done.getByRole("button", { name: "Show what it printed" }).click();
    await run("Find branches").locator(".activity-output pre", { hasText: "feature/themes" }).waitFor({ timeout: 5000 });
  });

  await step("warns before the first run of an imported command, and stops one that's running", async () => {
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tributary.customCommands")));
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

  await step("puts a command in a branch's menu itself, keeps Custom commands last, and cuts a long one short with all of it on hover", async () => {
    const themes = git("rev-parse", "feature/themes");
    await page.keyboard.press("Control+,");
    await page.getByRole("alertdialog", { name: "Settings" }).getByRole("tab", { name: "Custom commands", exact: true }).click();
    const settings = page.locator(".settings");
    const make = async (name, program, lines, direct) => {
      await settings.getByRole("button", { name: "Add a custom command" }).click();
      const dialog = page.getByRole("alertdialog", { name: "New command" });
      await dialog.getByRole("textbox", { name: "Name" }).fill(name);
      await dialog.getByRole("textbox", { name: "Program" }).fill(program);
      await dialog.getByRole("textbox", { name: "Arguments, one on each line" }).fill(lines);
      const inMenu = dialog.getByRole("checkbox", { name: "Put it in the menu itself, not under Custom commands" });
      // Only for a command in the commit or branch menu.
      await dialog.getByRole("checkbox", { name: "The commit menu" }).uncheck();
      await dialog.getByRole("checkbox", { name: "The branch menu" }).uncheck();
      expect(await inMenu.isDisabled(), "it can be in a menu it isn't in");
      await dialog.getByRole("checkbox", { name: "The branch menu" }).check();
      expect(await inMenu.isEnabled(), "it can't be in the branch menu itself");
      if (direct) await inMenu.check();
      await accessible("a custom command's window");
      await dialog.getByRole("button", { name: "Save" }).click();
      await dialog.waitFor({ state: "detached", timeout: 5000 });
    };
    await make("Show the branch", "git", "log\n-1\n--format=%H %s\n{branch}", true);
    await settings.getByText("In the branch menu. In the menu itself, not under Custom commands.").waitFor({ timeout: 5000 });
    await make("List the tags on it", "git", "for-each-ref\n--sort=-creatordate\n--format=%(refname:short) %(objectname:short) %(subject)\n--contains={sha}\nrefs/tags/", false);
    await page.getByRole("button", { name: "Done" }).click();
    await settings.waitFor({ state: "detached", timeout: 5000 });

    // Right-clicking a label selects its row and a resting pointer opens its card: from the top left.
    await page.mouse.move(5, 5);
    await page.locator(".commit-row .ref-pill", { hasText: /themes$/ }).first().click({ button: "right" });
    await menu.waitFor({ timeout: 5000 });
    const top = await menu.evaluate((root) =>
      [...root.querySelectorAll(".menu-item")].filter((item) => item.closest(".context-menu") === root).map((item) => ({ text: item.querySelector(".menu-label")?.textContent, title: item.getAttribute("title") })),
    );
    expect(top.at(-1).text === "Custom commands", `the menu ends with ${top.at(-1).text}`);
    const direct = top.at(-2);
    expect(direct.text === "Show the branch", `before Custom commands is ${direct.text}`);
    expect(direct.title === "git log -1 '--format=%H %s' feature/themes", `its title is ${direct.title}`);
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
    await ask.locator(".custom-line", { hasText: "git log -1 '--format=%H %s' feature/themes" }).waitFor({ timeout: 5000 });
    await ask.getByRole("button", { name: "Run" }).click();
    await run("Show the branch").locator(".activity-output pre", { hasText: themes }).waitFor({ timeout: 15_000 });
  });
}
