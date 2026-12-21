// The README's later recordings (clips/readme.mjs), after the first ones: release notes' scenes
// recorded again (custom commands, identities, languages, moving a branch, picking commits for
// a release, passwords), WSL, conflicts, the simple view and project setup.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import release024 from "../v0.24.0.mjs";
import release025 from "../v0.25.0.mjs";
import release026 from "../v0.26.0.mjs";
import { beside, WINDOW, CORNER, glide, tap, type, park, around, menu, row, ROSA, PRIYA, git, teammate, NEAR, again } from "./common.mjs";

export default {
  /** Custom commands: Deploy to staging, from a branch's menu, asked first, and what it prints (not the details panel beside them). */
  "custom-commands": again(release026["custom-commands"], { window: NEAR, region: { x: 0, y: 0, width: 760, height: NEAR.height } }),

  /** Identities: the notebook changed from Personal to Work in the status bar, and Work in Settings. */
  identities: again(release024.identities, { window: { width: 1120, height: 700 } }),

  /** Languages: Chinese chosen on the start screen, a repository opened in it, and Simple mode. */
  languages: again(release024.languages, { window: NEAR }),

  /** Moving a branch: testing's label dragged onto another commit, moved and pushed from the menu. */
  "move-a-branch": again(release026["move-a-branch"]),

  /** Picking for a release: what develop has and main doesn't, searched by ticket IDs, cherry-picked. */
  "pick-for-a-release": again(release026["pick-for-a-release"], { window: NEAR }),

  /**
   * The notebook as if it were inside WSL, in Ubuntu (the status bar names it and the folder as
   * it's known there): Fetch brings in a branch Priya pushed to origin.
   */
  async wsl({ open, demos, record }) {
    const folder = demos.notebook;
    const branch = "feature/print-view";
    teammate(folder, PRIYA, "Add a print view for notebooks", { "src/print/view.ts": "export const PRINT = true;\n" }, branch);
    // Roomy enough for the details, which a fetch brings back anyway (it selects main again).
    const window = { width: 1120, height: 700 };
    const page = await open(folder, {
      ...window,
      storage: { "tributary.sidebar.open": false },
      fakes: { wsl: { distro: "Ubuntu", path: "/home/sam/notebook", git: "2.43.0" } },
    });
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const chip = page.locator(".wsl-chip");
      await chip.waitFor({ timeout: 15_000 });
      // The toolbar's first remote button; this narrow, it shows no word.
      const fetch = page.locator('.toolbar-actions [data-tour="remote"]').first();
      await page.waitForTimeout(900);
      const corner = { x: window.width - 1, y: window.height - 1 };
      page.pointerAt = { ...corner };
      await page.mouse.move(corner.x, corner.y);
      await record(
        page,
        { x: 0, y: 0, ...window },
        async () => {
          await page.waitForTimeout(600);
          await glide(page, chip, { ms: 420 });
          await page.waitForTimeout(1300);
          await tap(page, fetch);
          await row(page, "Add a print view for notebooks").waitFor({ timeout: 15_000 });
          await page.waitForTimeout(500);
          await glide(page, row(page, "Add a print view for notebooks"), { ms: 380, dx: -120 });
          await page.waitForTimeout(1800);
          await glide(page, corner, { ms: 300 });
          await page.waitForTimeout(500);
        },
        beside(),
      );
    } finally {
      await page.close();
      // As it was: no print view branch, here or on origin.
      git(folder, ["push", "-q", "origin", "--delete", branch]);
      git(folder, ["update-ref", "-d", `refs/remotes/origin/${branch}`]);
    }
  },

  /** Passwords: Fetch asks for an SSH key's passphrase in a small window, and goes through. */
  passwords: again(release025["ask-for-a-passphrase"], {
    window: { width: 1280, height: 640 },
    region: { x: 0, y: 0, width: 900, height: 640 },
  }),

  /** A merge conflict in store.ts, resolved here with both sides, mine first. */
  async conflicts({ open, demos, record }) {
    const folder = demos.notebook;
    const store = join(folder, "src", "store.ts");
    const before = readFileSync(store, "utf8");
    git(folder, ["stash", "push", "-q", "--include-untracked"]);
    git(folder, ["switch", "-q", "-c", "feature/storage-v4"], PRIYA);
    writeFileSync(store, before.replace("const VERSION = 2;", "const VERSION = 4;").replace("const PAGE_SIZE = 200;", "const PAGE_SIZE = 250;"));
    git(folder, ["commit", "-q", "-am", "Move notes to storage version 4"], PRIYA);
    git(folder, ["switch", "-q", "main"]);
    writeFileSync(store, before.replace("const VERSION = 2;", "const VERSION = 3;").replace("const PAGE_SIZE = 200;", "const PAGE_SIZE = 500;"));
    git(folder, ["commit", "-q", "-am", "Load more notes at once"]);
    try {
      git(folder, ["merge", "feature/storage-v4"]);
    } catch {
      // It stops with the conflict, as it should.
    }
    const page = await open(folder, WINDOW);
    await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
    await page.locator(".details .conflicts .file", { hasText: "store.ts" }).click();
    const card = page.locator(".conflict-card").first();
    await card.waitFor({ timeout: 10_000 });
    await page.waitForTimeout(600);
    const region = await around(page, page.locator(".diff-view"), 0, { maxHeight: 420 });
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(400);
        await glide(page, card.getByRole("button", { name: "Mine", exact: true }), { ms: 380 });
        await page.waitForTimeout(350);
        await glide(page, card.getByRole("button", { name: "Theirs", exact: true }), { ms: 220 });
        await page.waitForTimeout(350);
        await tap(page, card.getByRole("button", { name: "Mine, then theirs" }), 1700, { ms: 220 });
        await glide(page, CORNER, { ms: 300 });
      },
      beside({ fadeBack: true }),
    );
    await page.close();
  },

  /**
   * Simple mode: a teammate's work waiting, Get latest, and your changes submitted with a
   * message. Submit pushes, so the recording fades back to how it started.
   */
  async simple({ open, demos, record }) {
    const folder = demos.studio;
    teammate(folder, ROSA, "Hang a lantern by the door", { "Content/Props/Lantern.txt": "Brass, by the door\n" });
    const page = await open(folder, { ...WINDOW, storage: { "tributary.view.simple": true } });
    await page.getByRole("button", { name: "Check now" }).click();
    await page.locator(".simple-status", { hasText: "update" }).waitFor({ timeout: 20_000 });
    await page.locator(".toast").waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(500);
    const region = await around(page, page.locator(".simple-columns"), 12);
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(400);
        await tap(page, page.locator(".simple-get"), 0, { ms: 420 });
        await page.locator(".simple-status", { hasText: "Up to date" }).waitFor({ timeout: 20_000 }).catch(() => {});
        await page.waitForTimeout(700);
        await tap(page, page.getByLabel("What you changed"), 100);
        await type(page, "New barber outfit and the intro cut");
        await page.waitForTimeout(300);
        await tap(page, page.locator(".simple-submit button").last());
        await page.locator(".toast", { hasText: "Pushed" }).waitFor({ timeout: 30_000 });
        await page.waitForTimeout(1300);
        await glide(page, CORNER, { ms: 300 });
      },
      beside({ fadeBack: true }),
    );
    await page.close();
  },
  /** The project setup check on the studio: what it found, with a fix for each, pointed at in turn. */
  async "project-setup"({ open, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await menu(page, "Repository", "Check Project Setup", "Tools");
    const items = page.locator(".setup-item");
    await items.first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(600);
    const dialog = page.locator(".dialog", { has: items.first() });
    const region = await around(page, dialog, 10);
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(400);
        for (let n = 0; n < Math.min(3, await items.count()); n++) {
          await glide(page, items.nth(n).getByRole("button").first(), { ms: 300 });
          await page.waitForTimeout(900);
        }
        await glide(page, dialog.getByRole("button", { name: /^Fix all/ }), { ms: 300 });
        await page.waitForTimeout(900);
        await glide(page, CORNER, { ms: 300 });
      },
      beside(),
    );
    await page.close();
  },
};
