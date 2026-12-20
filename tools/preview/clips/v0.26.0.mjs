// What's new in 0.26.0, for What's New and the release page (see clips.mjs).
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

  /**
   * main as the release branch, and develop, made here, with six tickets: one of them was
   * cherry-picked onto main already. Compare lists develop's commits main doesn't have, that
   * one greyed out and marked "In main"; a list of ticket IDs pasted into the search finds
   * the commits that mention them and names the one none does; the rest are selected and
   * cherry-picked onto main, and marked too.
   */
  async "pick-for-a-release"({ open, point, pause, demos, record }) {
    const env = { ...process.env, ...demoEnv(demos), ...DEMO_IDENTITY };
    const git = (args, more = {}, input) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env: { ...env, ...more }, input }).trim();
    const main = git(["rev-parse", "main"]);
    const fix = git(["rev-parse", ":/Fix the note counter in the sidebar"]);
    // develop, from main's commit before that fix, made without touching the working tree:
    // each ticket adds a file, and NB-32 is the fix itself (main has a cherry-picked copy).
    const people = { diego: ["Diego Ramos", "diego@example.com"], lena: ["Lena Fischer", "lena@example.com"], sam: ["Sam Okafor", "sam@example.com"], priya: ["Priya Nair", "priya@example.com"], maya: ["Maya Chen", "maya@example.com"] };
    const tickets = [
      ["NB-31 Sort notes by title", "diego", "src/notes/sort.ts"],
      ["NB-32 Fix the note counter in the sidebar", "lena", null],
      ["NB-34 Show a word count under each note", "sam", "src/notes/words.ts"],
      ["NB-35 Try a new editor toolbar", "maya", "src/ui/toolbar.tsx"],
      ["NB-36 Save drafts every minute", "priya", "src/notes/drafts.ts"],
      ["NB-37 Pin notes to the top of the list", "lena", "src/notes/pin.ts"],
    ];
    const index = join(demos.notebook, ".git", "clip-develop.index");
    let tip = git(["rev-parse", `${fix}^`]);
    let at = Math.floor(Date.now() / 1000) - 3 * 3600;
    for (const [message, who, file] of tickets) {
      git(["read-tree", tip], { GIT_INDEX_FILE: index });
      if (file) git(["update-index", "--add", "--cacheinfo", `100644,${git(["hash-object", "-w", "--stdin"], {}, `// ${message}\n`)},${file}`], { GIT_INDEX_FILE: index });
      else git(["apply", "--cached"], { GIT_INDEX_FILE: index }, `${git(["diff", "--binary", `${fix}^`, fix])}\n`);
      const tree = git(["write-tree"], { GIT_INDEX_FILE: index });
      const [name, email] = people[who];
      const date = new Date((at += 1500) * 1000).toISOString();
      const as = { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
      tip = git(["commit-tree", tree, "-p", tip, "-m", message], as);
    }
    rmSync(index, { force: true });
    git(["branch", "develop", tip]);
    // Cherry-picking several commits needs nothing staged: the demo's staged files are
    // unstaged meanwhile.
    const staged = git(["diff", "--cached", "--name-only"]).split("\n").filter(Boolean);
    if (staged.length) git(["reset", "-q", "--", ...staged]);
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const label = page.locator(".commit-row .ref-pill", { hasText: /^develop$/ }).first();
      await label.waitFor({ timeout: 15_000 });
      const box = page.getByLabel("Search commits");
      // Compared already: develop's commits main doesn't have, and the button to list them.
      await label.click({ button: "right" });
      await page.locator(".menu-item", { hasText: "Compare with main" }).click();
      const show = page.locator(".compare-panel .compare-history");
      await show.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        // The whole window: the search box, the bars over the history, and the panel beside it.
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 600);
          await point(page, show, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          await page.locator(".missing-banner", { hasText: "cherry-picked onto main already" }).waitFor({ timeout: 10_000 });
          await pause(page, 1200);
          // The IDs, pasted from a list with one on each line, into a search of the messages.
          const kind = page.getByLabel("Search in");
          await point(page, kind, { pace: BRISK });
          await pause(page, 200);
          await kind.selectOption("messages");
          await pause(page, 300);
          await point(page, box, { pace: BRISK });
          await pause(page, 200);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          await pause(page, 300);
          await box.evaluate((input, text) => {
            const data = new DataTransfer();
            data.setData("text/plain", text);
            input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
          }, "NB-31\nNB-32\nNB-34\nNB-37\nNB-40\n");
          const select = page.locator(".search-banner").getByRole("button", { name: "Select the 3 not in main" });
          await select.waitFor({ timeout: 10_000 });
          await pause(page, 1400);
          await point(page, select, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          const pick = page.getByRole("button", { name: /^Cherry-pick 3 onto main/ });
          await pick.waitFor({ timeout: 5000 });
          await pause(page, 600);
          await point(page, pick, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          await page.locator(".toast", { hasText: "Cherry-picked 3 commits onto main" }).waitFor({ timeout: 15_000 });
          await page.waitForFunction(() => document.querySelectorAll(".commit-row.picked").length === 4, null, { timeout: 10_000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 1500);
        },
        // Cherry-picked: the end fades back to the start. The whole window, a little smaller.
        { fadeBack: true, width: 980 },
      );
    } finally {
      await page.close();
      git(["reset", "-q", "--keep", main]);
      if (staged.length) git(["add", "--", ...staged]);
      git(["branch", "-D", "-q", "develop"]);
    }
  },

  /**
   * A custom command, Deploy to staging, set up already: the notebook's feature/themes label's
   * menu has it under Custom commands, with the line it would run. Picked, it asks first,
   * showing exactly what runs, and what the script prints shows in the Activity panel.
   */
  async "custom-commands"({ open, point, pause, demos, record }) {
    const env = { ...process.env, ...demoEnv(demos), ...DEMO_IDENTITY };
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env }).trim();
    const main = git("rev-parse", "main");
    // The team's script, committed on its own (the demo's staged changes stay as they are).
    mkdirSync(join(demos.notebook, "tools"), { recursive: true });
    const script = join(demos.notebook, "tools", "deploy.sh");
    writeFileSync(
      script,
      [
        "#!/bin/sh",
        "# Deploys a branch to a server: ./tools/deploy.sh staging feature/themes",
        'echo "Deploying $2 to $1"',
        'sleep 0.5; echo "Building the notebook app…"',
        'sleep 0.8; echo "  built 38 files in 2.4 s"',
        'sleep 0.4; echo "Uploading to $1.notebook.example.com…"',
        'sleep 0.8; echo "  uploaded 38 files"',
        'echo "Done: $1 runs $2 at $(git rev-parse --short "$2")"',
        'echo "https://$1.notebook.example.com"',
        "",
      ].join("\n"),
    );
    chmodSync(script, 0o755);
    git("add", "tools/deploy.sh");
    git("commit", "-q", "-m", "Add a script that deploys a branch", "--", "tools/deploy.sh");
    const commands = [
      { id: "deploy", name: "Deploy to staging", program: "./tools/deploy.sh", args: ["staging", "{branch}"], places: ["branch", "palette"], repository: null, quiet: false, confirm: true },
      { id: "build", name: "Open the build page", program: "./tools/open-build.sh", args: ["{branch}"], places: ["branch"], repository: null, quiet: true, confirm: false },
    ];
    const trusted = commands.map((command) => JSON.stringify([command.program, ...command.args]));
    const page = await open(demos.notebook, { ...WINDOW, storage: { ...WINDOW.storage, "tributary.customCommands": commands, "tributary.customCommands.trusted": trusted } });
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const label = page.locator(".commit-row .ref-pill", { hasText: /themes$/ }).first();
      await label.waitFor({ timeout: 15_000 });
      const menu = page.locator(".context-menu").first();
      const group = menu.getByRole("menuitem", { name: "Custom commands" });
      const deploy = menu.locator(".context-menu").getByRole("menuitem", { name: /^Deploy to staging/ });
      const ask = page.getByRole("alertdialog", { name: "Deploy to staging?" });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        // The whole window: the branch's menu, the question, and the Activity panel below.
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 600);
          await point(page, label, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y, { button: "right" });
          await group.waitFor({ timeout: 5000 });
          await pause(page, 700);
          await point(page, group, { pace: BRISK });
          await deploy.waitFor({ timeout: 5000 });
          await pause(page, 500);
          // Along the submenu's row, then down to the command: the submenu stays open.
          const at = await deploy.boundingBox();
          await point(page, { x: at.x + 40, y: page.pointerAt.y }, { pace: BRISK });
          await point(page, deploy, { pace: BRISK });
          await pause(page, 1400);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          await ask.waitFor({ timeout: 5000 });
          await pause(page, 1600);
          const run = ask.getByRole("button", { name: "Run" });
          await point(page, run, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          // Out of the way at once: resting on a commit row would open its hover card over the output.
          await point(page, CORNER, { pace: BRISK });
          await page.locator(".activity-panel .custom-run .activity-status.ok").waitFor({ timeout: 15_000 });
          await pause(page, 2400);
        },
        // Deployed: the end fades back to the start. The whole window, a little smaller.
        { fadeBack: true, width: 980 },
      );
    } finally {
      await page.close();
      git("reset", "-q", "--keep", main);
      rmSync(join(demos.notebook, "tools"), { recursive: true, force: true });
    }
  },

  /**
   * A copy installed with dnf from Tributary's COPR repository: Help → About Tributary says
   * dnf keeps it up to date, with nothing to check or switch on, and it's closed again.
   */
  async fedora({ open, point, pause, demos, record }) {
    // A smaller window than the others, so About is bigger in the picture.
    const small = { ...WINDOW, width: 1040, height: 650 };
    const corner = { x: small.width - 1, y: small.height - 1 };
    const page = await open(demos.notebook, { ...small, version: "0.26.0", fakes: { updatedBy: "dnf" } });
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const help = page.locator(".menu-bar-item", { hasText: "Help" });
      const item = page.locator(".menu-item", { hasText: "About Tributary" });
      const about = page.locator(".about-window");
      const close = about.locator(".dialog-close");
      await help.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(900);
      await rest(page, corner);
      await record(
        page,
        // The whole window: the Help menu at the top, and About in the middle.
        { x: 0, y: 0, width: small.width, height: small.height },
        async () => {
          await pause(page, 600);
          await point(page, help, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.down();
          await page.mouse.up();
          await item.waitFor({ timeout: 5000 });
          await pause(page, 500);
          await point(page, item, { pace: BRISK });
          await pause(page, 400);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          await about.locator(".about-status.current", { hasText: "dnf keeps Tributary up to date" }).waitFor({ timeout: 10_000 });
          await pause(page, 2600);
          await point(page, close, { pace: BRISK });
          await pause(page, 300);
          await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
          await about.waitFor({ state: "detached", timeout: 5000 });
          await point(page, corner, { pace: BRISK });
          await pause(page, 1200);
        },
      );
    } finally {
      await page.close();
    }
  },
};
