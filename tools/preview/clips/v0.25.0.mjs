// What's new in 0.25.0, for What's New and the release page (see clips.mjs).
import { execFileSync } from "node:child_process";
import { chmodSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEMO_IDENTITY, demoEnv } from "../demo.mjs";

/** Clicks what the pointer is on. */
const click = (page, options) => page.mouse.click(page.pointerAt.x, page.pointerAt.y, options);

/**
 * Points at `target`, then clicks it (with `options`: modifiers, the button, or the pointer's
 * pace), and waits `ms`.
 */
async function press(page, point, pause, target, ms, options = {}) {
  await point(page, target, { pace: options.pace });
  await pause(page, 250);
  if (options.modifiers) for (const key of options.modifiers) await page.keyboard.down(key);
  await click(page, { button: options.button });
  if (options.modifiers) for (const key of options.modifiers) await page.keyboard.up(key);
  await pause(page, ms);
}

/** Where the pointer waits, before and after: outside what's recorded. */
async function rest(page, at) {
  page.pointerAt = at;
  await page.mouse.move(at.x, at.y);
}

/** Where a line's code starts (after `chars` characters) or ends, in the window. */
function textAt(cell, chars) {
  return cell.evaluate((element, chars) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let left = chars ?? Infinity;
    let last = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      last = node;
      if (left <= node.length) {
        range.setStart(node, left);
        range.collapse(true);
        const box = range.getBoundingClientRect();
        return { x: box.left, y: box.top + box.height / 2 };
      }
      left -= node.length;
    }
    range.selectNodeContents(last);
    const box = range.getBoundingClientRect();
    return { x: box.right, y: box.top + box.height / 2 };
  }, chars);
}

/** The window for the clips, without the sidebar: 16:10. */
const WINDOW = { width: 1280, height: 800, storage: { "tributary.sidebar.open": false } };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** A quicker pointer than the default, for moves across the window. */
const BRISK = 40;

export default {
  /**
   * A commit's changes to the notebook's store: code selected from a removed line into the
   * added ones (the numbers and signs stay out of it), then right-clicked, and the changes
   * copied as a patch.
   */
  async "copy-from-the-changes"({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const commit = page.locator(".commit-row", { hasText: "Speed up opening large notebooks" }).first();
      await commit.waitFor({ timeout: 15_000 });
      await commit.locator(".summary").click();
      await page.locator(".details .file", { hasText: "store.ts" }).first().click();
      const view = page.locator(".diff-view");
      const code = (text) => view.locator(".diff-row", { has: page.locator(".diff-text", { hasText: text }) }).first().locator(".diff-text");
      await code("upgrade(db) {").waitFor({ timeout: 10_000 });
      const menu = page.locator(".context-menu");
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          // From the start of a removed line, down into the added ones.
          await point(page, await textAt(code("upgrade(db) {"), 4), { pace: BRISK });
          await pause(page, 300);
          await page.mouse.down();
          await point(page, await textAt(code("if (oldVersion < 1)")), { pace: 10 });
          await page.mouse.up();
          await pause(page, 900);
          // Right-clicked: copied as a patch, with + and −.
          await press(page, point, pause, await textAt(code('db.createObjectStore("notes", { keyPath: "id" });'), 30), 0, { button: "right", pace: BRISK });
          await menu.first().waitFor({ timeout: 5000 });
          await pause(page, 1100);
          await point(page, menu.getByRole("menuitem", { name: "Copy these changes" }), { pace: BRISK });
          const patch = page.getByRole("menuitem", { name: "As a patch, with + and −" });
          await patch.waitFor({ timeout: 5000 });
          await pause(page, 500);
          await point(page, patch, { pace: BRISK });
          await pause(page, 600);
          await press(page, point, pause, patch, 0, { pace: BRISK });
          await page.locator(".toast", { hasText: "Copied these changes as a patch" }).waitFor({ timeout: 5000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 2200);
        },
        // The selection stays: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
    }
  },

  /**
   * The notebook on a branch whose last commit is already pushed: the Commit button's menu
   * has Amend the last commit, which says it's pushed. Chosen, the note above the button says
   * it's amending and that it will need a force push, and Cancel makes a new commit again.
   */
  async "amend-from-the-menu"({ open, point, pause, demos, record }) {
    const env = { ...process.env, ...demoEnv(demos), ...DEMO_IDENTITY };
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env }).trim();
    const was = git("branch", "--show-current");
    // A branch of its own, with the tour's first step committed and pushed, and the welcome
    // screen staged to commit next.
    git("switch", "-q", "-c", "feature/welcome-tour");
    git("reset", "-q", "src/ui/onboarding/welcome.tsx");
    git("add", "src/ui/onboarding/tour.tsx");
    git("commit", "-q", "-m", "Add the first step of the welcome tour");
    git("add", "src/ui/onboarding/welcome.tsx");
    git("push", "-q", "-u", "origin", "feature/welcome-tour");
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const changes = page.locator(".commit-row", { has: page.locator(".summary.wip") });
      await changes.waitFor({ timeout: 15_000 });
      await changes.click();
      const box = page.locator(".commit-box");
      const arrow = box.getByRole("button", { name: "Where to commit" });
      await arrow.waitFor({ timeout: 10_000 });
      const amend = page.locator(".menu-item", { hasText: "Amend the last commit" });
      const note = box.locator(".commit-amend");
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        // The bottom right, where the commit box is, close up.
        { x: WINDOW.width - 720, y: WINDOW.height - 450, width: 720, height: 450 },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, arrow, 0, { pace: BRISK });
          await amend.locator(".menu-detail .bad", { hasText: "Already pushed to origin/feature/welcome-tour" }).waitFor({ timeout: 5000 });
          await point(page, amend, { pace: BRISK });
          await pause(page, 1500);
          await press(page, point, pause, amend, 0, { pace: BRISK });
          await note.locator(".commit-amend-hint", { hasText: "need to force push" }).waitFor({ timeout: 5000 });
          await pause(page, 2400);
          // Cancel: a new commit again, as it started.
          await press(page, point, pause, note.getByRole("button", { name: "Cancel" }), 0, { pace: BRISK });
          await note.waitFor({ state: "detached", timeout: 5000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 900);
        },
      );
    } finally {
      await page.close();
      // As it was: the tour's first step uncommitted again, and the branch gone.
      git("reset", "-q", "--soft", "HEAD~1");
      git("reset", "-q", "src/ui/onboarding/tour.tsx");
      git("switch", "-q", was);
      git("branch", "-q", "-D", "feature/welcome-tour");
      git("push", "-q", "origin", "--delete", "feature/welcome-tour");
    }
  },

  /**
   * A search for "sync": the bar over the history says how many commits match, and Only these
   * commits lists just them, joined by their own lines. Shift-click picks a range of matches,
   * and the right-click menu offers to cherry-pick them. Then the search closed. With the
   * sidebar, which what the search found takes the place of, so the graph stays in sight.
   */
  async "only-these-commits"({ open, point, pause, demos, record }) {
    const size = { width: WINDOW.width, height: WINDOW.height };
    const page = await open(demos.notebook, size);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
      const box = page.getByLabel("Search commits");
      const bar = page.locator(".search-banner");
      const only = bar.getByRole("switch", { name: "Only these commits" });
      const row = (text) => page.locator(".commit-row", { hasText: text }).first().locator(".summary");
      const menu = page.locator(".context-menu");
      await page.waitForTimeout(900);
      await rest(page, { x: size.width - 1, y: size.height - 1 });
      await record(
        page,
        // Down to the right-click menu, without the status bar.
        { x: 0, y: 0, width: size.width, height: 700 },
        async () => {
          await pause(page, 300);
          await press(page, point, pause, box, 100, { pace: BRISK });
          await page.keyboard.type("sync", { delay: 40 });
          await bar.getByText(/commits match/).waitFor({ timeout: 10_000 });
          await pause(page, 900);
          // Only these commits: the others go, and the matches close up.
          await press(page, point, pause, only, 0, { pace: BRISK });
          await bar.getByText(/Showing the/).waitFor({ timeout: 10_000 });
          await row("Add a sync client skeleton").waitFor({ timeout: 10_000 });
          await pause(page, 1000);
          // A range of matches, and nothing in between.
          await press(page, point, pause, row("Sync deleted notes"), 200, { pace: BRISK });
          await press(page, point, pause, row("Add a sync client skeleton"), 600, { modifiers: ["Shift"], pace: BRISK });
          await press(page, point, pause, row("Retry failed sync requests"), 0, { button: "right", pace: BRISK });
          const pick = menu.getByRole("menuitem", { name: /Cherry-pick 4 commits/ });
          await pick.waitFor({ timeout: 5000 });
          await pause(page, 300);
          await point(page, pick, { pace: BRISK });
          await pause(page, 1100);
          await page.keyboard.press("Escape");
          await pause(page, 300);
          // Closed: every commit again.
          await press(page, point, pause, bar.getByRole("button", { name: "Close (Esc)" }), 0, { pace: BRISK });
          await bar.waitFor({ state: "detached", timeout: 5000 });
          await point(page, { x: size.width - 1, y: size.height - 1 }, { pace: BRISK });
          await pause(page, 700);
        },
        // The commits stay selected: the end fades back to the start.
        { fadeBack: true },
      );
    } finally {
      await page.close();
    }
  },

  /**
   * The notebook's origin over SSH, with a key that has a passphrase: Fetch opens the window
   * that asks for it, the passphrase is typed (hidden) and the fetch goes through.
   */
  async "ask-for-a-passphrase"({ open, point, pause, demos, record }) {
    const env = { ...process.env, ...demoEnv(demos) };
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env }).trim();
    const was = git("remote", "get-url", "origin");
    // origin's branches as remembered, put back afterwards. Fetched first, so the fetch in
    // the clip brings in nothing new and it ends as it started.
    const remembered = git("for-each-ref", "--format=%(refname) %(objectname) %(symref)", "refs/remotes/origin/")
      .split("\n")
      .filter((line) => line && !line.split(" ")[2]);
    git("fetch", "-q", "origin");
    // A stand-in for ssh that asks for the key's passphrase the way ssh does, through
    // SSH_ASKPASS, then serves the local origin.
    const ssh = join(dirname(demos.notebook), "ssh-with-a-passphrase.sh");
    writeFileSync(
      ssh,
      `#!/bin/sh
for arg; do last=$arg; done
tries=0
while [ $tries -lt 3 ]; do
  answer=$("$SSH_ASKPASS" "Enter passphrase for key '$HOME/.ssh/id_ed25519': ") || exit 255
  [ "$answer" = "correct horse" ] && exec sh -c "$last"
  tries=$((tries + 1))
done
echo "git@gitlab.com: Permission denied (publickey)." >&2
exit 255
`,
    );
    chmodSync(ssh, 0o755);
    git("config", "core.sshCommand", ssh);
    git("config", "ssh.variant", "simple");
    git("remote", "set-url", "origin", `ssh://git@gitlab.com${was}`);
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
      const fetch = page.getByRole("button", { name: "Fetch", exact: true });
      const dialog = page.getByRole("alertdialog", { name: "Unlock your SSH key" });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, fetch, 0, { pace: BRISK });
          await dialog.waitFor({ timeout: 15_000 });
          await point(page, dialog.getByRole("button", { name: "Unlock" }), { pace: BRISK });
          await pause(page, 1200);
          await page.keyboard.type("correct horse", { delay: 90 });
          await pause(page, 500);
          await press(page, point, pause, dialog.getByRole("button", { name: "Unlock" }), 0, { pace: BRISK });
          await page.locator(".toast", { hasText: "Fetched from origin" }).waitFor({ timeout: 15_000 });
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 2400);
        },
        // Only the toast and the status bar's "Fetched just now" differ at the end.
        { fadeBack: true },
      );
    } finally {
      await page.close();
      // As it was.
      git("remote", "set-url", "origin", was);
      git("config", "--unset", "core.sshCommand");
      git("config", "--unset", "ssh.variant");
      for (const line of git("for-each-ref", "--format=%(refname)", "refs/remotes/origin/").split("\n").filter(Boolean)) {
        if (line !== "refs/remotes/origin/HEAD") git("update-ref", "-d", line);
      }
      for (const line of remembered) {
        const [reference, id] = line.split(" ");
        git("update-ref", reference, id);
      }
      rmSync(ssh, { force: true });
    }
  },

  /**
   * The notebook with a second remote, Maya's fork, which doesn't have main yet. The menu next
   * to Push says Push goes to origin, and offers Push to maya; chosen, main goes there, and
   * the message offers to keep pushing it there. A push can't be undone on screen, so the end
   * fades back to the start.
   */
  async "push-to-another-remote"({ open, point, pause, demos, record }) {
    const env = { ...process.env, ...demoEnv(demos), ...DEMO_IDENTITY };
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env }).trim();
    const fork = join(dirname(git("remote", "get-url", "origin")), "notebook-maya.git");
    execFileSync("git", ["init", "-q", "--bare", fork], { env });
    git("remote", "add", "maya", fork);
    const page = await open(demos.notebook, WINDOW);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
      const arrow = page.getByRole("button", { name: "More push options" });
      const pushTo = page.locator(".menu-item", { hasText: "Push to maya" });
      const toast = page.locator(".toast", { hasText: "Pushed main to maya" });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(
        page,
        { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height },
        async () => {
          await pause(page, 700);
          await press(page, point, pause, arrow, 0, { pace: BRISK });
          await pushTo.locator(".menu-detail", { hasText: "Doesn't have it yet" }).waitFor({ timeout: 5000 });
          await point(page, pushTo, { pace: BRISK });
          await pause(page, 1600);
          await press(page, point, pause, pushTo, 0, { pace: BRISK });
          await toast.getByRole("button", { name: "Push there from now on" }).waitFor({ timeout: 15_000 });
          await point(page, toast.getByRole("button", { name: "Push there from now on" }), { pace: BRISK });
          await pause(page, 2200);
          await point(page, CORNER, { pace: BRISK });
          await pause(page, 600);
        },
        { fadeBack: true },
      );
    } finally {
      await page.close();
      // As it was: no second remote.
      git("remote", "remove", "maya");
      rmSync(fork, { recursive: true, force: true });
    }
  },
};
