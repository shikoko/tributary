// What's new in 0.28.0, for What's New and the release page (see clips.mjs).
import { execFileSync } from "node:child_process";
import { mkdirSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { addBranchesOnOrigin, addOlderHistory, BRANCHES_ON_ORIGIN, OLDER_BRANCH } from "../demo/older.mjs";
import { addParallelBranches, PARALLEL_BRANCHES } from "../demo/parallel.mjs";
import { BRISK, press, rest, showKey } from "./v0.27.0/common.mjs";
import gitea from "./v0.28.0/gitea.mjs";

const KB = 1000;
const MB = 1_000_000;

/** The details panel, wide enough for the picture. */
const PANEL = 704;
const WINDOW = { width: 1200, height: 1000, storage: { "tributary.sidebar.open": false, "tributary.details.width": PANEL, "tributary.files.layout": "list" } };

/** An evening's work on the harbour: how big each file is, and how many minutes ago it changed. */
const FILES = {
  "Content/Audio/A_Gulls.wav": [2200 * KB, 95],
  "Content/Audio/A_Harbour_Ambience.wav": [38_400 * KB, 88],
  "Content/Audio/A_RopeCreak.wav": [640 * KB, 101],
  "Content/Cinematics/HarbourIntro.mp4": [212 * MB, 31],
  "Content/Maps/Harbour.umap": [2700 * KB, 3],
  "Content/Materials/MI_Harbour_Rust.uasset": [25 * KB, 58],
  "Content/Materials/MI_Harbour_Wet.uasset": [26 * KB, 54],
  "Content/Meshes/SM_Harbour_Crane.uasset": [3300 * KB, 74],
  "Content/Meshes/SM_Harbour_Lantern.uasset": [88 * KB, 12],
  "Content/Meshes/SM_Harbour_Pier.uasset": [3600 * KB, 67],
  "Content/Textures/T_Harbour_Planks.uasset": [22_400 * KB, 45],
  "Content/Textures/T_Harbour_Water.uasset": [5600 * KB, 49],
  "Source/Feast/HarbourTides.cpp": [5300, 7],
};

export default {
  ...gitea,

  /** Your changes by path, then the biggest first, then the ones changed last first, and by path again. */
  async "sort-files"({ open, point, pause, demos, record }) {
    const git = (...args) => execFileSync("git", ["-C", demos.studio, "-c", "user.name=Maya Chen", "-c", "user.email=maya@example.com", ...args], { encoding: "utf8" }).trim();
    const start = git("rev-parse", "HEAD");
    // The demo's own changes are put aside, without a stash in the graph.
    git("stash", "push", "--quiet", "--include-untracked");
    const aside = git("rev-parse", "stash@{0}");
    git("stash", "drop", "--quiet");
    // Nothing is lockable and everything big is in Git LFS, so there are no notices over the list.
    writeFileSync(join(demos.studio, ".gitattributes"), ["uasset", "umap", "wav", "mp4"].map((type) => `*.${type} filter=lfs diff=lfs merge=lfs -text\n`).join(""));
    git("commit", "--quiet", "--all", "-m", "Keep sounds and videos in Git LFS");
    const now = Date.now() / 1000;
    for (const [path, [bytes, minutes]] of Object.entries(FILES)) {
      const file = join(demos.studio, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${path}\n`);
      truncateSync(file, bytes);
      utimesSync(file, now - minutes * 60, now - minutes * 60);
    }
    const page = await open(demos.studio, WINDOW);
    try {
      await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
      const panel = page.locator(".details");
      await panel.locator(".file-size").first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(900);
      const box = await panel.locator(".file-filter").boundingBox();
      const region = { x: WINDOW.width - PANEL, y: Math.round(box.y) - 9, width: PANEL, height: 440 };
      const corner = { x: WINDOW.width - 1, y: region.y + region.height + 40 };
      const sort = async (name, ms) => {
        await press(page, point, pause, panel.locator(".file-sort"), 500);
        await press(page, point, pause, page.getByRole("menuitemcheckbox", { name, exact: true }), 300);
        await point(page, { x: region.x + 330, y: region.y + 70 }, { pace: BRISK });
        await pause(page, ms);
      };
      await rest(page, corner);
      await record(page, region, async () => {
        await pause(page, 1300);
        await sort("Size", 1700);
        await sort("Last changed", 1900);
        await sort("Path", 300);
        await point(page, corner, { pace: BRISK });
        await pause(page, 900);
      });
    } finally {
      await page.close();
      git("clean", "--quiet", "-fd");
      git("reset", "--quiet", "--hard", start);
      git("stash", "apply", "--quiet", "--index", aside);
    }
  },

  /**
   * Twenty branches side by side, more than the graph has room for: along to the last of them with
   * Shift and the wheel, back with the scrollbar, then to a commit's branch by picking it.
   */
  async "scroll-sideways"({ open, point, pause, demos, record }) {
    addParallelBranches(demos.notebook);
    // No notice about the submodule over the list, nor cards over the commits the pointer passes.
    execFileSync("git", ["-C", demos.notebook, "-c", "protocol.file.allow=always", "submodule", "update", "--quiet"]);
    // Fewer columns, for the labels and the messages to have room beside this many lanes.
    const shown = { author: false, date: true, sha: false, dateFormat: "relative", dateKind: "authored" };
    const storage = { "tributary.previews": false, "tributary.sidebar.open": false, "tributary.columns.shown": shown };
    const page = await open(demos.notebook, { width: 1240, height: 560, scrollbars: true, storage });
    try {
      const bar = page.locator(".graph-scrollbar");
      const summary = (text) => page.locator(".commit-row", { hasText: text }).locator(".summary");
      await bar.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(900);
      const list = await page.locator(".list-body").boundingBox();
      const header = await page.locator(".list-header").boundingBox();
      // With the status bar, so the pointer is in it on the scrollbar, at the bottom of the list.
      const region = { x: Math.round(list.x), y: Math.round(header.y), width: Math.round(list.width), height: Math.round(560 - header.y) };
      // As far down as shows both commits it picks.
      await summary("Prepare the 0.3 release notes").evaluate((element) => element.closest(".commit-row").scrollIntoView({ block: "start" }));
      await page.locator(".list-scroller").evaluate((element) => element.scrollBy(0, -72));
      await page.waitForTimeout(1200);
      const track = await bar.boundingBox();
      const start = { x: track.x + track.width * 0.45, y: list.y + list.height * 0.45 };
      await rest(page, start);
      await record(page, region, async () => {
        await pause(page, 900);
        await showKey(page, "Shift", 1700);
        await pause(page, 350);
        await page.keyboard.down("Shift");
        for (let turn = 0; turn < 8; turn++) {
          await page.mouse.wheel(0, 90);
          await pause(page, 120);
        }
        await page.keyboard.up("Shift");
        await pause(page, 1100);
        // The scrollbar's thumb, at the end of its track, dragged back.
        await point(page, { x: track.x + track.width - 70, y: track.y + 6 }, { pace: BRISK });
        await pause(page, 250);
        await page.mouse.down();
        await point(page, { x: track.x + 50, y: track.y + 6 }, { pace: 16 });
        await page.mouse.up();
        await pause(page, 700);
        await press(page, point, pause, summary("High-contrast theme"), 1500);
        await press(page, point, pause, summary("Prepare the 0.3 release notes"), 1000);
        await point(page, start, { pace: BRISK });
        await pause(page, 500);
      }, { width: 900 });
    } finally {
      await page.close();
      execFileSync("git", ["-C", demos.notebook, "branch", "--quiet", "-D", ...PARALLEL_BRANCHES]);
    }
  },

  /**
   * The marks of branches that are only on origin, on the right of the strip beside the scrollbar:
   * one of your own pointed at, then one of those, which is clicked, and back up to the first.
   */
  async "remote-marks"({ open, point, pause, demos, record }) {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args]);
    addOlderHistory(demos.notebook, 150);
    addBranchesOnOrigin(demos.notebook);
    const window = { width: 900, height: 560 };
    const shown = { author: false, date: true, sha: false, dateFormat: "relative", dateKind: "authored" };
    const storage = { "tributary.previews": false, "tributary.sidebar.open": false, "tributary.columns.shown": shown };
    const page = await open(demos.notebook, { ...window, storage, scrollbars: true });
    try {
      await page.waitForTimeout(1200);
      const list = await page.locator(".list-body").boundingBox();
      const card = page.locator(".mark-card.shown");
      const middle = { x: list.x + list.width * 0.6, y: list.y + 200 };
      const [left, right] = [list.x + list.width - 9, list.x + list.width - 3];
      /** Where the mark whose card says `branch` is: the strip is pointed at from its top down. */
      const markOf = async (branch, x) => {
        for (let y = Math.round(list.y) + 2; y < list.y + list.height; y += 2) {
          await page.mouse.move(x, y);
          await page.waitForTimeout(110);
          if ((await card.locator(".mark-entry-name").first().textContent({ timeout: 50 }).catch(() => "")) === branch) return { x, y: y + 1 };
        }
        throw new Error(`no mark for ${branch}`);
      };
      const mine = await markOf(OLDER_BRANCH, left);
      const theirs = await markOf("origin/feature/tables", right);
      const region = { x: Math.round(list.x + list.width) - 540, y: Math.round(list.y), width: 560, height: 350 };
      await rest(page, middle);
      await record(page, region, async () => {
        await pause(page, 500);
        await point(page, mine, { pace: BRISK });
        await pause(page, 1300);
        await point(page, theirs, { pace: BRISK });
        await pause(page, 1100);
        await page.mouse.click(theirs.x, theirs.y);
        await pause(page, 1900);
        await point(page, middle, { pace: BRISK });
        await pause(page, 500);
      }, { fadeBack: true, width: 960 });
    } finally {
      await page.close();
      git("branch", "-D", OLDER_BRANCH);
      for (const branch of BRANCHES_ON_ORIGIN) git("update-ref", "-d", `refs/remotes/${branch}`);
    }
  },
};
