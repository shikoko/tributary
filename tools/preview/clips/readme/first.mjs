// The README's first recordings (clips/readme.mjs), in the order they're recorded: the graph,
// art and models, checks, pull requests, team activity, what makes a repository big, local
// history, shelves and forks.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { demoForks } from "../../demo.mjs";
import { beside, WINDOW, CORNER, glide, tap, drag, type, park, around, menu, closeDetails, row, ROSA, git, requests } from "./common.mjs";

export default {
  /**
   * The graph: feature/export's label dragged onto main's, merged from the menu that opens,
   * and the merge undone from its message.
   */
  async graph({ open, demos, record }) {
    // Without the demo's uncommitted changes, which the merge would ask to stash first.
    git(demos.notebook, ["stash", "push", "-q", "--include-untracked", "--message", "Sidebar tweaks for later"]);
    const page = await open(demos.notebook, WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    // feature/export's commit chosen first, so the details don't change when its label is picked up.
    await row(page, "Export a whole notebook as a zip").click();
    await page.waitForTimeout(600);
    const toolbar = await page.locator(".toolbar").boundingBox();
    const top = Math.round(toolbar.y + toolbar.height);
    // Down to the status bar, which isn't what this is about.
    const status = await page.locator(".status-bar").boundingBox();
    const region = { x: 0, y: top, width: WINDOW.width, height: Math.floor(status.y) - top };
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(500);
        await glide(page, page.locator('.commit-row .ref-pill[data-drop-branch="feature/export"]').first(), { ms: 420 });
        await drag(page, page.locator('.commit-row .ref-pill[data-drop-branch="main"]').first(), 650);
        await page.waitForTimeout(500);
        await tap(page, page.locator(".menu-item", { hasText: /^Merge feature\/export into main/ }).first());
        // Off the rows on the way, where a commit's preview would pop up.
        await glide(page, { x: WINDOW.width - 40, y: page.pointerAt.y }, { ms: 250 });
        await page.locator(".toast", { hasText: "Merged" }).waitFor({ timeout: 15_000 });
        await page.waitForTimeout(1300);
        await tap(page, page.locator(".toast").getByRole("button", { name: "Undo" }));
        await page.locator(".toast", { hasText: "Reset main" }).waitFor({ timeout: 15_000 });
        await page.waitForTimeout(1300);
        await glide(page, CORNER, { ms: 300 });
      },
      beside({ fadeBack: true }),
    );
    await page.close();
    git(demos.notebook, ["stash", "pop", "-q"]);
  },

  /** A Photoshop texture's changes: swiped across, faded over, and its changed pixels lit up. */
  async art({ open, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await row(page, "Sign: paint a mug of ale next to the mark").click();
    await page.locator(".details .file", { hasText: "TavernSign.psd" }).click();
    const modes = page.locator(".diff-image-modes");
    await modes.waitFor({ timeout: 15_000 });
    await modes.getByRole("button", { name: "Swipe" }).click();
    await page.waitForTimeout(800);
    const region = await around(page, page.locator(".diff-view"));
    const picture = await page.locator(".diff-view img").last().boundingBox();
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(400);
        const y = picture.y + picture.height / 2;
        await glide(page, { x: picture.x + picture.width * 0.5, y }, { ms: 380 });
        await drag(page, { x: picture.x + picture.width * 0.15, y }, 450);
        await drag(page, { x: picture.x + picture.width * 0.85, y }, 700);
        await page.waitForTimeout(300);
        await tap(page, modes.getByRole("button", { name: "Onion skin" }), 400);
        const slider = page.locator(".diff-view input[type=range]").first();
        if (await slider.count()) {
          const range = await slider.boundingBox();
          const sy = range.y + range.height / 2;
          await glide(page, { x: range.x + range.width / 2, y: sy });
          await drag(page, { x: range.x + 4, y: sy }, 350);
          await drag(page, { x: range.x + range.width - 4, y: sy }, 550);
        }
        await tap(page, modes.getByRole("button", { name: "Changed pixels" }), 1600);
        await tap(page, modes.getByRole("button", { name: "Swipe" }), 300);
        await glide(page, CORNER, { ms: 300 });
      },
      beside(),
    );
    await page.close();
  },

  /** A 3D model before and after, turned in both views at once. */
  async models({ open, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await row(page, "A slower door with a longer creak").click();
    await page.locator(".details .file", { hasText: "Stool.glb" }).click();
    await page.locator(".diff-model-facts").waitFor({ timeout: 20_000 });
    await page.waitForTimeout(1200);
    const region = await around(page, page.locator(".diff-model"));
    const canvas = await page.locator(".diff-model-canvas").first().boundingBox();
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(300);
        const mid = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
        await glide(page, mid, { ms: 350 });
        await drag(page, { x: mid.x + canvas.width * 0.4, y: mid.y - 25 }, 900);
        await drag(page, { x: mid.x - canvas.width * 0.15, y: mid.y + 15 }, 900);
        await page.waitForTimeout(500);
        await glide(page, CORNER, { ms: 300 });
      },
      beside({ fadeBack: true }),
    );
    await page.close();
  },

  /** A pull request's checks: each one in the spotlight, its wave lit, as its row is pointed at. */
  async checks({ open, demos, record }) {
    const page = await open(demos.studio, { ...WINDOW, fakes: requests() });
    await closeDetails(page);
    await page.locator(".sidebar-item", { hasText: "Make the door creak" }).first().click({ timeout: 3000 }).catch(async () => {
      await page.locator(".pr-badge", { hasText: "#14" }).first().click();
    });
    const card = page.locator(".request-status");
    await card.locator(".tributaries").waitFor({ timeout: 10_000 });
    await card.evaluate((status) => status.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(2500);
    const region = await around(page, card, 8, { maxHeight: 470 });
    await park(page);
    const rows = card.locator(".request-check");
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(300);
        for (const n of [1, 0, 3, 4]) {
          if ((await rows.count()) <= n) continue;
          await glide(page, rows.nth(n), { ms: 260, dx: -60 });
          await page.waitForTimeout(800);
        }
        await glide(page, CORNER, { ms: 300 });
        await page.waitForTimeout(400);
      },
      beside(),
    );
    await page.close();
  },

  /** A pull request on Codeberg: its reviews and checks, and merged with Codeberg's own merge. */
  async requests({ open, demos, record }) {
    const page = await open(demos.studio, { ...WINDOW, fakes: requests("forgejo") });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await closeDetails(page);
    await page.locator(".commit-list .pr-badge", { hasText: "#12" }).first().click();
    const view = page.locator(".request-view");
    await view.locator(".request-checks-head .site-chip", { hasText: "Codeberg" }).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(800);
    const toolbar = await page.locator(".toolbar").boundingBox();
    const top = Math.round(toolbar.y + toolbar.height);
    const region = { x: 0, y: top, width: WINDOW.width, height: WINDOW.height - top };
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(500);
        await glide(page, view.locator(".request-checks-head .site-chip"), { ms: 380 });
        await page.waitForTimeout(700);
        await tap(page, view.locator(".request-status button", { hasText: "Merge…" }), 700);
        const dialog = page.locator(".dialog", { hasText: "Merge pull request #12?" });
        await tap(page, dialog.locator("button.primary-button"));
        await page.locator(".toast", { hasText: "Merged #12" }).waitFor({ timeout: 5000 });
        await page.waitForTimeout(1500);
        await glide(page, CORNER, { ms: 300 });
      },
      beside({ fadeBack: true }),
    );
    await page.close();
  },

  /** Team activity, over the last week and then the last month. */
  async team({ open, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await closeDetails(page);
    await menu(page, "View", "Team Activity");
    const view = page.locator(".team-view");
    await view.locator(".team-person-card").first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(1200);
    const region = await around(page, view, 0, { maxHeight: 560 });
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(500);
        await tap(page, view.getByRole("button", { name: "30 days" }).first(), 1800);
        await tap(page, view.getByRole("button", { name: "7 days" }).first(), 1300);
        await glide(page, CORNER, { ms: 300 });
      },
      beside(),
    );
    await page.close();
  },

  /** What makes the studio big: its biggest files in all of the history, each named where it's pointed at. */
  async "what-makes-it-big"({ open, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await menu(page, "Repository", "What Makes It Big", "Tools");
    const map = page.locator(".big-window .big");
    await map.waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1000);
    const region = await around(page, page.locator(".big-window"), 0);
    const box = await map.boundingBox();
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(300);
        for (const [x, y] of [[0.3, 0.35], [0.55, 0.3], [0.62, 0.7], [0.88, 0.4]]) {
          await glide(page, { x: box.x + box.width * x, y: box.y + box.height * y }, { ms: 280 });
          await page.waitForTimeout(800);
        }
        await glide(page, CORNER, { ms: 300 });
      },
      beside(),
    );
    await page.close();
  },

  /** Local history: the snapshots of the studio's uncommitted work, an hour apart. */
  async "local-history"({ open, demos, record }) {
    const folder = demos.studio;
    const page = await open(folder, WINDOW);
    const keep = async (minutesAgo) => {
      const taken = await page.evaluate((path) => window.__TAURI_INTERNALS__.invoke("take_snapshot", { path, maxBytes: 50_000_000, keepDays: 7 }), folder);
      const time = Date.now() - minutesAgo * 60_000;
      git(folder, ["update-ref", `refs/tributary/snapshots/${time}`, taken.id]);
      git(folder, ["update-ref", "-d", taken.reference]);
    };
    const ini = join(folder, "Config", "DefaultGame.ini");
    const before = readFileSync(ini, "utf8");
    writeFileSync(ini, "[/Script/Feast]\nFireplace=Stone\n");
    await keep(70);
    writeFileSync(ini, "[/Script/Feast]\nFireplace=Brick\n");
    await keep(40);
    writeFileSync(ini, before);
    await keep(10);
    await menu(page, "Repository", "Local History");
    const dialog = page.locator(".local-history-dialog");
    await dialog.locator(".history-time").nth(2).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(600);
    const region = await around(page, dialog, 10);
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(400);
        for (const n of [1, 2, 0]) await tap(page, dialog.locator(".history-time").nth(n), 1000);
        await glide(page, CORNER, { ms: 300 });
      },
      beside(),
    );
    await page.close();
  },

  /** Shelves: your changes shelved with a note, beside a teammate's shelf, opened to its files. */
  async shelves({ open, demos, record }) {
    const folder = demos.studio;
    const clone = join(folder, "..", `clone-shelf-${Date.now()}`);
    execFileSync("git", ["clone", "-q", git(folder, ["remote", "get-url", "origin"]), clone], { env: ROSA });
    writeFileSync(join(clone, "Config", "DefaultGame.ini"), "[/Script/Feast]\nSignStyle=Dark\n");
    git(clone, ["commit", "-q", "-am", "Tavern sign, darker wood: for Maya to look at\n\nShelved-From: art/tavern-sign"], ROSA);
    git(clone, ["push", "-q", "--no-verify", "origin", `HEAD:refs/tributary/shelves/rosa-bell-${Date.now()}`], ROSA);
    const page = await open(folder, WINDOW);
    await menu(page, "Repository", "Shelves");
    const dialog = page.locator(".shelves-dialog");
    await dialog.locator(".shelf", { hasText: "Tavern sign" }).waitFor({ timeout: 20_000 });
    await page.waitForTimeout(600);
    const region = await around(page, dialog, 10);
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(300);
        await tap(page, dialog.getByLabel("What the shelf is for"), 100);
        await type(page, "Barber's new outfit, for the art review");
        await page.waitForTimeout(400);
        await tap(page, dialog.locator(".shelf", { hasText: "Tavern sign" }).locator(".shelf-files-toggle"), 1600);
        await glide(page, CORNER, { ms: 300 });
      },
      beside({ fadeBack: true }),
    );
    await page.close();
  },

  /** Your forks on GitHub: one opened to its original's new commits, and synced. */
  async forks({ open, demos, record }) {
    const page = await open(demos.notebook, {
      ...WINDOW,
      fakes: { github: { account: { login: "maya-chen", name: "Maya Chen" }, forks: demoForks() } },
      storage: { ...WINDOW.storage, "tributary.forks.shown": true, "tributary.forks.auto": ["maya-chen/tavern-assets"], "tributary.forks.run": { time: Date.now(), results: [] } },
    });
    const button = page.locator(".toolbar").getByRole("button", { name: "Your forks", exact: true });
    await button.waitFor({ timeout: 15_000 });
    await button.click();
    const view = page.locator(".forks-view");
    const fonts = view.getByRole("listitem", { name: "maya-chen/pixel-fonts" });
    await fonts.locator(".forks-bars").waitFor({ timeout: 10_000 });
    await page.waitForTimeout(900);
    const region = await around(page, view, 0, { maxHeight: 520 });
    await park(page);
    await record(
      page,
      region,
      async () => {
        await page.waitForTimeout(400);
        await tap(page, fonts.locator(".forks-name"), 1300, { ms: 380 });
        await tap(page, view.getByRole("button", { name: "Sync maya-chen/pixel-fonts" }));
        await fonts.locator(".forks-note.good").waitFor({ timeout: 10_000 });
        await page.waitForTimeout(1400);
        await glide(page, CORNER, { ms: 300 });
      },
      beside({ fadeBack: true }),
    );
    await page.close();
  },
};
