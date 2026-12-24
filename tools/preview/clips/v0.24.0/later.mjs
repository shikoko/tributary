// 0.24.0's later scenes (see clips/v0.24.0.mjs): labels beside the message, a new branch from a label, updating a branch, folding the details and languages.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { demoEnv, STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS } from "../../demo.mjs";
import { BRISK, CORNER, press, rest, type, WINDOW } from "./common.mjs";

/** The checks on the studio's door commit: one failed, the rest passed (none running, whose time would tick on). */
function doorChecks() {
  const ago = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();
  const check = (name, state, from, to, detail = null) => ({ name, state, url: `https://github.com/example/feast/actions/runs/7/job/${name.length}`, detail, startedAt: ago(from), finishedAt: ago(to), workflow: "Asset checks", trigger: "on the pull request" });
  return {
    site: "GitHub",
    forge: "github",
    canRerun: true,
    checks: [
      check("Audio loudness", "failure", 300, 262, "door_creak.wav peaks at -0.4 dB"),
      check("Build (Windows)", "success", 300, 41),
      check("Build (macOS)", "success", 300, 103),
      check("Asset sizes", "success", 300, 281),
      check("Lint", "success", 298, 262),
    ],
  };
}

/** Where origin's branches are in `folder`, to put them back with `putBack` after a scene moves them. */
function remoteBranches(git) {
  const refs = git("for-each-ref", "--format=%(refname) %(objectname)", "refs/remotes/origin");
  const was = new Map(refs.split("\n").filter(Boolean).map((line) => line.split(" ")));
  return {
    putBack() {
      for (const line of git("for-each-ref", "--format=%(refname)", "refs/remotes/origin").split("\n").filter(Boolean)) {
        if (!was.has(line) && !line.endsWith("/HEAD")) git("update-ref", "-d", line);
      }
      for (const [ref, id] of was) git("update-ref", ref, id);
    },
  };
}

export default {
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
        await press(page, point, pause, panel.getByRole("button", { name: "Beside message" }), 0, { pace: BRISK });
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
        await press(page, point, pause, panel.getByRole("button", { name: "Column", exact: true }), 0, { pace: BRISK });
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

  /**
   * A branch that isn't checked out, feature/export, right-clicked in the graph: a new branch
   * started from it, and checked out.
   */
  async "new-branch-from-a-label"({ open, point, pause, demos, record }) {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env: { ...process.env, ...demoEnv(demos) } }).trim();
    const name = "feature/export-epub";
    const head = git("branch", "--show-current");
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const label = page.locator(".commit-row .ref-pill", { hasText: /^feature\/export$/ }).first();
      const menu = page.locator(".context-menu");
      await label.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, label, 0, { button: "right", pace: BRISK });
          const item = menu.getByRole("menuitem", { name: "New branch from feature/export…" });
          await item.waitFor({ timeout: 5000 });
          // Time to see the menu, then the item pointed at for a moment before it's clicked.
          await pause(page, 1100);
          await point(page, item, { pace: BRISK });
          await pause(page, 600);
          await press(page, point, pause, item, 0, { pace: BRISK });
          const dialog = page.getByRole("alertdialog", { name: "New branch" });
          await dialog.getByText("feature/export", { exact: true }).waitFor({ timeout: 5000 });
          await pause(page, 900);
          await type(page, name);
          await pause(page, 600);
          await press(page, point, pause, dialog.getByRole("button", { name: "Create branch" }), 0, { pace: BRISK });
          await page.locator(".toast", { hasText: `Created and checked out ${name}` }).waitFor({ timeout: 10_000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 2200);
        },
        // Checked out, it stays: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
      git("checkout", "-q", head);
      git("branch", "-q", "-D", name);
    }
  },

  /**
   * You're on feature/themes, and three new commits on origin's main have been fetched: main,
   * right-clicked, is updated from origin/main without leaving feature/themes. Then the setting
   * that does it after every fetch, in Settings → Fetching.
   */
  async "update-a-branch"({ open, point, pause, demos, record }) {
    const env = { ...process.env, ...demoEnv(demos) };
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env }).trim();
    const was = { head: git("branch", "--show-current"), main: git("rev-parse", "main"), origin: git("ls-remote", "origin", "refs/heads/main").split("\t")[0] };
    const tracking = remoteBranches(git);
    // Three commits from teammates, pushed to origin's main and fetched.
    const commitOn = (parent, [name, email, minutes, message]) => {
      const date = `@${Math.floor(Date.now() / 1000) - minutes * 60} +0000`;
      const as = { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
      return execFileSync("git", ["-C", demos.notebook, "commit-tree", git("rev-parse", `${parent}^{tree}`), "-p", parent, "-m", message], { encoding: "utf8", env: { ...env, ...as } }).trim();
    };
    if (was.head !== "feature/themes") git("checkout", "-q", "feature/themes");
    git("fetch", "-q", "origin", "main");
    git("branch", "-q", "-f", "main", "origin/main");
    let tip = git("rev-parse", "origin/main");
    for (const commit of [
      ["Lena Fischer", "lena@example.com", 50, "Translate the welcome tour"],
      ["Diego Ramos", "diego@example.com", 35, "Retry sync on slow connections"],
      ["Priya Nair", "priya@example.com", 20, "Show the waiting edits in the sidebar"],
    ]) tip = commitOn(tip, commit);
    git("push", "-q", "origin", `${tip}:refs/heads/main`);
    git("fetch", "-q", "origin", "main");
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const label = page.locator(".commit-row .ref-pill", { hasText: /^main/ }).first();
      const menu = page.locator(".context-menu");
      await label.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, label, 0, { button: "right", pace: BRISK });
          const item = menu.getByRole("menuitem", { name: /^Update main from origin\/main/ });
          await item.waitFor({ timeout: 5000 });
          await point(page, item, { pace: BRISK });
          await pause(page, 1500);
          await press(page, point, pause, item, 0, { pace: BRISK });
          await page.locator(".toast", { hasText: "Updated main with 3 new commits from origin/main" }).waitFor({ timeout: 10_000 });
          await pause(page, 1400);
          // After every fetch: Settings → Fetching (opened with its keys, Ctrl+,).
          await page.keyboard.press("ControlOrMeta+,");
          const settings = page.locator(".settings-window");
          const fetching = settings.getByRole("tab", { name: "Fetching", exact: true });
          await fetching.waitFor({ timeout: 5000 });
          await pause(page, 200);
          await press(page, point, pause, fetching, 0, { pace: BRISK });
          const automatic = settings.getByRole("switch", { name: "Update other branches automatically" });
          await automatic.waitFor({ timeout: 5000 });
          await pause(page, 400);
          await press(page, point, pause, automatic, 0, { pace: BRISK });
          await pause(page, 1300);
          await press(page, point, pause, settings.getByRole("button", { name: "Done" }), 0, { pace: BRISK });
          await settings.waitFor({ state: "detached", timeout: 5000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 500);
        },
        // main stays updated: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
      git("push", "-q", "-f", "origin", `${was.origin}:refs/heads/main`);
      tracking.putBack();
      git("branch", "-q", "-f", "main", was.main);
      if (was.head !== "feature/themes") git("checkout", "-q", was.head);
    }
  },

  /**
   * A commit with a pull request and checks: its pull request, checks, author and details
   * folded to a line each by their headings, and the changed files come up. The next commit
   * shows them folded too, and they're opened again.
   */
  async "fold-details"({ open, point, pause, demos, record }) {
    const page = await open(demos.studio, {
      ...WINDOW,
      fakes: { pullRequests: STUDIO_PULL_REQUESTS, pullRequestDetails: STUDIO_PULL_REQUEST_DETAILS, commitChecks: doorChecks(), ciStates: { "": "success" } },
    });
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const row = (summary) => page.locator(".commit-row", { has: page.locator(".summary", { hasText: new RegExp(`^${summary}$`) }) }).first();
      const panel = page.locator(".details");
      const heading = (part) => panel.locator(`.details-section[data-part="${part}"] .details-fold`);
      const parts = ["requests", "checks", "people", "details"];
      const door = row("Make the door creak");
      await door.waitFor({ timeout: 15_000 });
      await door.locator(".summary").click();
      await panel.locator(".commit-requests").waitFor({ timeout: 10_000 });
      await panel.locator(".commit-checks").waitFor({ timeout: 10_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          for (const part of parts) {
            await press(page, point, pause, heading(part), 150, { pace: BRISK });
            await panel.locator(`.details-section[data-part="${part}"].folded`).waitFor({ timeout: 5000 });
          }
          await pause(page, 1300);
          // The next commit: folded too.
          await press(page, point, pause, row("Barber v2: fix the scissors socket").locator(".summary"), 0, { pace: BRISK });
          await panel.locator(".details-summary", { hasText: "Barber v2: fix the scissors socket" }).waitFor({ timeout: 5000 });
          await pause(page, 1300);
          // Back, and open again.
          await press(page, point, pause, door.locator(".summary"), 300, { pace: BRISK });
          for (const part of parts) {
            await press(page, point, pause, heading(part), 100, { pace: BRISK });
            await panel.locator(`.details-section[data-part="${part}"]:not(.folded)`).waitFor({ timeout: 5000 });
          }
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 600);
        },
      );
    } finally {
      await page.close();
    }
  },

  /**
   * Chinese, chosen on the start screen: the window comes back in it, a repository opens in
   * it, and View → Simple Mode shows the simple view in it too.
   */
  async languages({ open, point, pause, demos, record }) {
    const chinese = JSON.parse(readFileSync(new URL("../../../src/i18n/locales/zh-CN.json", import.meta.url), "utf8"));
    const page = await open(null, WINDOW);
    // The folder Open repository picks, also after the window reloads in Chinese.
    await page.addInitScript((folder) => (window.__PREVIEW__.pick = folder), demos.notebook);
    await page.evaluate((folder) => (window.__PREVIEW__.pick = folder), demos.notebook);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const globe = page.locator(".language-button");
      await globe.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, globe, 0, { pace: BRISK });
          const item = page.locator(".context-menu").getByRole("menuitemcheckbox", { name: /简体中文/ });
          await item.waitFor({ timeout: 5000 });
          await point(page, item, { pace: BRISK });
          await pause(page, 1100);
          await press(page, point, pause, item, 0, { pace: BRISK });
          // The window reloads in Chinese.
          await page.waitForFunction(() => document.documentElement.lang === "zh-CN", null, { timeout: 15_000 });
          const openRepository = page.locator(".welcome-actions button").first();
          await openRepository.waitFor({ timeout: 15_000 });
          await pause(page, 1400);
          await press(page, point, pause, openRepository, 0, { pace: BRISK });
          await page.locator(".commit-row").first().waitFor({ timeout: 20_000 });
          await pause(page, 1600);
          const view = page.locator(".menu-bar-item", { hasText: chinese["common.view"] });
          await press(page, point, pause, view, 0, { pace: BRISK });
          const simple = page.locator(".context-menu").getByRole("menuitemcheckbox", { name: chinese["appMenus.simpleMode"] });
          await simple.waitFor({ timeout: 5000 });
          await point(page, simple, { pace: BRISK });
          await pause(page, 900);
          await press(page, point, pause, simple, 0, { pace: BRISK });
          await page.locator(".simple-view").waitFor({ timeout: 10_000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 2200);
        },
        // In Chinese, in Simple mode, with a repository open: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
    }
  },
};
