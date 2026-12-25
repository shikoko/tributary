// What's new in 0.28.0, for What's New and the release page (see clips.mjs).
import { execFileSync } from "node:child_process";
import { mkdirSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BRISK, press, rest } from "./v0.27.0/common.mjs";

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
};
