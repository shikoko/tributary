// The smoke test: custom commands. Setting one up step by step in Settings from a commit's
// menu (the values offered after a "{", a value Tributary doesn't know, Try it), and running it
// from there (asking first, then not), with what it printed in the Activity panel's Custom
// commands tab. The rest are in custom/, run in order on the same window: the Activity panel,
// saved commands, where commands go, and the programs they run.
import { customKit } from "./custom/kit.mjs";
import activityPanel from "./custom/activity-panel.mjs";
import saved from "./custom/saved.mjs";
import places from "./custom/places.mjs";
import programs from "./custom/programs.mjs";

export default async function (context) {
  const { page, step, accessible, expect, row, openNotebook } = context;
  await openNotebook();
  const kit = customKit(context);
  const { git, menu, submenu, panel, fixed, run, settings, next, heading, closeSettings } = kit;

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

  await activityPanel(context, kit);
  await saved(context, kit);
  await places(context, kit);
  await programs(context, kit);
}
