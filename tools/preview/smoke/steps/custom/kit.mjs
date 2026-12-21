// What the smoke test's custom command steps (custom.mjs and the files here) share: the menus,
// the Activity panel and the command palette, Settings' Custom commands page, and making a command there.
import { execFileSync } from "node:child_process";
import { basename } from "node:path";

/** Waits a moment for a box to say `want`, as it can after something else changes it. */
export const settled = async (box, want) => {
  for (let tries = 0; tries < 20 && (await box.inputValue()) !== want; tries++) await new Promise((done) => setTimeout(done, 100));
};

/** The parts of the window the custom command steps use, and what they do with them, for `page` and the notebook demo. */
export function customKit({ page, demos, expect, dismissToast }) {
  const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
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
  return { git, menu, submenu, panel, palette, fixed, command, counting, studioOpenedBefore, run, settings, next, heading, openSettings, closeSettings, make };
}
