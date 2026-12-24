// 0.27.0's scenes in a file's changes and lists of files (see clips/v0.27.0.mjs).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { BRISK, clickWith, press, pressKey, rest } from "./common.mjs";

/** A small window, without the sidebar: a file's changes and the panel beside them, 16:10 below the toolbar. */
const WINDOW = { width: 960, height: 684, storage: { "tributary.sidebar.open": false } };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** A taller one, for a list of files that needs the room: each has its size under its name. */
const TALLER = { ...WINDOW, width: 1200, height: 834 };
const TALLER_CORNER = { x: TALLER.width - 1, y: TALLER.height - 1 };

export default {
  /**
   * A changed file with a few changes: text dragged over in two of its lines brings up the
   * bar, and S stages them. Two more are discarded with R, and put back with Undo.
   */
  async "stage-selected-text"({ open, point, pause, demos, record }) {
    const store = join(demos.notebook, "src", "store.ts");
    const before = readFileSync(store, "utf8");
    writeFileSync(store, `${before.replace("const VERSION = 2;", "const VERSION = 3;")}\n// Old notes are compacted once a week.\nexport const COMPACT_DAYS = 7;\n`);
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
      await page.locator(".details section.files").nth(1).locator(".file", { hasText: "store.ts" }).click();
      const view = page.locator(".diff-view");
      const code = (sign, text) => view.locator(`.diff-row.${sign} .diff-text`, { hasText: text });
      const toast = (text) => page.locator(".toast", { hasText: text });
      /** Drags over the code, from the start of one line to the end of another. */
      const drag = async (from, to) => {
        const [start, end] = [await from.locator("[data-at]").first().boundingBox(), await to.locator("[data-at]").last().boundingBox()];
        await point(page, { x: start.x + 1, y: start.y + start.height / 2 }, { pace: BRISK });
        await pause(page, 200);
        await page.mouse.down();
        await point(page, { x: end.x + end.width - 1, y: end.y + end.height / 2 }, { pace: 8 });
        await page.mouse.up();
        await view.locator(".line-bar").waitFor({ timeout: 5000 });
      };
      await code("removed", "VERSION = 2").waitFor({ timeout: 10_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 84, width: 960, height: 600 },
        async () => {
          await pause(page, 700);
          await drag(code("removed", "VERSION = 2"), code("added", "VERSION = 3"));
          await pause(page, 1100);
          await pressKey(page, pause, "s");
          await toast("Staged 2 lines").waitFor({ timeout: 10_000 });
          await pause(page, 1700);
          await drag(code("added", "compacted"), code("added", "COMPACT_DAYS"));
          await pause(page, 900);
          await pressKey(page, pause, "r");
          await toast("Discarded 2 lines").waitFor({ timeout: 10_000 });
          await pause(page, 1100);
          await press(page, point, pause, page.locator(".toast").getByRole("button", { name: "Undo" }), 0);
          await toast("Put the discarded lines back").waitFor({ timeout: 10_000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 1300);
        },
        // What was staged stays staged: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
      execFileSync("git", ["-C", demos.notebook, "reset", "-q", "--", "src/store.ts"]);
      writeFileSync(store, before);
    }
  },

  /**
   * Six files a tool touched, selected with a click and a Shift-click, one of them taken out
   * with Ctrl, and the rest discarded with R, then put back with Undo.
   */
  async "select-several-files"({ open, point, pause, demos, record }) {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, "-c", "user.name=Maya Chen", "-c", "user.email=maya@example.com", ...args], { encoding: "utf8" }).trim();
    // The demo's own changes are put aside, without a stash in the graph.
    git("stash", "push", "--quiet", "--include-untracked");
    const aside = git("rev-parse", "stash@{0}");
    git("stash", "drop", "--quiet");
    const touched = ["docs/sync.md", "src/sync/client.ts", "src/sync/conflicts.ts", "src/sync/deletes.ts", "src/sync/retry.ts", "src/ui/filter.tsx", "src/ui/note.tsx"];
    for (const path of touched) writeFileSync(join(demos.notebook, path), readFileSync(join(demos.notebook, path), "utf8").replace(/\n+$/, "\n\n"));
    const page = await open(demos.notebook, { ...TALLER, storage: { ...TALLER.storage, "tributary.files.layout": "list" } });
    try {
      await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
      const file = (name) => page.locator(".details .file", { hasText: name });
      const bar = page.locator(".files-bar");
      await file("client.ts").waitFor({ timeout: 10_000 });
      await page.waitForTimeout(900);
      await rest(page, TALLER_CORNER);
      await record(
        page,
        { x: 0, y: 84, width: 1200, height: 750 },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, file("client.ts"), 700);
          await clickWith(page, point, pause, "Shift", file("note.tsx"), 1100);
          await bar.waitFor({ timeout: 5000 });
          await clickWith(page, point, pause, "Control", file("deletes.ts"), 1100);
          await pressKey(page, pause, "r");
          await page.locator(".toast", { hasText: "5 files" }).waitFor({ timeout: 10_000 });
          await pause(page, 1500);
          await press(page, point, pause, page.locator(".toast").getByRole("button", { name: "Undo" }), 0);
          await file("client.ts").waitFor({ timeout: 10_000 });
          await point(page, TALLER_CORNER, { pace: BRISK });
          await pause(page, 1100);
          await page.locator(".toast").evaluate((toast) => toast.click());
          await pause(page, 700);
        },
      );
    } finally {
      await page.close();
      git("checkout", "--quiet", "--", ".");
      git("stash", "apply", "--quiet", "--index", aside);
    }
  },

  /** Two commits compared: the files that differ as a list, then in their folders, one of them folded, and as a list again. */
  async "comparison-as-a-tree"({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, { ...WINDOW, storage: { ...WINDOW.storage, "tributary.files.layout": "list" } });
    try {
      const rows = page.locator(".commit-row");
      await rows.nth(3).click();
      await rows.nth(12).click({ modifiers: ["ControlOrMeta"] });
      await page.getByRole("button", { name: "Compare these two" }).click();
      const panel = page.locator(".compare-panel");
      await panel.locator(".file").first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(page, { x: 0, y: 84, width: 960, height: 600 }, async () => {
        await pause(page, 1000);
        await press(page, point, pause, panel.getByRole("button", { name: "Tree" }), 1300);
        const folder = panel.locator(".tree-folder, .folder-row, [aria-expanded]").last();
        await press(page, point, pause, folder, 1000);
        await press(page, point, pause, folder, 1000);
        await press(page, point, pause, panel.getByRole("button", { name: "List" }), 500);
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 1000);
      });
    } finally {
      await page.close();
    }
  },
};
