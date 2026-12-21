// 0.24.0's first scenes (see clips/v0.24.0.mjs): Bitbucket, the Changes tab, accounts, squashing and identities.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEMO_IDENTITY, demoEnv, STUDIO_PULL_REQUEST_CONVERSATIONS, STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS } from "../../demo.mjs";
import { BRISK, CORNER, press, rest, type, WINDOW } from "./common.mjs";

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

/** A studio pull request (or its details), as Bitbucket would have it: its checks are pipelines. */
function onBitbucket(request) {
  const bitbucket = (url) =>
    url
      ?.replace("https://github.com/example/feast/pull/", "https://bitbucket.org/northwind/feast/pull-requests/")
      .replace("https://github.com/example/feast/actions/runs/", "https://bitbucket.org/northwind/feast/pipelines/results/");
  const checks = Array.isArray(request.checks) ? request.checks.map((check) => ({ ...check, url: bitbucket(check.url) })) : request.checks;
  return { ...request, forge: "bitbucket", url: bitbucket(request.url), checks };
}

/** Scrolls with the wheel, a notch at a time, until `target` is in view in `within` (a box). */
async function wheelTo(page, pause, target, within) {
  for (let notch = 0; notch < 40; notch++) {
    const at = await target.boundingBox();
    if (at && at.y >= within.y + 40 && at.y + at.height <= within.y + within.height - 60) return;
    await page.mouse.wheel(0, at && at.y < within.y + 40 ? -320 : 320);
    await pause(page, 60);
  }
}

/** A task on a Bitbucket pull request, by Rosa unless `more` says otherwise. */
const task = (id, text, done, more = {}) => ({ id, text, done, author: "Rosa Bell", created: `2026-12-0${id}T10:00:00Z`, comment: null, doneBy: done ? "Rosa Bell" : null, ...more });

/** Maya's two GitHub accounts: her own, which git uses by default, and her work one. */
const GITHUB_ACCOUNTS = [
  { forge: "github", host: "github.com", user: "maya-chen", login: "maya-chen" },
  { forge: "github", host: "github.com", user: "maya-acme", login: "maya-acme" },
];

export default {
  /**
   * The studio's pull request #12 on Bitbucket: opened from its badge, with its pipelines and
   * tasks. A task is ticked off, and it's merged with Bitbucket's fast-forward.
   */
  async bitbucket({ open, point, pause, demos, record }) {
    const conversation = {
      ...structuredClone(STUDIO_PULL_REQUEST_CONVERSATIONS[12]),
      mergeMethods: ["merge", "squash", "fastForward"],
      tasks: [task(1, "Re-export the apron's normal map at 2K", true), task(2, "Playtest the tavern scene", false)],
    };
    const page = await open(demos.studio, {
      ...WINDOW,
      fakes: {
        pullRequests: STUDIO_PULL_REQUESTS.map(onBitbucket),
        pullRequestDetails: Object.fromEntries(Object.entries(STUDIO_PULL_REQUEST_DETAILS).map(([number, request]) => [number, onBitbucket(request)])),
        conversations: { ...structuredClone(STUDIO_PULL_REQUEST_CONVERSATIONS), 12: conversation },
      },
    });
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const badge = page.locator(".commit-list .pr-badge", { hasText: "#12" }).first();
      await badge.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(900);
      const view = page.locator(".request-view");
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 500);
          await press(page, point, pause, badge, 0, { pace: BRISK });
          await view.getByRole("button", { name: "Open on Bitbucket" }).waitFor({ timeout: 10_000 });
          const tasks = view.getByRole("region", { name: "Description" }).getByRole("group", { name: "Tasks" });
          await tasks.getByText("1 of 2 done").waitFor({ timeout: 5000 });
          await pause(page, 1100);
          // Down past the checks to the description, where the tasks are.
          const box = await view.boundingBox();
          await point(page, { x: box.x + box.width * 0.45, y: box.y + box.height * 0.6 }, { pace: BRISK });
          await wheelTo(page, pause, tasks, box);
          await pause(page, 500);
          await press(page, point, pause, tasks.getByRole("checkbox", { name: "Playtest the tavern scene" }), 0, { pace: BRISK });
          await tasks.getByText("2 of 2 done").waitFor({ timeout: 5000 });
          await pause(page, 900);
          // Back up to Merge….
          await wheelTo(page, pause, view.locator(".request-status button", { hasText: "Merge…" }), box);
          await pause(page, 200);
          await press(page, point, pause, view.locator(".request-status button", { hasText: "Merge…" }), 0, { pace: BRISK });
          const methods = page.getByRole("radiogroup", { name: "How to merge it" });
          await methods.waitFor({ timeout: 5000 });
          await pause(page, 700);
          await press(page, point, pause, methods.locator(".merge-method", { hasText: "Fast-forward" }), 0, { pace: BRISK });
          await pause(page, 800);
          const dialog = page.locator(".dialog", { has: methods });
          await press(page, point, pause, dialog.locator("button.primary-button"), 0, { pace: BRISK });
          await page.locator(".toast", { hasText: "Merged #12" }).waitFor({ timeout: 5000 });
          await pause(page, 1300);
          // Closed, back to the commits.
          await page.keyboard.press("Escape");
          await view.waitFor({ state: "detached", timeout: 5000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 300);
        },
        // Merged, and a task ticked off: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
    }
  },

  /**
   * A commit's Changes tab: every file's changes, one after another. ] goes to the next file,
   * another commit shows its changes straight away, and Details is as it was.
   */
  async "changes-tab"({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const row = (summary) => page.locator(".commit-row", { has: page.locator(".summary", { hasText: new RegExp(`^${summary}$`) }) }).first();
      const panel = page.locator(".details");
      const changes = panel.locator(".commit-changes");
      const contrast = row("High-contrast theme");
      await contrast.waitFor({ timeout: 15_000 });
      await contrast.locator(".summary").click();
      await panel.locator(".details-summary", { hasText: "High-contrast theme" }).waitFor({ timeout: 10_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, panel.getByRole("button", { name: /^Changes/ }), 0, { pace: BRISK });
          await changes.locator(".changes-file", { hasText: "contrast.ts" }).locator(".diff-row.added").first().waitFor({ timeout: 10_000 });
          await pause(page, 1800);
          // The next file, and the one after.
          await page.keyboard.press("]");
          await pause(page, 700);
          await page.keyboard.press("]");
          await pause(page, 1300);
          await page.keyboard.press("]");
          await pause(page, 1600);
          // Another commit: its changes, straight away.
          await press(page, point, pause, row("Add a theme picker").locator(".summary"), 0, { pace: BRISK });
          await changes.locator(".changes-summary", { hasText: "Add a theme picker" }).waitFor({ timeout: 10_000 });
          await pause(page, 2000);
          await press(page, point, pause, contrast.locator(".summary"), 300, { pace: BRISK });
          await press(page, point, pause, panel.getByRole("button", { name: "Details", exact: true }), 0, { pace: BRISK });
          await panel.locator(".file", { hasText: "logo.svg" }).first().waitFor({ timeout: 5000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 600);
        },
      );
    } finally {
      await page.close();
    }
  },

  /**
   * The notebook, which Maya's own GitHub account can't see: the status bar's account chip
   * says what each of her accounts may do there, and switches it to her work one. Both are in
   * Settings → GitHub.
   */
  async accounts({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, {
      ...WINDOW,
      storage: { ...WINDOW.storage, "tributary.accounts.signedIn": GITHUB_ACCOUNTS },
      fakes: {
        github: { account: { login: "maya-chen", name: "Maya Chen" }, others: { "maya-acme": { login: "maya-acme", name: "Maya Chen" } } },
        repoAccount: {
          forge: "github",
          site: "GitHub",
          host: "github.com",
          name: "acme-studio/notebook",
          user: "maya-chen",
          chosenBy: "default",
          access: { "maya-chen": "none", "maya-acme": "push" },
        },
      },
    });
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const chip = page.locator(".status-bar .status-account");
      const menu = page.locator(".context-menu");
      await chip.filter({ hasText: "maya-chen" }).waitFor({ timeout: 15_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, chip, 0, { pace: BRISK });
          const work = menu.locator(".menu-item", { hasText: "maya-acme" });
          await work.getByText("Can push to acme-studio/notebook").waitFor({ timeout: 5000 });
          await point(page, work, { pace: BRISK });
          await pause(page, 1600);
          await press(page, point, pause, work, 0, { pace: BRISK });
          await point(page, chip, { pace: BRISK });
          await chip.filter({ hasText: "maya-acme" }).waitFor({ timeout: 10_000 });
          await pause(page, 1800);
          // Both accounts, in Settings.
          await page.keyboard.press("ControlOrMeta+Comma");
          const settings = page.locator(".settings-window");
          await press(page, point, pause, settings.getByRole("tab", { name: "GitHub", exact: true }), 0, { pace: BRISK });
          await settings.getByText(/^Also signed in as maya-acme/).waitFor({ timeout: 5000 });
          await pause(page, 2600);
          await page.keyboard.press("Escape");
          await settings.waitFor({ state: "detached", timeout: 5000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 500);
        },
        // The work account stays: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
    }
  },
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
};
