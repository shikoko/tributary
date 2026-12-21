// The smoke test's custom command steps, continued: a file typed as the program (run by the program
// that opens it, or opened as a file), a command kept to some of the repositories Tributary knows or
// another folder, one kept to another repository tried there, and a program that opens a window of
// its own, run as an app.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { settled } from "./kit.mjs";

/** Runs after `custom/places.mjs`, on the same window and demos. */
export default async function ({ page, demos, step, accessible, expect, dismissToast }, { palette, command, counting, studioOpenedBefore, run, settings, next, heading, openSettings, closeSettings }) {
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
