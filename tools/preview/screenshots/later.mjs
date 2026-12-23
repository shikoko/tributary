// The README's later screenshots (see screenshots.mjs): bisect, the team, media, appearance, commit templates, your actions, project setup, simple mode, shelves, local history, the tour and the start screen.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { demos, fresh, git, issueBranch, open, people, projects, row, settle, teammate } from "./session.mjs";

export default {
  /** A bisect that found the first bad commit. */
  async bisect() {
    const folder = fresh().notebook;
    git(folder, ["stash", "push", "-q", "--include-untracked"]);
    const subjects = ["Cache rendered notes", "Faster search index", "Lazy-load attachments", "Trim the note list's memory", "Batch database writes", "Smaller sync payloads", "Reuse the editor between notes"];
    subjects.forEach((subject, n) => {
      writeFileSync(join(folder, `perf-${n}.txt`), subject);
      git(folder, ["add", `perf-${n}.txt`]);
      git(folder, ["commit", "-q", "-m", subject], n % 2 ? people.priya : people.maya);
    });
    const page = await open(folder);
    await row(page, "Prepare the 0.3 release notes").click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Find what broke" }).click();
    await page.getByRole("button", { name: "Start bisecting" }).click();
    const bar = page.locator(".bisect-bar");
    await bar.filter({ hasText: "good or bad" }).waitFor();
    for (let step = 0; step < 6 && !(await bar.filter({ hasText: "Found it" }).count()); step++) {
      const testing = await bar.locator(".operation-text").innerText();
      const index = subjects.findIndex((subject) => testing.includes(subject));
      await bar.getByRole("button", { name: index >= subjects.indexOf("Batch database writes") ? "Bad" : "Good", exact: true }).click();
      await page.waitForTimeout(700);
    }
    await bar.filter({ hasText: "Found it" }).waitFor();
    await page.locator(".toast").waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
    await settle(page);
    return page;
  },

  /** What the team has been working on. */
  async team() {
    const page = await open(fresh().studio);
    await page.locator(".menu-bar-item", { hasText: "View" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Team Activity" }).click();
    await page.locator(".team-view .team-person-card").first().waitFor();
    // Room for the statistics beside each other.
    await page.getByRole("button", { name: "Close details" }).click().catch(() => {});
    await page.locator(".team-view .team-panels .team-panel").nth(2).waitFor();
    await settle(page);
    return page;
  },

  /** A 3D model before and after. */
  async media() {
    const page = await open(demos.studio);
    await page.locator(".commit-row", { hasText: "A slower door with a longer creak" }).first().click();
    await page.locator(".details .file", { hasText: "DoorCreak.wav" }).click();
    await page.locator(".diff-view .diff-waveform").nth(1).waitFor();
    // The 3D model (after the sound, the video and the Blender file).
    await page.locator(".details .file", { hasText: "Stool.glb" }).click();
    await page.locator(".diff-model-facts").waitFor({ timeout: 20_000 });
    await settle(page, 1500);
    return page;
  },

  /** The light theme, with the graph's settings (inside Appearance). */
  async appearance() {
    const page = await open(demos.studio, { theme: "light" });
    await page.keyboard.press("Control+Comma");
    await page.getByRole("tab", { name: "Graph" }).click();
    await settle(page);
    return page;
  },

  /** The Themes window, in Catppuccin Mocha. */
  async themes() {
    const page = await open(demos.studio, { storage: { "tributary.appearance": { theme: "dark", darkTheme: "catppuccin-mocha" } } });
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Commands" }).locator("input").fill("themes");
    await page.keyboard.press("Enter");
    await page.locator(".themes-dialog").waitFor();
    await settle(page);
    return page;
  },

  /** The issue's key in front of the summary, and the team's template. */
  async "commit-template"() {
    const page = await issueBranch();
    await settle(page);
    return page;
  },

  /** What you did, with Undo while it's safe. */
  async "your-actions"() {
    const page = await issueBranch();
    await page.locator(".commit-box .primary-small-button").click();
    await row(page, "FEAST-23: Add the opening hours").waitFor({ timeout: 10_000 });
    await page.locator(".sidebar-item", { hasText: /^\s*main\s*$/ }).first().dblclick();
    await page.locator(".status-bar button", { hasText: "Activity" }).click();
    await page.locator(".history-why").waitFor({ timeout: 10_000 });
    await page.locator(".toast").waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
    await settle(page);
    return page;
  },

  /** How the project is set up for git, with a fix for each problem. */
  async "project-setup"() {
    const page = await open(fresh().studio);
    await page.locator(".menu-bar-item", { hasText: "Repository" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Tools" }).hover();
    await page.locator(".menu-item", { hasText: "Check Project Setup" }).click();
    await page.locator(".setup-item").first().waitFor({ timeout: 15_000 });
    await settle(page);
    return page;
  },

  /** Simple mode: get latest, your changes with their locks, and the team. */
  async simple() {
    const folder = fresh().studio;
    teammate(folder, people.rosa, 3, "Hang a lantern by the door", { "Content/Props/Lantern.txt": "Brass, by the door\n" }, "main");
    const page = await open(folder, { storage: { "tributary.view.simple": true } });
    await page.getByRole("button", { name: "Check now" }).click();
    await page.locator(".simple-status", { hasText: "update" }).waitFor({ timeout: 20_000 });
    await page.getByLabel("What you changed").fill("New barber outfit and the intro cut");
    await page.locator(".toast").waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
    await settle(page);
    return page;
  },

  /** Shelving your changes, and the team's shelves. */
  async shelves() {
    const folder = fresh().studio;
    const shelf = (who) => `refs/tributary/shelves/${who}-${Date.now()}`;
    teammate(
      folder,
      people.rosa,
      2,
      "Tavern sign, darker wood: for Maya to look at\n\nShelved-From: art/tavern-sign",
      { "Content/Props/TavernSign.txt": "Darker oak, brass letters\n", "Content/Props/SignBracket.txt": "Wrought iron\n", "Config/DefaultGame.ini": "[/Script/Feast]\nSignStyle=Dark\n" },
      shelf("rosa-bell"),
    );
    teammate(folder, people.theo, 26, "Stool wobble: half done, needs a second pair of eyes\n\nShelved-From: fix/stool", { "Source/Feast/Stool.cpp": "// Legs from the floor\n" }, shelf("theo-park"));
    const page = await open(folder);
    await page.locator(".menu-bar-item", { hasText: "Repository" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Shelves" }).click();
    const dialog = page.locator(".shelves-dialog");
    await dialog.locator(".shelf", { hasText: "Theo" }).waitFor({ timeout: 20_000 });
    await dialog.getByLabel("What the shelf is for").fill("Barber's new outfit, for the art review");
    await dialog.locator(".shelf", { hasText: "Tavern sign" }).locator(".shelf-files-toggle").click();
    await settle(page);
    return page;
  },

  /** Local history: snapshots of uncommitted work, to put files back. */
  async "local-history"() {
    const folder = fresh().studio;
    const page = await open(folder);
    const keep = async (minutesAgo) => {
      const taken = await page.evaluate((path) => window.__TAURI_INTERNALS__.invoke("take_snapshot", { path, maxBytes: 50_000_000, keepDays: 7 }), folder);
      // As if taken earlier this morning.
      const time = Date.now() - minutesAgo * 60_000;
      git(folder, ["update-ref", `refs/tributary/snapshots/${time}`, taken.id]);
      git(folder, ["update-ref", "-d", taken.reference]);
    };
    writeFileSync(join(folder, "Config/DefaultGame.ini"), "[/Script/Feast]\nFireplace=Stone\n");
    await keep(70);
    writeFileSync(join(folder, "Source/Feast/Stool.cpp"), "// Three legs\n");
    writeFileSync(join(folder, "Config/DefaultGame.ini"), "[/Script/Feast]\nFireplace=Brick\n");
    await keep(40);
    writeFileSync(join(folder, "Config/DefaultGame.ini"), "[/Script/Feast]\nFireplace=\n");
    await keep(10);
    await page.locator(".menu-bar-item", { hasText: "Repository" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Local History" }).click();
    const dialog = page.locator(".local-history-dialog");
    await dialog.locator(".history-time").nth(2).waitFor({ timeout: 10_000 });
    await dialog.locator(".history-time").nth(1).click();
    await settle(page);
    return page;
  },

  /** A guided tour's stop: Fetch, Pull and Push. */
  async tour() {
    const page = await open(fresh().studio);
    await page.locator(".menu-bar-item", { hasText: "Help" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Tours" }).click();
    await page.locator(".tours-dialog li", { hasText: "Getting started" }).getByRole("button").click();
    await page.locator(".tour-card h3", { hasText: "The graph" }).waitFor({ timeout: 5000 });
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
    await page.locator(".tour-card h3", { hasText: "Fetch, Pull and Push" }).waitFor({ timeout: 5000 });
    await settle(page, 900);
    return page;
  },

  /** The start screen, with where each recent repository stands. */
  async start() {
    const now = Date.now();
    const recent = [
      { path: demos.notebook, name: "notebook", openedAt: now - 3_600_000, branch: "main", pinned: true },
      { path: demos.studio, name: "studio", openedAt: now - 86_400_000, branch: "main" },
      { path: join(projects, "old-prototype"), name: "old-prototype", openedAt: now - 30 * 86_400_000, branch: "main" },
    ];
    const page = await open(null, { storage: { "tributary.recentRepositories": recent, "tributary.reopenLast": false } });
    await page.locator(".recent-chip.changes").first().waitFor({ timeout: 15_000 });
    await settle(page, 800);
    return page;
  },
};
