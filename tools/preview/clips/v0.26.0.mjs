// What's new in 0.26.0, for What's New and the release page (see clips.mjs).
import { execFileSync } from "node:child_process";
import { DEMO_IDENTITY, demoEnv } from "../demo.mjs";

/** Where the pointer waits, before and after: outside what's recorded. */
async function rest(page, at) {
  page.pointerAt = at;
  await page.mouse.move(at.x, at.y);
}

/** The window for the clips, without the sidebar: 16:10. */
const WINDOW = { width: 1280, height: 800, storage: { "tributary.sidebar.open": false } };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** A quicker pointer than the default, for moves across the window. */
const BRISK = 40;

export default {
  /**
   * The notebook's testing branch, pushed to origin, two commits behind main's last pushed
   * commit: its label is dragged onto that commit, a dashed copy showing where it goes, and
   * the menu offers to move it there, or move it and push it. Moved and pushed, the message
   * offers Undo.
   */
  async "move-a-branch"({ open, point, pause, demos, record }) {
    const env = { ...process.env, ...demoEnv(demos), ...DEMO_IDENTITY };
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env }).trim();
    const from = git("rev-parse", ":/Speed up opening large notebooks");
    git("branch", "testing", from);
    git("push", "-q", "-u", "origin", "testing");
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const row = (text) => page.locator(".commit-row", { hasText: text }).first();
      const label = page.locator('.commit-row .ref-pill[data-drop-branch="testing"]');
      await label.waitFor({ timeout: 15_000 });
      const target = row("Use the editor kit's faster rendering").locator(".summary");
      const menu = page.locator(".context-menu");
      const push = menu.getByRole("menuitem", { name: /^Move testing here and push it to origin/ });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        // The rows from origin/main's down to testing's, the menu, and the message below.
        { x: 0, y: 236, width: 880, height: 550 },
        async () => {
          await pause(page, 700);
          await point(page, label, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.down();
          await point(page, target, { pace: 10 });
          await pause(page, 900);
          await page.mouse.up();
          await push.locator(".menu-detail", { hasText: "origin/testing moves too" }).waitFor({ timeout: 5000 });
          await pause(page, 1200);
          await point(page, push, { pace: BRISK });
          await pause(page, 900);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          await page.locator(".toast", { hasText: "Moved testing to" }).waitFor({ timeout: 10_000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 2400);
        },
        // Pushed: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
      git("push", "-q", "origin", "--delete", "testing");
      git("branch", "-D", "-q", "testing");
    }
  },

  /**
   * The notebook's testing branch dropped on a newer commit: in the menu, "Do this every time I
   * drop a branch" is ticked and testing moved. Dragged back, its label says it moves it, and
   * dropping it does, with no menu.
   */
  async "move-every-time"({ open, point, pause, demos, record }) {
    const env = { ...process.env, ...demoEnv(demos), ...DEMO_IDENTITY };
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env }).trim();
    git("branch", "testing", git("rev-parse", ":/Speed up opening large notebooks"));
    const page = await open(demos.notebook, { ...WINDOW, storage: { ...WINDOW.storage, "tributary.drops.branch": "ask" } });
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const row = (text) => page.locator(".commit-row", { hasText: text }).first();
      const label = page.locator('.commit-row .ref-pill[data-drop-branch="testing"]');
      await label.waitFor({ timeout: 15_000 });
      const menu = page.locator(".context-menu");
      const box = menu.getByRole("menuitemcheckbox", { name: "Do this every time I drop a branch" });
      const move = menu.getByRole("menuitem", { name: /^Move testing here/ });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        // The rows from origin/main's down to testing's, the menu, and the message below.
        { x: 0, y: 236, width: 880, height: 550 },
        async () => {
          await pause(page, 400);
          await point(page, label, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.down();
          await point(page, row("Use the editor kit's faster rendering").locator(".summary"), { pace: 10 });
          await pause(page, 400);
          await page.mouse.up();
          await box.waitFor({ timeout: 5000 });
          await pause(page, 600);
          await point(page, box, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          await pause(page, 700);
          await point(page, move, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          await page.locator(".toast", { hasText: "Moved testing to" }).waitFor({ timeout: 10_000 });
          await pause(page, 700);
          // Back where it was: the label says what dropping it does, and it does it.
          await point(page, label, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.down();
          await point(page, row("Speed up opening large notebooks").locator(".summary"), { pace: 10 });
          await page.locator(".drag-ghost .ghost-hint").waitFor({ timeout: 5000 });
          await pause(page, 1300);
          await page.mouse.up();
          await page.locator(".toast", { hasText: "Moved testing to" }).last().waitFor({ timeout: 10_000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 1200);
        },
        // Moved back: the end fades back to the start. Two drags and a menu: a little smaller, to stay under 400 KB.
        { fadeBack: true, width: 980 },
      );
    } finally {
      await page.close();
      git("branch", "-D", "-q", "testing");
    }
  },
};
