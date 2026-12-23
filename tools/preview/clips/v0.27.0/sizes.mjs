// 0.27.0's scene of the changed files' sizes (see clips/v0.27.0.mjs).
import { execFileSync } from "node:child_process";
import { mkdirSync, truncateSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BRISK, press, rest } from "./common.mjs";

const KB = 1000;
const MB = 1_000_000;

/** The details panel, wide enough for the picture. */
const WINDOW = { width: 1200, height: 1000, storage: { "tributary.sidebar.open": false, "tributary.details.width": 704, "tributary.files.layout": "list" } };

/** What the harbour's files are before the night, and after it: null for one that isn't there. */
const FILES = {
  "Content/Cinematics/HarbourIntro.mp4": [null, 212 * MB],
  "Content/Maps/Harbour.umap": [1200 * KB, 2700 * KB],
  "Content/Textures/T_Harbour_Planks.uasset": [null, 22_400 * KB],
  "Content/Textures/T_Harbour_Water.uasset": [21_300 * KB, 5600 * KB],
  "Content/Textures/T_OldDock.uasset": [8200 * KB, null],
  "Source/Feast/HarbourTides.cpp": [4100, 5300],
};

export default {
  /** A commit's files with their sizes, as a list, then in their folders, one of them folded, and as a list again. */
  async "file-sizes"({ open, point, pause, demos, record }) {
    const git = (...args) => execFileSync("git", ["-C", demos.studio, "-c", "user.name=Maya Chen", "-c", "user.email=maya@example.com", ...args], { encoding: "utf8" }).trim();
    const start = git("rev-parse", "HEAD");
    // The demo's own changes are put aside, without a stash in the graph.
    git("stash", "push", "--quiet", "--include-untracked");
    const aside = git("rev-parse", "stash@{0}");
    git("stash", "drop", "--quiet");
    /** Each file as it was before (0) or after (1), its own content at the start of it. */
    const write = (which) => {
      for (const [path, sizes] of Object.entries(FILES)) {
        const file = join(demos.studio, path);
        if (sizes[which] === null) {
          if (sizes[1 - which] !== null && which === 1) unlinkSync(file);
          continue;
        }
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, `${path}\n${which}\n`.repeat(20));
        truncateSync(file, sizes[which]);
      }
    };
    const commit = (message) => {
      git("add", "--all");
      git("commit", "--quiet", "-m", message);
    };
    writeFileSync(join(demos.studio, ".gitattributes"), "*.uasset filter=lfs diff=lfs merge=lfs -text lockable\n*.umap filter=lfs diff=lfs merge=lfs -text lockable\n");
    write(0);
    commit("Block out the harbour");
    write(1);
    commit("Light the harbour at night");
    const page = await open(demos.studio, WINDOW);
    try {
      await page.locator(".commit-row", { hasText: "Light the harbour at night" }).first().click();
      const files = page.locator(".details .files");
      await files.locator(".file-size").first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(900);
      const box = await files.boundingBox();
      const region = { x: WINDOW.width - 704, y: Math.round(box.y) - 12, width: 704, height: 440 };
      const corner = { x: WINDOW.width - 1, y: region.y + region.height + 40 };
      await rest(page, corner);
      await record(page, region, async () => {
        await pause(page, 2200);
        await press(page, point, pause, files.getByRole("button", { name: "Tree", exact: true }), 2200);
        const textures = files.locator(".file-folder-toggle", { hasText: "Textures" });
        await press(page, point, pause, textures, 1300);
        await press(page, point, pause, textures, 1100);
        await press(page, point, pause, files.getByRole("button", { name: "List", exact: true }), 400);
        await point(page, corner, { pace: BRISK });
        await pause(page, 900);
      });
    } finally {
      await page.close();
      git("reset", "--quiet", "--hard", start);
      git("stash", "apply", "--quiet", "--index", aside);
    }
  },
};
