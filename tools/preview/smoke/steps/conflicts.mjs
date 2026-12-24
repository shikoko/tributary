// The smoke test: Fixing the conflicts a merge or a rebase stopped at.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { coin } from "../../demo/files.mjs";

export default async function ({ page, demos, step, accessible, expect, dismissToast, openNotebook }) {
  const folder = demos.notebook;
  const who = (name, email) => ({ GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email });
  const maya = who("Maya Chen", "maya@example.com");
  const priya = who("Priya Nair", "priya@example.com");
  const git = (args, as = maya) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...as } }).trim();
  const read = (path) => readFileSync(join(folder, path), "utf8");
  const edit = (path, from, to) => {
    expect(read(path).includes(from), `${path} has no ${from}`);
    writeFileSync(join(folder, path), read(path).replace(from, to));
  };

  // Before the app opens it: main and smoke/version both changed store.ts and filter.tsx, each
  // added its own coin.png, and smoke/version deleted note.ts, which main changed.
  const picture = join(folder, "assets/coin.png");
  const draw = (bytes) => {
    mkdirSync(join(folder, "assets"), { recursive: true });
    writeFileSync(picture, bytes);
    git(["add", "assets/coin.png"]);
  };
  git(["stash", "push", "-q", "--include-untracked"]);
  git(["switch", "-q", "-c", "smoke/version"]);
  edit("src/store.ts", "const VERSION = 2;", "const VERSION = 4;");
  git(["commit", "-q", "-am", "Version 4"], priya);
  writeFileSync(join(folder, "src/ui/filter.tsx"), "theirs\n");
  draw(coin(true));
  git(["rm", "-q", "src/note.ts"]);
  git(["commit", "-q", "-am", "Move the note model"], priya);
  git(["switch", "-q", "main"]);
  edit("src/store.ts", "const VERSION = 2;", "const VERSION = 3;");
  writeFileSync(join(folder, "src/ui/filter.tsx"), "mine\n");
  draw(coin(false));
  writeFileSync(join(folder, "src/note.ts"), `${read("src/note.ts")}// Pinned notes come first.\n`);
  git(["commit", "-q", "-am", "Version 3, with pinned notes"]);
  const stops = (...args) => {
    try {
      git(args);
    } catch {
      // It stops with the conflicts, as it should.
    }
    expect(git(["ls-files", "-u"]) !== "", `git ${args.join(" ")} had no conflicts`);
  };
  stops("merge", "smoke/version");
  await openNotebook();

  const bar = page.locator(".operation-bar");
  const panel = page.locator(".details .conflicts");
  const file = (name) => panel.locator(".file", { hasText: name });
  const heading = panel.locator("h3");
  const commit = page.locator(".commit-button");
  /** Waits for a file to be the one shown. */
  const title = (name) => page.locator(".diff-title", { hasText: name }).waitFor({ timeout: 10_000 });

  await step("says what's wrong in each conflicted file, and holds the commit until they're fixed", async () => {
    await bar.getByText("0 of 4 files fixed.").waitFor({ timeout: 10_000 });
    const said = (await bar.locator(".operation-text").innerText()).replace(/\s+/g, " ").trim();
    expect(said === "Merging smoke/version into main. 0 of 4 files fixed.", `the bar says "${said}"`);
    await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
    for (const [name, note] of [["coin.png", "Both changed it"], ["filter.tsx", "1 conflict"], ["note.ts", "They deleted it"], ["store.ts", "1 conflict"]]) {
      const shown = await file(name).locator(".file-note").innerText();
      expect(shown === note, `${name}: "${shown}", not "${note}"`);
    }
    expect((await commit.innerText()) === "Fix the conflicts first" && (await commit.isDisabled()), "it can be committed with conflicts");
    await accessible("your changes while a merge is stopped");
  });

  await step("stages and unstages everything without giving the merge up, or marking a conflict as fixed", async () => {
    const notes = join(folder, "merge-notes.txt");
    writeFileSync(notes, "Not part of the merge.\n");
    const wip = page.locator(".commit-row", { has: page.locator(".summary.wip") });
    const item = (name) => page.getByRole("menu").getByRole("menuitem", { name, exact: true });
    const conflicts = git(["ls-files", "-u"]);
    /** The notes are in this list of the panel. */
    const listed = (list) => page.locator(".details .files", { has: page.locator("h3", { hasText: new RegExp(`^${list}`) }) }).locator(".file", { hasText: "merge-notes.txt" }).waitFor({ timeout: 10_000 });
    const goesOn = async (after) => {
      expect(existsSync(join(folder, ".git/MERGE_HEAD")), `${after} gave the merge up`);
      expect(git(["ls-files", "-u"]) === conflicts, `${after} changed the conflicts`);
      await bar.getByText("0 of 4 files fixed.").waitFor({ timeout: 5000 });
      expect(await commit.isDisabled(), `it can be committed with conflicts after ${after}`);
    };
    try {
      await page.keyboard.press("F5");
      await listed("Unstaged");
      await wip.click({ button: "right" });
      await item("Stage all changes").click();
      await listed("Staged");
      await goesOn("staging everything");
      await dismissToast();
      // Only conflicts are left to stage.
      await wip.click({ button: "right" });
      await item("Unstage all changes").waitFor({ timeout: 5000 });
      expect(await item("Stage all changes").isDisabled(), "it offers to stage everything with only conflicts left");
      await item("Unstage all changes").click();
      await listed("Unstaged");
      await goesOn("unstaging everything");
      await dismissToast();
      // The panel's own do the same.
      await page.locator(".details").getByRole("button", { name: "Stage all", exact: true }).click();
      await listed("Staged");
      await goesOn("the panel's Stage all");
      await page.locator(".details").getByRole("button", { name: "Unstage all", exact: true }).click();
      await listed("Unstaged");
      await goesOn("the panel's Unstage all");
    } finally {
      git(["rm", "-q", "--cached", "--ignore-unmatch", "merge-notes.txt"]);
      rmSync(notes, { force: true });
    }
    await page.keyboard.press("F5");
    await page.locator(".details .file", { hasText: "merge-notes.txt" }).waitFor({ state: "detached", timeout: 10_000 });
  });

  await step("fits what it says about the conflicts in each language", async () => {
    const codes = [...readFileSync(new URL("../../../../src/i18n/languages.ts", import.meta.url), "utf8").matchAll(/code: "([^"]+)"/g)].map((match) => match[1]).filter((code) => code !== "en");
    const reload = async (code) => {
      await page.reload();
      await page.waitForFunction((code) => document.documentElement.lang === code, code, { timeout: 15_000 });
      await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click({ timeout: 15_000 });
      await heading.waitFor({ timeout: 10_000 });
    };
    // In a smaller window, and with more than one conflict: the bar over the file has the most in it.
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1280, height: 800 });
    const stopped = read("src/store.ts");
    writeFileSync(join(folder, "src/store.ts"), `${stopped}${"<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> smoke/version\n\n".repeat(2)}`);
    try {
      for (const code of codes) {
        await page.evaluate((code) => localStorage.setItem("tributary.language", JSON.stringify(code)), code);
        await reload(code);
        await file("store.ts").locator(".file-name").click();
        await page.locator(".conflict-card").nth(2).waitFor({ timeout: 10_000 });
        const cut = await page.evaluate(() =>
          [...document.querySelectorAll(".operation-bar, .details .conflicts h3, .conflict-bar")].flatMap((row) => {
            const { right } = row.getBoundingClientRect();
            return [...row.querySelectorAll("*")].filter((each) => each.getBoundingClientRect().right > right + 0.5).map((each) => each.textContent);
          }),
        );
        expect(cut.length === 0, `in ${code}, cut off: "${cut.join('", "')}"`);
      }
    } finally {
      writeFileSync(join(folder, "src/store.ts"), stopped);
      await page.setViewportSize(size);
      await page.evaluate(() => localStorage.removeItem("tributary.language"));
      await reload("en");
    }
  });

  await step("shows both versions of a picture, to take one", async () => {
    // From the bar: the first file.
    await bar.getByRole("button", { name: "Fix conflicts" }).click();
    await title("coin.png");
    const view = page.locator(".diff-view");
    await view.getByText("Both sides changed this picture").waitFor({ timeout: 10_000 });
    for (const [side, by] of [["mine", "Version 3, with pinned notes · Maya Chen"], ["theirs", "Move the note model · Priya Nair"]]) {
      const card = view.locator(`.conflict-whole-side.${side}`);
      await card.locator(".conflict-side-commit", { hasText: by }).waitFor({ timeout: 10_000 });
      await card.locator(".conflict-side-facts", { hasText: /^96 × 96/ }).waitFor({ timeout: 10_000 });
    }
    await accessible("a picture both sides changed");
    await view.getByRole("button", { name: "Swipe" }).click();
    await view.getByRole("slider", { name: "How much of theirs shows" }).waitFor({ timeout: 10_000 });
    await accessible("a picture's two sides, wiped over each other");
    await view.getByRole("button", { name: "Side by side" }).click();
    // 2 takes theirs, and the next file is shown.
    await page.keyboard.press("2");
    await page.locator(".toast").waitFor({ timeout: 10_000 });
    await title("note.ts");
    expect(readFileSync(picture).equals(coin(true)), "theirs wasn't taken");
    expect((await file("coin.png").locator(".file-note").innerText()) === "Took theirs", "it doesn't say theirs was taken");
    await dismissToast();
  });

  await step("asks whether to keep a file the other side deleted", async () => {
    const view = page.locator(".diff-view");
    await view.getByText("You changed this file, and smoke/version deleted it").waitFor({ timeout: 10_000 });
    await view.locator(".diff-row.added", { hasText: "Pinned notes come first." }).waitFor({ timeout: 10_000 });
    await view.locator(".conflict-side-commit", { hasText: "Version 3, with pinned notes · Maya Chen" }).waitFor({ timeout: 10_000 });
    await view.locator(".conflict-side-commit", { hasText: "Move the note model · Priya Nair" }).waitFor({ timeout: 10_000 });
    // One of them is open, so the bar doesn't offer to open one.
    expect((await bar.getByRole("button", { name: "Fix conflicts" }).count()) === 0, "the bar offers to fix the conflict that's open");
    await accessible("a file the other side deleted");
    // 1 keeps mine: the file.
    await page.keyboard.press("1");
    await page.locator(".toast", { hasText: "Kept note.ts" }).waitFor({ timeout: 10_000 });
    expect(existsSync(join(folder, "src/note.ts")), "the file was deleted");
    await heading.getByText("2 of 4 fixed").waitFor({ timeout: 10_000 });
    expect((await file("note.ts").locator(".file-note").innerText()) === "Kept the file", "it doesn't say the file was kept");
    // It's fixed, so the next file with conflicts is shown.
    await title("store.ts");
    await dismissToast();
  });

  await step("puts a fixed file's conflict back, and deletes the file instead", async () => {
    await file("note.ts").getByRole("button", { name: /^Put the conflict back/ }).click();
    await heading.getByText("1 of 4 fixed").waitFor({ timeout: 10_000 });
    await dismissToast();
    await file("note.ts").click();
    await page.locator(".diff-view").getByRole("button", { name: "Delete it" }).click();
    await page.locator(".toast", { hasText: "Deleted note.ts" }).waitFor({ timeout: 10_000 });
    expect(!existsSync(join(folder, "src/note.ts")), "the file is still there");
    await title("store.ts");
    await dismissToast();
  });

  await step("fixes a file's conflicts one by one, with the keys and by ticking lines", async () => {
    const card = page.locator(".conflict-card").first();
    await card.waitFor({ timeout: 10_000 });
    // Each side says which commit its lines are from, and the word that differs is marked.
    await card.locator(".mine .conflict-side-commit", { hasText: "Version 3, with pinned notes · Maya Chen" }).waitFor({ timeout: 10_000 });
    await card.locator(".theirs .conflict-side-commit", { hasText: "Version 4 · Priya Nair" }).waitFor({ timeout: 10_000 });
    const marked = await card.locator("mark").allInnerTexts();
    expect(marked.join() === "3,4", `marked "${marked.join()}", not the 3 and the 4`);
    const save = page.getByRole("button", { name: "Save and go to filter.tsx" });
    expect(await save.isDisabled(), "saving before every conflict was fixed");
    await accessible("a file's conflicts");
    // Lines of both sides, theirs first.
    await card.locator(".mine .conflict-line").first().click();
    await card.locator(".theirs .conflict-line").first().click();
    await card.getByRole("button", { name: "Swap order" }).click();
    const result = (await card.locator(".conflict-result").innerText()).trim();
    expect(result === "const VERSION = 4;\nconst VERSION = 3;", `you'll get "${result}"`);
    await accessible("lines of both sides ticked");
    // It's kept when the file is closed.
    await page.keyboard.press("Escape");
    await page.locator(".diff-view").waitFor({ state: "detached", timeout: 5000 });
    expect((await file("store.ts").locator(".file-note").innerText()) === "Not saved yet", "the list doesn't say it isn't saved");
    await file("store.ts").click();
    await card.getByText("Both: theirs, then mine").waitFor({ timeout: 10_000 });
    await accessible("a fixed conflict");
    // Written by hand, then their side with its key after all.
    await card.getByRole("button", { name: "Change" }).click();
    await page.keyboard.press("e");
    const box = card.locator("textarea");
    await box.fill("const VERSION = 5;\n");
    await accessible("writing a conflict's lines by hand");
    await card.getByRole("button", { name: "Use this" }).click();
    await card.getByText("Edited").waitFor({ timeout: 5000 });
    await card.getByRole("button", { name: "Change" }).click();
    await page.keyboard.press("2");
    await card.getByText("Theirs (smoke/version)").waitFor({ timeout: 5000 });
  });

  await step("saves a fixed file and opens the next, and undoes it with the choices still there", async () => {
    await page.getByRole("button", { name: "Save and go to filter.tsx" }).click();
    await page.locator(".toast", { hasText: "Resolved the conflicts in store.ts" }).waitFor({ timeout: 10_000 });
    expect(!git(["ls-files", "-u"]).includes("store.ts"), "still conflicted after saving");
    expect(read("src/store.ts").includes("const VERSION = 4;"), "theirs wasn't kept");
    await title("filter.tsx");
    await page.getByRole("button", { name: "Save and mark resolved" }).waitFor({ timeout: 10_000 });
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    await page.locator(".toast", { hasText: "Put the conflicts back" }).waitFor({ timeout: 10_000 });
    expect(read("src/store.ts").includes("<<<<<<<"), "the conflict didn't come back");
    await file("store.ts").click();
    await page.locator(".conflict-card").getByText("Theirs (smoke/version)").waitFor({ timeout: 10_000 });
    await dismissToast();
  });

  const allFixed = page.locator(".conflicts-fixed");
  await step("says when every file is fixed, and shows what it came to", async () => {
    // From the keyboard: saves this one, then takes mine in the next and saves it.
    await page.getByRole("button", { name: "Save and go to filter.tsx" }).press("Enter");
    await title("filter.tsx");
    await page.locator(".conflict-card").first().waitFor({ timeout: 10_000 });
    await page.keyboard.press("1");
    await page.keyboard.press("Enter");
    await allFixed.getByRole("heading", { name: "All 4 files are fixed" }).waitFor({ timeout: 10_000 });
    expect(read("src/ui/filter.tsx") === "mine\n", "mine wasn't kept");
    await heading.getByText("4 of 4 fixed").waitFor({ timeout: 10_000 });
    await bar.getByText("All 4 files are fixed.").waitFor({ timeout: 10_000 });
    await dismissToast();
    await accessible("every conflict fixed");
    // Putting a conflict back goes back to its file.
    await file("filter.tsx").getByRole("button", { name: /^Put the conflict back/ }).click();
    await title("filter.tsx");
    await dismissToast();
    await file("filter.tsx").getByRole("button", { name: "Mine" }).click();
    await allFixed.waitFor({ timeout: 10_000 });
    await dismissToast();
    await allFixed.getByRole("button", { name: "Look over the changes" }).click();
    // From the first of them: the picture, the file that was deleted, then store.ts.
    await title("coin.png");
    await page.getByRole("button", { name: "Next file" }).click();
    await title("note.ts");
    await page.getByRole("button", { name: "Next file" }).click();
    await page.locator(".diff-row.added", { hasText: "const VERSION = 4;" }).waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await page.locator(".diff-view").waitFor({ state: "detached", timeout: 5000 });
  });

  await step("commits the merge with the message in the commit box", async () => {
    expect((await commit.innerText()) === "Commit merge", `the commit button says "${await commit.innerText()}"`);
    await page.getByLabel("Commit summary").fill("Merge version 4");
    await accessible("a merge with every conflict fixed");
    await bar.getByRole("button", { name: "Commit merge" }).click();
    await bar.waitFor({ state: "detached", timeout: 10_000 });
    expect(git(["rev-list", "--parents", "-1", "HEAD"]).split(" ").length === 3, "it isn't a merge");
    expect(git(["log", "-1", "--format=%s"]) === "Merge version 4", `committed as "${git(["log", "-1", "--format=%s"])}"`);
    await dismissToast();
  });

  await step("says which commit a rebase stopped at", async () => {
    git(["reset", "-q", "--hard", "HEAD~1"]);
    git(["switch", "-q", "smoke/version"]);
    stops("rebase", "main");
    await page.keyboard.press("F5");
    await bar.getByText("Commit 1 of 2: Version 4").waitFor({ timeout: 10_000 });
    const said = (await bar.locator(".operation-text").innerText()).replace(/\s+/g, " ").trim();
    expect(said === "Rebasing smoke/version onto main. Commit 1 of 2: Version 4", `the bar says "${said}"`);
    expect((await bar.locator(".operation-steps i").count()) === 2, "it doesn't show the two commits");
    // Opens the file to fix, from wherever you are.
    await bar.getByRole("button", { name: "Fix conflicts" }).click();
    await title("store.ts");
    // Mine is the commit being made again, though git writes main's lines first.
    const card = page.locator(".conflict-card").first();
    await card.locator(".mine .conflict-line", { hasText: "const VERSION = 4;" }).waitFor({ timeout: 10_000 });
    await card.locator(".mine .conflict-side-commit", { hasText: "Version 4 · Priya Nair" }).waitFor({ timeout: 10_000 });
    await card.locator(".theirs .conflict-line", { hasText: "const VERSION = 3;" }).waitFor({ timeout: 10_000 });
    await accessible("a rebase that stopped");
    await page.keyboard.press("Escape");
    await bar.getByRole("button", { name: "Abort rebase" }).click();
    await bar.waitFor({ state: "detached", timeout: 10_000 });
    await dismissToast();
  });
}
