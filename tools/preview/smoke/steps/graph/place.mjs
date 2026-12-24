// The smoke test's graph steps, continued: what's on screen stays put, far down a long history, when branches go and come back.
import { execFileSync } from "node:child_process";
import { OLDER_BRANCH } from "../../../demo/older.mjs";
import { withOlderHistory } from "./older.mjs";

const MAYA = { GIT_AUTHOR_NAME: "Maya Chen", GIT_AUTHOR_EMAIL: "maya@example.com", GIT_COMMITTER_NAME: "Maya Chen", GIT_COMMITTER_EMAIL: "maya@example.com" };

/** Runs among `graph.mjs`'s steps, on the same window and demos. */
export default async function (context) {
  const { demos, page, step, expect, still, dismissToast, scrollList, openStudio } = context;
  const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
  const list = page.locator(".list-scroller");
  const inSidebar = (name) => page.locator(".sidebar .sidebar-name", { hasText: new RegExp(`^${name}$`) });
  const label = (name) => page.locator(".commit-row .ref-pill", { hasText: name }).first();

  /** A branch called `name` with three commits of its own, made just after the commit it starts from. */
  const addBranch = (name, start) => {
    const when = Number(git("log", "-1", "--format=%ct", start));
    let tip = git("rev-parse", start);
    for (let index = 1; index <= 3; index++) {
      const date = `${when + index * 60} +0100`;
      tip = execFileSync("git", ["-C", demos.notebook, "commit-tree", `${tip}^{tree}`, "-p", tip, "-m", `Try ${name}, part ${index}`], { encoding: "utf8", env: { ...process.env, ...MAYA, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).trim();
    }
    git("branch", "-f", name, tip);
  };
  /** The commits on screen, each with how far down the list's view its row is. */
  const onScreen = () =>
    list.evaluate((element) => {
      const { top, height } = element.getBoundingClientRect();
      return [...element.querySelectorAll(".commit-row")]
        .map((row) => ({ id: row.id, summary: row.querySelector(".summary").textContent, at: Math.round(row.getBoundingClientRect().top - top) }))
        .filter((row) => row.at >= 0 && row.at < height - 40)
        .sort((a, b) => a.at - b.at);
    });
  const scrollTo = async (screens) => {
    await list.evaluate((element, screens) => element.scrollTo(0, screens * element.clientHeight), screens);
    await still();
  };
  /** Fails unless the commits of `before` that are still listed are where they were: `which` of them, or all. */
  const stayed = async (before, how, which = () => true) => {
    await still();
    const now = new Map((await onScreen()).map((row) => [row.id, row.at]));
    for (const row of before.filter(which)) expect(now.get(row.id) === row.at, `${how}, "${row.summary}" went from ${row.at}px down the list to ${now.has(row.id) ? `${now.get(row.id)}px` : "out of view"}`);
  };
  /** Deletes the branch whose label or place in the sidebar is `target`, from its menu. */
  const deleteFrom = async (target, name) => {
    await target.click({ button: "right" });
    await page.locator(".menu-item", { hasText: /^Rename, protect or delete/ }).click();
    await page.getByRole("menuitem", { name: `Delete ${name}…`, exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    // Once it has said which commits go with it: before that, it asks again.
    await dialog.getByText(`Try ${name}, part 3`).waitFor({ timeout: 10_000 });
    await dialog.getByRole("button", { name: "Delete branch" }).click();
    await page.locator(".toast", { hasText: `Deleted branch ${name}` }).waitFor({ timeout: 15_000 });
    await inSidebar(name).waitFor({ state: "detached", timeout: 15_000 });
  };
  const undo = async (name) => {
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    await inSidebar(name).waitFor({ timeout: 15_000 });
  };

  const steps = async () => {
    addBranch("spike-above", "main");
    addBranch("spike-here", `${OLDER_BRANCH}~40`);
    await page.keyboard.press("F5");
    await inSidebar("spike-here").waitFor({ timeout: 15_000 });

    await step("leaves the graph where it is when a branch further up is deleted from the sidebar, and when it's back", async () => {
      await page.locator(".commit-row", { hasText: "Fix the note counter in the sidebar" }).first().click();
      const details = page.locator(".details", { hasText: "Fix the note counter in the sidebar" }).first();
      await details.waitFor({ timeout: 5000 });
      await scrollTo(3);
      const before = await onScreen();
      expect(before.length > 10, `only ${before.length} commits are on screen`);
      await deleteFrom(inSidebar("spike-above"), "spike-above");
      await stayed(before, "with the branch deleted");
      await undo("spike-above");
      await stayed(before, "with the branch back");
      expect(await details.isVisible(), "the selected commit isn't selected any more");
      await dismissToast();
    });

    await step("leaves the graph where it is when the selected commit goes with its branch, and selects the one after it", async () => {
      const own = page.locator(".commit-row", { hasText: "Try spike-here, part" });
      for (let screens = 1; (await own.count()) < 3 && screens < 12; screens++) await scrollTo(screens);
      await own.nth(1).scrollIntoViewIfNeeded();
      await own.nth(1).click();
      await still();
      const before = await onScreen();
      const [first, last] = [before.findIndex((row) => row.summary.startsWith("Try spike-here")), before.findLastIndex((row) => row.summary.startsWith("Try spike-here"))];
      expect(first > 0 && last === first + 2 && before.length > last + 1, `the branch's commits are rows ${first} to ${last} of the ${before.length} on screen`);
      await deleteFrom(label("spike-here"), "spike-here");
      await stayed(before, "with the branch deleted", (row) => before.indexOf(row) < first);
      const selected = await page.locator(".commit-row.selected").evaluateAll((rows) => rows.map((row) => row.id));
      expect(selected.join() === before[last + 1].id, `selected: ${selected.join() || "nothing on screen"}, not "${before[last + 1].summary}"`);
      await undo("spike-here");
      await stayed(before, "with the branch back");
      await dismissToast();
    });

    await step("leaves the graph where it is, with nothing selected, when it's loaded again", async () => {
      await scrollTo(3);
      await list.focus();
      await page.keyboard.press("Escape");
      await page.locator(".details").waitFor({ state: "detached", timeout: 5000 });
      await still();
      const before = await onScreen();
      // A branch comes in above, and goes.
      addBranch("spike-later", "main");
      await page.keyboard.press("F5");
      await inSidebar("spike-later").waitFor({ timeout: 15_000 });
      await stayed(before, "with a branch more");
      git("branch", "-D", "spike-later");
      await page.keyboard.press("F5");
      await inSidebar("spike-later").waitFor({ state: "detached", timeout: 15_000 });
      await stayed(before, "with it gone");
      expect((await page.locator(".details").count()) === 0, "a commit was selected");
    });

    await step("comes back to a repository's tab where its graph was left, and to a branch picked again", async () => {
      await scrollList("start");
      await inSidebar("main").click();
      await scrollTo(4);
      const before = await onScreen();
      const length = await list.evaluate((element) => element.scrollHeight);
      await openStudio();
      await page.locator(".tab", { hasText: /^notebook$/ }).dispatchEvent("mousedown", { button: 0 });
      await inSidebar("spike-here").waitFor({ timeout: 15_000 });
      // With its uncommitted changes, which load after the graph.
      await page.waitForFunction((length) => document.querySelector(".list-scroller").scrollHeight === length, length, { timeout: 15_000 });
      await stayed(before, "back in the tab");
      // main's commit is still the one selected: picking main goes to it all the same.
      await inSidebar("main").click();
      await page.locator(".commit-row.selected .ref-pill", { hasText: "main" }).first().waitFor({ timeout: 5000 });
    });
  };

  await withOlderHistory(context, async () => {
    try {
      await steps();
    } finally {
      for (const name of ["spike-above", "spike-here", "spike-later"]) if (git("branch", "--list", name)) git("branch", "-D", name);
    }
  });
}
