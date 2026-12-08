// The README's moving pictures (see clips.mjs): `npm run preview:clips -- readme` records them
// into docs/images/clips/. The demos are shared by the scenes, in this order: the ones that
// change a repository make their own changes and put them back, or come last.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { STUDIO_PULL_REQUEST_CONVERSATIONS, STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS } from "../demo.mjs";

/** Clicks what the pointer is on (with the right button, for its menu). */
const click = (page, button = "left") => page.mouse.click(page.pointerAt.x, page.pointerAt.y, { button });

/** Points at `target`, then clicks it, and waits `ms`. */
async function press(page, point, pause, target, ms, button) {
  await point(page, target);
  await pause(page, 250);
  await click(page, button);
  await pause(page, ms);
}

/** Types `text` a letter at a time, as a person would. */
const type = (page, text) => page.keyboard.type(text, { delay: 70 });

/** Drags from where the pointer is to `target`, slowly enough to follow. */
async function drag(page, pause, target, { steps = 30 } = {}) {
  const box = "x" in target && !("boundingBox" in target) ? { ...target, width: 0, height: 0 } : await target.boundingBox();
  const end = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const from = page.pointerAt;
  await page.mouse.down();
  await pause(page, 150);
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((end.x - from.x) * i) / steps, from.y + ((end.y - from.y) * i) / steps);
    await pause(page, 20);
  }
  page.pointerAt = end;
  await pause(page, 300);
  await page.mouse.up();
}

/** Opens a menu in the window's own menu bar, and an item in it (or in its `submenu`). */
async function menu(page, point, pause, name, item, submenu) {
  await press(page, point, pause, page.locator(".menu-bar-item", { hasText: name }), 400);
  if (submenu) {
    await point(page, page.locator(".menu-item", { hasText: submenu }));
    await pause(page, 500);
  }
  await press(page, point, pause, page.locator(".menu-item", { hasText: item }).last(), 0);
}

/** A row of the commit list, by its summary. */
const row = (page, summary) => page.locator(".commit-row", { hasText: summary }).first();

/** The window for the clips: 16 by 10, as What's New's are. */
const WINDOW = { width: 1280, height: 800 };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** The whole window. */
const WHOLE = { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height };

/** The changes of a file, beside the sidebar: 16 by 10. */
const DIFF = { x: 220, y: 90, width: 680, height: 425 };

/** How wide the table's pictures are: twice the width the README shows them at, about. */
const CELL = { width: 880 };

/** Someone on the team, as git's environment, so whoever records never shows. */
const as = (name, email) => ({ ...process.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email });
const MAYA = as("Maya Chen", "maya@example.com");
const ROSA = as("Rosa Bell", "rosa@example.com");
const PRIYA = as("Priya Nair", "priya@example.com");

/** git in a demo repository. */
const git = (repo, args, env = MAYA) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", env }).trim();

/** A teammate's commit, pushed to the repository's remote from a clone of it. */
function teammate(repo, env, message, files) {
  const clone = join(repo, "..", `clone-${Date.now()}`);
  execFileSync("git", ["clone", "-q", git(repo, ["remote", "get-url", "origin"]), clone], { env });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(clone, file)), { recursive: true });
    writeFileSync(join(clone, file), text);
  }
  git(clone, ["add", "-A"], env);
  git(clone, ["commit", "-q", "-m", message], env);
  git(clone, ["push", "-q", "--no-verify", "origin", "HEAD:main"], env);
}

/** The studio's pull requests, as GitHub has them. */
const REQUESTS = () => ({
  pullRequests: STUDIO_PULL_REQUESTS,
  pullRequestDetails: STUDIO_PULL_REQUEST_DETAILS,
  conversations: structuredClone(STUDIO_PULL_REQUEST_CONVERSATIONS),
});

export default {
  /**
   * The everyday: a commit chosen, one of its files' changes, and a branch dragged onto main
   * to merge it, then Undo, and back as it started.
   */
  async history({ open, point, pause, demos, record }) {
    // Without the demo's uncommitted changes, which the merge would ask to stash first.
    git(demos.notebook, ["stash", "push", "-q", "--include-untracked", "--message", "Sidebar tweaks for later"]);
    const page = await open(demos.notebook, WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pause(page, 800);
    const head = page.locator(".commit-row", { has: page.locator(".ref-pill.current") }).first();
    await record(page, WHOLE, async () => {
      await pause(page, 700);
      await press(page, point, pause, row(page, "Speed up opening large notebooks").locator(".cell.description"), 900);
      await press(page, point, pause, page.locator(".details .file", { hasText: "store.ts" }).first(), 2200);
      await page.keyboard.press("Escape");
      await pause(page, 600);
      // feature/export's label onto main's.
      const branch = page.locator('.commit-row .ref-pill[data-drop-branch="feature/export"]').first();
      await point(page, branch);
      await pause(page, 300);
      await drag(page, pause, page.locator('.commit-row .ref-pill[data-drop-branch="main"]').first());
      await pause(page, 700);
      await press(page, point, pause, page.locator(".menu-item", { hasText: /^Merge/ }).first(), 0);
      await page.locator(".toast").first().waitFor({ timeout: 15_000 });
      await pause(page, 1800);
      await press(page, point, pause, page.locator(".toast").getByRole("button", { name: "Undo" }), 0);
      await page.locator(".toast", { hasText: "Reset main" }).waitFor({ timeout: 15_000 });
      await pause(page, 1400);
      await press(page, point, pause, head.locator(".cell.description"), 300);
      await point(page, CORNER);
      await pause(page, 300);
    }, { fadeBack: true });
    await page.close();
    git(demos.notebook, ["stash", "pop", "-q"]);
  },

  /** A Photoshop texture's changes: swiped across, faded over, and its changed pixels lit up. */
  async "art-diff"({ open, point, pause, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await row(page, "Sign: paint a mug of ale next to the mark").click();
    const file = page.locator(".details .file", { hasText: "TavernSign.psd" });
    await file.click();
    const modes = page.locator(".diff-image-modes");
    await modes.waitFor({ timeout: 15_000 });
    await pause(page, 800);
    await record(
      page,
      DIFF,
      async () => {
        await pause(page, 900);
        await press(page, point, pause, modes.getByRole("button", { name: "Swipe" }), 500);
        const picture = page.locator(".diff-view .diff-images, .diff-view .diff-image-swipe, .diff-view img").first();
        const box = await picture.boundingBox();
        await point(page, { x: box.x + box.width * 0.2, y: box.y + box.height / 2 });
        await drag(page, pause, { x: box.x + box.width * 0.8, y: box.y + box.height / 2 }, { steps: 45 });
        await pause(page, 400);
        await press(page, point, pause, modes.getByRole("button", { name: "Onion skin" }), 700);
        const slider = page.locator(".diff-view input[type=range]").first();
        if (await slider.count()) {
          const range = await slider.boundingBox();
          await point(page, { x: range.x + range.width / 2, y: range.y + range.height / 2 });
          await drag(page, pause, { x: range.x + 4, y: range.y + range.height / 2 }, { steps: 25 });
          await drag(page, pause, { x: range.x + range.width - 4, y: range.y + range.height / 2 }, { steps: 35 });
        }
        await pause(page, 400);
        await press(page, point, pause, modes.getByRole("button", { name: "Changed pixels" }), 2200);
        await press(page, point, pause, modes.getByRole("button", { name: "Side by side" }), 600);
        await point(page, CORNER);
        await pause(page, 400);
      },
      CELL,
    );
    await page.close();
  },

  /** A 3D model before and after, turned in both views at once. */
  async models({ open, point, pause, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await row(page, "A slower door with a longer creak").click();
    await page.locator(".details .file", { hasText: "Stool.glb" }).click();
    await page.locator(".diff-model-facts").waitFor({ timeout: 20_000 });
    await pause(page, 1500);
    const canvas = page.locator(".diff-model-canvas").first();
    await record(
      page,
      DIFF,
      async () => {
        await pause(page, 700);
        const box = await canvas.boundingBox();
        const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await point(page, middle);
        await drag(page, pause, { x: middle.x + box.width * 0.35, y: middle.y - 20 }, { steps: 40 });
        await pause(page, 300);
        await drag(page, pause, { x: middle.x - box.width * 0.1, y: middle.y + 10 }, { steps: 40 });
        await pause(page, 600);
        await press(page, point, pause, page.locator(".details .file", { hasText: "DoorCreak.wav" }), 1800);
        await press(page, point, pause, page.locator(".details .file", { hasText: "Stool.glb" }), 1200);
        await point(page, CORNER);
        await pause(page, 300);
      },
      { ...CELL, fadeBack: true },
    );
    await page.close();
  },

  /** A pull request's checks flowing into the verdict, each one in the spotlight as it's pointed at. */
  async checks({ open, point, pause, demos, record }) {
    const page = await open(demos.studio, { ...WINDOW, fakes: REQUESTS() });
    await page.getByRole("button", { name: "Close details" }).click().catch(() => {});
    await pause(page, 600);
    const card = page.locator(".request-status");
    await record(
      page,
      WHOLE,
      async () => {
        await pause(page, 700);
        await press(page, point, pause, page.locator(".sidebar-item", { hasText: "Make the door creak" }).first(), 0);
        await card.locator(".tributaries").waitFor({ timeout: 10_000 });
        await card.evaluate((status) => status.scrollIntoView({ block: "start" }));
        await pause(page, 2600);
        const waves = await card.locator(".tributaries").boundingBox();
        for (const at of [0.2, 0.4, 0.6]) {
          await point(page, { x: waves.x + waves.width * 0.3, y: waves.y + waves.height * at });
          await pause(page, 900);
        }
        await point(page, { x: waves.x + waves.width * 0.3, y: waves.y - 30 });
        await page.keyboard.press("Escape");
        await pause(page, 600);
        await point(page, CORNER);
        await pause(page, 400);
      },
      { ...CELL, fadeBack: true },
    );
    await page.close();
  },

  /** Team activity: opened from the View menu, and each person's card. */
  async team({ open, point, pause, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await page.getByRole("button", { name: "Close details" }).click().catch(() => {});
    await pause(page, 600);
    const view = page.locator(".team-view");
    await record(
      page,
      WHOLE,
      async () => {
        await pause(page, 600);
        await menu(page, point, pause, "View", "Team Activity");
        await view.locator(".team-person-card").first().waitFor({ timeout: 15_000 });
        await pause(page, 1800);
        const cards = view.locator(".team-person-card");
        for (let i = 0; i < Math.min(3, await cards.count()); i++) {
          await point(page, cards.nth(i));
          await pause(page, 700);
        }
        await page.keyboard.press("Escape");
        await view.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
        await point(page, CORNER);
        await pause(page, 500);
      },
      CELL,
    );
    await page.close();
  },

  /** What makes the studio big: its biggest files, by kind and folder. */
  async "what-makes-it-big"({ open, point, pause, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await pause(page, 600);
    await record(
      page,
      WHOLE,
      async () => {
        await pause(page, 600);
        await menu(page, point, pause, "Repository", "What Makes It Big", "Tools");
        const big = page.locator(".big-window .big");
        await big.waitFor({ timeout: 30_000 });
        await pause(page, 1200);
        const box = await big.boundingBox();
        for (const [x, y] of [[0.2, 0.3], [0.55, 0.45], [0.8, 0.6]]) {
          await point(page, { x: box.x + box.width * x, y: box.y + box.height * y });
          await pause(page, 900);
        }
        await page.keyboard.press("Escape");
        await pause(page, 500);
        await point(page, CORNER);
        await pause(page, 400);
      },
      CELL,
    );
    await page.close();
  },

  /** The project setup check, with what it found and a fix for each. */
  async "project-setup"({ open, point, pause, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await pause(page, 600);
    await record(
      page,
      WHOLE,
      async () => {
        await pause(page, 600);
        await menu(page, point, pause, "Repository", "Check Project Setup", "Tools");
        const items = page.locator(".setup-item");
        await items.first().waitFor({ timeout: 15_000 });
        await pause(page, 1200);
        for (let i = 0; i < Math.min(3, await items.count()); i++) {
          await point(page, items.nth(i));
          await pause(page, 700);
        }
        await page.keyboard.press("Escape");
        await pause(page, 500);
        await point(page, CORNER);
        await pause(page, 400);
      },
      CELL,
    );
    await page.close();
  },

  /** A guided tour, a few stops along. */
  async tour({ open, point, pause, demos, record }) {
    const page = await open(demos.studio, WINDOW);
    await pause(page, 600);
    await record(
      page,
      WHOLE,
      async () => {
        await pause(page, 600);
        await menu(page, point, pause, "Help", "Tours");
        await press(page, point, pause, page.locator(".tours-dialog li", { hasText: "Getting started" }).getByRole("button"), 0);
        const card = page.locator(".tour-card");
        await card.waitFor({ timeout: 5000 });
        await pause(page, 1600);
        for (let i = 0; i < 4; i++) {
          const next = card.getByRole("button", { name: /Next/ });
          await press(page, point, pause, next, 1500);
        }
        await page.keyboard.press("Escape");
        await card.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
        await point(page, CORNER);
        await pause(page, 500);
      },
      CELL,
    );
    await page.close();
  },

  /** Local history: the snapshots of the studio's uncommitted work, and a file put back. */
  async "local-history"({ open, point, pause, demos, record }) {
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
    await pause(page, 600);
    const dialog = page.locator(".local-history-dialog");
    await record(
      page,
      WHOLE,
      async () => {
        await pause(page, 600);
        await menu(page, point, pause, "Repository", "Local History");
        await dialog.locator(".history-time").nth(2).waitFor({ timeout: 10_000 });
        await pause(page, 1000);
        for (const n of [0, 1, 2]) await press(page, point, pause, dialog.locator(".history-time").nth(n), 1100);
        await page.keyboard.press("Escape");
        await pause(page, 500);
        await point(page, CORNER);
        await pause(page, 400);
      },
      CELL,
    );
    await page.close();
  },

  /** Shelves: a teammate's shelf, opened to its files. */
  async shelves({ open, point, pause, demos, record }) {
    const folder = demos.studio;
    const origin = git(folder, ["remote", "get-url", "origin"]);
    const clone = join(folder, "..", `clone-shelf-${Date.now()}`);
    execFileSync("git", ["clone", "-q", origin, clone], { env: ROSA });
    writeFileSync(join(clone, "Config", "DefaultGame.ini"), "[/Script/Feast]\nSignStyle=Dark\n");
    git(clone, ["commit", "-q", "-am", "Tavern sign, darker wood: for Maya to look at\n\nShelved-From: art/tavern-sign"], ROSA);
    git(clone, ["push", "-q", "--no-verify", "origin", `HEAD:refs/tributary/shelves/rosa-bell-${Date.now()}`], ROSA);
    const page = await open(folder, WINDOW);
    await pause(page, 600);
    const dialog = page.locator(".shelves-dialog");
    await record(
      page,
      WHOLE,
      async () => {
        await pause(page, 600);
        await menu(page, point, pause, "Repository", "Shelves");
        await dialog.locator(".shelf", { hasText: "Tavern sign" }).waitFor({ timeout: 20_000 });
        await pause(page, 800);
        await press(page, point, pause, dialog.getByLabel("What the shelf is for"), 200);
        await type(page, "Barber's new outfit, for the art review");
        await pause(page, 700);
        await press(page, point, pause, dialog.locator(".shelf", { hasText: "Tavern sign" }).locator(".shelf-files-toggle"), 1800);
        await page.keyboard.press("Escape");
        await pause(page, 500);
        await point(page, CORNER);
        await pause(page, 400);
      },
      CELL,
    );
    await page.close();
  },

  /** A merge conflict in store.ts, resolved here: mine, then theirs, and staged. */
  async conflicts({ open, point, pause, demos, record }) {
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
    await pause(page, 800);
    await record(
      page,
      WHOLE,
      async () => {
        await pause(page, 700);
        await press(page, point, pause, page.locator(".details .conflicts .file", { hasText: "store.ts" }), 1200);
        const card = page.locator(".conflict-card").first();
        await card.waitFor({ timeout: 10_000 });
        await point(page, card.getByRole("button", { name: "Mine", exact: true }));
        await pause(page, 600);
        await point(page, card.getByRole("button", { name: "Theirs", exact: true }));
        await pause(page, 600);
        await press(page, point, pause, card.getByRole("button", { name: "Mine, then theirs" }), 1800);
        await point(page, CORNER);
        await pause(page, 400);
      },
      { ...CELL, fadeBack: true },
    );
    await page.close();
  },

  /**
   * Simple mode: a teammate's work waiting, Get latest, and your own changes submitted with
   * a message. Submit pushes, so the recording fades back to how it started.
   */
  async simple({ open, point, pause, demos, record }) {
    const folder = demos.studio;
    teammate(folder, ROSA, "Hang a lantern by the door", { "Content/Props/Lantern.txt": "Brass, by the door\n" });
    const page = await open(folder, { ...WINDOW, storage: { "tributary.view.simple": true } });
    await page.getByRole("button", { name: "Check now" }).click();
    await page.locator(".simple-status", { hasText: "update" }).waitFor({ timeout: 20_000 });
    await page.locator(".toast").waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
    await pause(page, 600);
    await record(
      page,
      WHOLE,
      async () => {
        await pause(page, 900);
        await press(page, point, pause, page.locator(".simple-get"), 0);
        await page.locator(".toast").first().waitFor({ timeout: 20_000 }).catch(() => {});
        await pause(page, 1500);
        await press(page, point, pause, page.getByLabel("What you changed"), 200);
        await type(page, "New barber outfit and the intro cut");
        await pause(page, 600);
        await press(page, point, pause, page.locator(".simple-submit button").last(), 0);
        await page.locator(".toast").first().waitFor({ timeout: 30_000 }).catch(() => {});
        await pause(page, 2200);
        await point(page, CORNER);
        await pause(page, 300);
      },
      { ...CELL, fadeBack: true },
    );
    await page.close();
  },
};
