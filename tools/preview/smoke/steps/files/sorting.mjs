// The smoke test: the order of a long list of files, chosen in its filter box (a part of
// files.mjs, on the studio demo).
import { mkdirSync, rmSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Picks `name` in the menu of the order the files are in. */
async function pick(page, name) {
  await page.locator(".details .file-sort").click();
  await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
  await page.getByRole("menu").waitFor({ state: "detached", timeout: 5000 });
}

const namesOf = (list) => list.locator(".file:not(.file-folder) .file-name").allInnerTexts();

/** The huge commit's 2,400 files, shown in its details. */
export async function sortedCommit({ page, step, accessible, expect }) {
  await step("puts a huge commit's files in another order, in the list, the tree and the Changes tab", async () => {
    const files = page.locator(".details .files");
    const first = async (name) => files.locator(".file:not(.file-folder)").first().filter({ hasText: name }).waitFor({ timeout: 5000 });
    await first("Instance_0000.json");
    await pick(page, "Name");
    await pick(page, "Z to A");
    await first("Instance_0599.json");
    expect((await files.locator(".file-sort").innerText()) === "Name", "the button doesn't say Name");
    await files.getByRole("button", { name: "Tree", exact: true }).click();
    const folder = files.locator(".file-folder-name").nth(1);
    await folder.filter({ hasText: "Level04" }).waitFor({ timeout: 5000 });
    await files.getByRole("button", { name: "List", exact: true }).click();
    await pick(page, "Size");
    const bigToSmall = () => {
      const sizes = [...document.querySelectorAll(".details .files .file-size")].map((size) => parseFloat(size.textContent));
      return sizes.length > 20 && sizes.every((size, at) => at === 0 || size <= sizes[at - 1]);
    };
    await page.waitForFunction(bigToSmall, null, { timeout: 5000 }).catch(async () => expect(false, `sizes ${(await files.locator(".file-size").allInnerTexts()).join(", ")}`));
    // Git doesn't keep when a commit's files were changed.
    await page.locator(".details .file-sort").click();
    const orders = await page.getByRole("menuitemcheckbox").allInnerTexts();
    expect(orders.join() === "Path,Name,Size,Type,Status,Largest first,Smallest first", `the menu has ${orders.join()}`);
    await accessible("the menu of the order files are in");
    await page.keyboard.press("Escape");
    const listed = (await namesOf(files)).slice(0, 5);
    // The next file, from the first one's changes, is the next in the list.
    await files.locator(".file").first().click();
    const view = page.locator(".diff-view");
    await view.waitFor({ timeout: 10_000 });
    await page.keyboard.press("]");
    await files.locator(".file.shown").filter({ hasText: listed[1] }).waitFor({ timeout: 5000 });
    expect((await files.locator(".file").evaluateAll((rows) => rows.findIndex((row) => row.classList.contains("shown")))) === 1, "the next file isn't the second in the list");
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // And the Changes tab has them in the same order, with the same choice over them.
    const panel = page.locator(".details");
    await panel.getByRole("button", { name: /^Changes/ }).click();
    const changes = panel.locator(".commit-changes .changes-file");
    await changes.first().waitFor({ timeout: 10_000 });
    expect((await changes.first().innerText()).includes(listed[0]), `the Changes tab starts with ${(await changes.first().innerText()).split("\n")[0]}, not ${listed[0]}`);
    expect((await panel.locator(".file-sort").innerText()) === "Size", "the Changes tab doesn't say Size");
    await panel.getByRole("button", { name: "Details", exact: true }).click();
    await pick(page, "Path");
    await first("Instance_0000.json");
  });
}

/** Your changes, with a dozen new files among them. */
export async function sortedChanges({ page, demos, step, accessible, expect }) {
  await step("puts your changes in order by size, and by when they last changed", async () => {
    const folder = join(demos.studio, "Sorting");
    mkdirSync(folder);
    const now = Date.now() / 1000;
    // 1.dat is the smallest and changed last; 12.dat is the biggest and changed first.
    const numbers = Array.from({ length: 12 }, (_, index) => index + 1);
    for (const n of numbers) {
      const file = join(folder, `${n}.dat`);
      writeFileSync(file, `File ${n}\n`);
      truncateSync(file, n * 1_000_000);
      utimesSync(file, now - n * 600, now - n * 600);
    }
    // Your changes are read again when the window gets the focus, at most every 2 seconds.
    const lookAgain = async (done) => {
      for (let tries = 0; tries < 30 && !(await done()); tries++) {
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await page.waitForTimeout(500);
      }
    };
    const added = page.locator(".details .file", { hasText: ".dat" });
    try {
      await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
      const files = page.locator(".details section.files").last();
      await lookAgain(async () => (await added.count()) > 0);
      await page.locator(".details").getByLabel("Filter files by name or folder").fill("sorting/");
      const inOrder = async (wanted, what) => {
        const names = wanted.map((n) => `${n}.dat`).join();
        await page
          .waitForFunction((names) => [...document.querySelectorAll(".details section.files:last-of-type .file-name")].map((name) => name.textContent).join() === names, names, { timeout: 10_000 })
          .catch(async () => expect(false, `${what}: ${(await namesOf(files)).join()}, not ${names}`));
      };
      const backwards = [...numbers].reverse();
      await pick(page, "Size");
      await inOrder(backwards, "the biggest first");
      await pick(page, "Smallest first");
      await inOrder(numbers, "the smallest first");
      await pick(page, "Last changed");
      await inOrder(numbers, "the newest first");
      expect((await files.locator(".file-when").first().innerText()) === "10 min. ago", "the first file doesn't say when it changed");
      await accessible("your changes by when they last changed");
      await pick(page, "Oldest first");
      await inOrder(backwards, "the oldest first");
      await pick(page, "Path");
    } finally {
      await page.locator(".details").getByLabel("Filter files by name or folder").fill("").catch(() => {});
      rmSync(folder, { recursive: true, force: true });
      await lookAgain(async () => (await added.count()) === 0);
      expect((await added.count()) === 0, "the files are still listed");
    }
  });
}
