// What's new in 0.24.0, for What's New and the release page (see clips.mjs).
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEMO_IDENTITY, demoEnv } from "../demo.mjs";

/** Clicks what the pointer is on. */
const click = (page, options) => page.mouse.click(page.pointerAt.x, page.pointerAt.y, options);

/**
 * Points at `target`, then clicks it (with `options`: modifiers, the button, or the pointer's
 * pace), and waits `ms`.
 */
async function press(page, point, pause, target, ms, options = {}) {
  await point(page, target, { pace: options.pace });
  await pause(page, 250);
  if (options.modifiers) for (const key of options.modifiers) await page.keyboard.down(key);
  await click(page, { button: options.button });
  if (options.modifiers) for (const key of options.modifiers) await page.keyboard.up(key);
  await pause(page, ms);
}

/** Types `text` a key at a time, as someone would. */
const type = (page, text) => page.keyboard.type(text, { delay: 70 });

/** Where the pointer waits, before and after: outside what's recorded. */
async function rest(page, at) {
  page.pointerAt = at;
  await page.mouse.move(at.x, at.y);
}

/** The window for the clips, without the sidebar: 16:10. */
const WINDOW = { width: 1280, height: 800, storage: { "tributary.sidebar.open": false } };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** Lena's and Maya's work on the themes, as it often goes: a change, then fixes to it. */
const THEMES = [
  ["Maya Chen", "maya@example.com", 5, "Follow the system's dark mode", "src/ui/themes/system.ts", "export const followSystem = true;\n"],
  ["Maya Chen", "maya@example.com", 4, "wip", "src/ui/themes/system.ts", "export const followSystem = true;\nexport const watch = matchMedia('(prefers-color-scheme: dark)');\n"],
  ["Lena Fischer", "lena@example.com", 2.5, "Fix the typo in the theme names", "src/ui/themes/names.ts", "export const names = ['Light', 'Dark', 'High contrast'];\n"],
  ["Maya Chen", "maya@example.com", 1, "Address review: rename ThemeMenu to ThemePicker", "src/ui/theme.tsx", "export function ThemePicker() {}\n"],
];

/** The notebook on feature/themes, with THEMES on top, and nothing uncommitted. */
function themesBranch(demos) {
  const folder = demos.notebook;
  const git = (args, env = {}) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", env: { ...process.env, ...demoEnv(demos), ...DEMO_IDENTITY, ...env } });
  git(["stash", "push", "--quiet", "--include-untracked"]);
  git(["stash", "drop", "--quiet"]);
  git(["checkout", "--quiet", "feature/themes"]);
  for (const [name, email, hours, message, file, text] of THEMES) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
    const date = `@${Math.floor(Date.now() / 1000) - Math.round(hours * 3600)} +0000`;
    const as = { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
    git(["add", "--all"], as);
    git(["commit", "--quiet", "--message", message], as);
  }
}

/** The pace for the pointer: brisk, as someone who knows where they're going. */
const BRISK = 40;

/** Maya's identities: Work, signed and pushed with her work key, and Personal, as git is set up. */
const IDENTITIES = [
  {
    id: "identity-work",
    label: "Work",
    name: "Maya Chen",
    email: "maya@acme.example.com",
    signing: "ssh",
    signingKey: "id_ed25519_acme.pub",
    sshKey: "id_ed25519_acme.pub",
    accounts: [],
  },
  { id: "identity-personal", label: "Personal", name: "Maya Chen", email: "maya@example.com", signing: "usual", signingKey: null, sshKey: null, accounts: [] },
];

export default {
  /**
   * Four commits squashed into one: selected, squashed from the right-click menu with the
   * message they start with given a new summary, then undone.
   */
  async "squash-commits"({ open, point, pause, demos, record }) {
    themesBranch(demos);
    const page = await open(demos.notebook, WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const row = (summary) => page.locator(".commit-row", { has: page.locator(".summary", { hasText: new RegExp(`^${summary}$`) }) }).first();
    const newest = row("Address review: rename ThemeMenu to ThemePicker");
    const oldest = row("Follow the system's dark mode");
    await newest.waitFor({ timeout: 15_000 });
    await page.waitForTimeout(900);
    await rest(page, CORNER);
    await record(
      page,
      { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
      async () => {
        await pause(page, 800);
        // From the corner, across the window: at the usual pace that alone takes seconds.
        await press(page, point, pause, newest.locator(".summary"), 300, { pace: 42 });
        await press(page, point, pause, oldest.locator(".summary"), 0, { modifiers: ["Shift"] });
        await page.locator(".details").getByText("4 commits selected").waitFor({ timeout: 5000 });
        await pause(page, 900);
        await press(page, point, pause, row("wip").locator(".summary"), 0, { button: "right" });
        const item = page.locator(".menu-item", { hasText: "Squash 4 commits into one…" });
        await item.waitFor({ timeout: 5000 });
        await pause(page, 700);
        await press(page, point, pause, item, 0);
        const summary = page.getByLabel("Commit summary");
        await summary.waitFor({ timeout: 5000 });
        await pause(page, 1600);
        // A new summary for all four.
        await press(page, point, pause, summary, 200);
        await page.keyboard.press("ControlOrMeta+A");
        await type(page, "Follow the system's light or dark mode");
        await pause(page, 900);
        await press(page, point, pause, page.locator(".message-edit").getByRole("button", { name: "Squash 4 commits" }), 0);
        await page.locator(".toast", { hasText: "Squashed 4 commits into one" }).waitFor({ timeout: 15_000 });
        await pause(page, 2200);
        await press(page, point, pause, page.locator(".toast").getByRole("button", { name: "Undo" }), 0);
        await newest.waitFor({ timeout: 15_000 });
        await pause(page, 1200);
        await point(page, CORNER, { pace: 42 });
        await pause(page, 300);
      },
      // Undone, but the selection isn't what it was: the end fades back to the start.
      { fadeBack: true },
    );
    await page.close();
  },

  /**
   * The notebook, committed to as Personal, changed to Work from the status bar; then Work
   * itself, in Settings: its name and email, the key that signs and the key that pushes.
   */
  async identities({ open, point, pause, demos, record }) {
    // Maya's work key (its private half a stand-in: nothing connects with it).
    const acme = join(demos.sshDir, "id_ed25519_acme");
    writeFileSync(acme, "stand-in private key\n");
    writeFileSync(`${acme}.pub`, "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGxQ4oTTN0iSGKNPhlrkKZHzrqLmVp7HmVi2cQ6HTFxa maya@acme\n");
    const identities = IDENTITIES.map((identity) => ({
      ...identity,
      signingKey: identity.signingKey && join(demos.sshDir, identity.signingKey),
      sshKey: identity.sshKey && join(demos.sshDir, identity.sshKey),
    }));
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env: { ...process.env, ...demoEnv(demos) } });
    const page = await open(demos.notebook, { ...WINDOW, storage: { ...WINDOW.storage, "tributary.identities": identities } });
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const chip = page.locator(".status-bar .status-identity");
      const menu = page.locator(".context-menu");
      await chip.filter({ hasText: "Personal" }).waitFor({ timeout: 15_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, chip, 0, { pace: BRISK });
          await menu.locator(".menu-item", { hasText: "Work" }).waitFor({ timeout: 5000 });
          await pause(page, 1100);
          await press(page, point, pause, menu.locator(".menu-item", { hasText: "Work" }), 0, { pace: BRISK });
          // Back onto the chip, off the commits (which would show what's under the pointer).
          await point(page, chip, { pace: BRISK });
          await chip.filter({ hasText: "Work" }).waitFor({ timeout: 10_000 });
          await pause(page, 1600);
          // Work, in Settings.
          await press(page, point, pause, chip, 0, { pace: BRISK });
          const manage = menu.locator(".menu-item", { hasText: "Manage identities…" });
          await manage.waitFor({ timeout: 5000 });
          await pause(page, 400);
          await press(page, point, pause, manage, 0, { pace: BRISK });
          const settings = page.locator(".settings-window");
          await settings.getByText(/^An identity is the name and email on your commits/).waitFor({ timeout: 5000 });
          await pause(page, 1500);
          await press(page, point, pause, settings.getByRole("button", { name: "Edit the identity Work" }), 0, { pace: BRISK });
          const editor = page.locator(".identity-dialog");
          await editor.getByLabel("SSH key for pushing").waitFor({ timeout: 5000 });
          await pause(page, 2600);
          await press(page, point, pause, editor.getByRole("button", { name: "Cancel" }), 300, { pace: BRISK });
          await page.keyboard.press("Escape");
          await settings.waitFor({ state: "detached", timeout: 5000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 500);
        },
        // Work stays: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
      for (const key of ["user.name", "user.email", "commit.gpgsign", "gpg.format", "user.signingkey", "core.sshCommand"]) {
        try {
          git("config", "--local", "--unset", key);
        } catch {
          // Not set.
        }
      }
      rmSync(acme, { force: true });
      rmSync(`${acme}.pub`, { force: true });
    }
  },

  /**
   * The branch labels moved beside the messages from the View panel: the column goes and the
   * messages get its width. A label still lights up its branch's lanes. Then back in their
   * column.
   */
  async "labels-beside-the-message"({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const view = page.getByRole("button", { name: "View options" });
    const panel = page.locator(".view-panel");
    const heading = page.locator(".list-header .refs-heading");
    await heading.waitFor({ timeout: 15_000 });
    await page.waitForTimeout(900);
    await rest(page, CORNER);
    await record(
      page,
      { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
      async () => {
        await pause(page, 900);
        await press(page, point, pause, view, 0, { pace: BRISK });
        await panel.waitFor({ timeout: 5000 });
        await pause(page, 700);
        await press(page, point, pause, panel.getByRole("button", { name: "Beside the message" }), 0, { pace: BRISK });
        await heading.waitFor({ state: "detached", timeout: 5000 });
        await pause(page, 900);
        // Closed with its button (Esc would close the commit's details too).
        await press(page, point, pause, view, 0, { pace: BRISK });
        await panel.waitFor({ state: "detached", timeout: 5000 });
        // A label beside its message, pointed at: its branch's lanes light up.
        const themes = page.locator(".commit-row .message-labels .ref-pill", { hasText: "themes" }).first();
        await point(page, themes, { pace: BRISK });
        await page.locator(".commit-list.lane-lit").waitFor({ timeout: 5000 });
        await pause(page, 2200);
        // Back in their column.
        await press(page, point, pause, view, 0, { pace: BRISK });
        await panel.waitFor({ timeout: 5000 });
        await pause(page, 500);
        await press(page, point, pause, panel.getByRole("button", { name: "In a column" }), 0, { pace: BRISK });
        await heading.waitFor({ timeout: 5000 });
        await pause(page, 700);
        await press(page, point, pause, view, 0, { pace: BRISK });
        await panel.waitFor({ state: "detached", timeout: 5000 });
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 500);
      },
    );
    await page.close();
  },
};
