// The smoke test: how big changed files are, below their names, and a folder's counts beside its
// name (a part of files.mjs, on the studio demo).
import { statSync } from "node:fs";
import { join } from "node:path";

/** As the app writes a size (formatBytes in src/lib/format.ts). */
function written(bytes) {
  if (bytes < 1000) return `${bytes} bytes`;
  const [value, unit] = bytes < 1_000_000 ? [bytes / 1000, "KB"] : [bytes / 1_000_000, "MB"];
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")} ${unit}`;
}

/** How high each row of `files` is drawn, folders and files apart, once each. */
const heights = (files) => files.locator(".file-list").evaluate((list) => {
  const of = (rows) => [...new Set([...rows].map((row) => row.getBoundingClientRect().height))];
  return { folders: of(list.querySelectorAll(".file-folder")), files: of(list.querySelectorAll(".file:not(.file-folder)")) };
});

/** Your changes, right after they're shown. */
export async function changedSizes({ page, demos, step, accessible, expect }) {
  await step("shows how big each changed file is, below its name", async () => {
    const files = page.locator(".details section.files").last();
    await files.locator(".file-size").first().waitFor({ timeout: 10_000 });
    const rows = await files.locator(".file").evaluateAll((all) =>
      all.map((row) => ({
        path: row.title.split("\n")[0].replace(/^\w+: /, ""),
        size: row.querySelector(".file-size")?.innerText.replace(/\s+/g, " "),
        amber: row.querySelector(".file-size")?.classList.contains("heavy"),
        below: row.querySelector(".file-size")?.getBoundingClientRect().top >= row.querySelector(".file-name").getBoundingClientRect().bottom - 2,
      })),
    );
    let total = 0;
    for (const { path, size, amber, below } of rows) {
      const { size: bytes } = statSync(join(demos.studio, path));
      total += bytes;
      expect(size?.endsWith(written(bytes)), `${path} says "${size}", and is ${written(bytes)}`);
      expect(below, `${path}'s size isn't below its name`);
      expect(amber === bytes >= 10_000_000, `${path} (${size}) ${amber ? "is" : "isn't"} amber`);
    }
    expect(rows.some((row) => row.amber), "no big file outside Git LFS among them");
    expect(rows.some((row) => row.size.includes("→")), `none went from one size to another: ${rows.map((row) => row.size).join(", ")}`);
    const heading = (await files.locator("h3").innerText()).replace(/\s+/g, " ");
    expect(heading.includes(`${rows.length} files · ${written(total)}`), `the heading says "${heading}", not ${written(total)}`);
    await accessible("your changes, with their sizes");
  });

  await step("has a folder's counts beside its name in the tree, with the size of what's in it", async () => {
    const panel = page.locator(".details");
    await panel.getByRole("button", { name: "Tree", exact: true }).click();
    const folders = panel.locator("section.files").last().locator(".file-folder");
    await folders.first().waitFor({ timeout: 5000 });
    const seen = await folders.evaluateAll((all) =>
      all.map((folder) => {
        const [name, counts] = [folder.querySelector(".file-folder-name"), folder.querySelector(".file-folder-counts")];
        return { name: name.textContent, gap: counts.getBoundingClientRect().left - name.getBoundingClientRect().right, counts: counts.innerText };
      }),
    );
    for (const { name, gap } of seen) expect(gap >= 0 && gap <= 12, `the counts are ${gap}px from ${name}`);
    expect(seen.some(({ counts }) => /\d (MB|KB|bytes)$/.test(counts)), `no total: ${seen.map(({ counts }) => counts).join(", ")}`);
    const high = await heights(panel.locator("section.files").last());
    expect(high.folders.join() === "26" && high.files.join() === "42", `rows are ${JSON.stringify(high)} high`);
    await accessible("your changes as a tree, with their sizes");
    await panel.getByRole("button", { name: "List", exact: true }).click();
    await folders.first().waitFor({ state: "detached", timeout: 5000 });
  });
}

/** The huge commit: only the rows on screen are drawn, so each has to be as high as it's counted. */
export async function manySizes({ page, step, expect }) {
  await step("keeps a huge commit's rows in place while scrolling, with their sizes", async () => {
    const files = page.locator(".details .files");
    const scroller = page.locator(".details-scroll");
    for (const layout of ["List", "Tree"]) {
      await files.getByRole("button", { name: layout, exact: true }).click();
      await scroller.evaluate((element) => element.scrollTo(0, 0));
      await files.locator(".file-size").first().waitFor({ timeout: 10_000 });
      const height = () => files.locator(".file-list").evaluate((list) => Math.round(list.getBoundingClientRect().height));
      const before = await height();
      expect(layout === "List" ? before === 2400 * 42 : before > 2400 * 42, `the ${layout} is ${before}px high`);
      for (const part of [0.5, 1, 0.25]) {
        await scroller.evaluate((element, part) => element.scrollTo(0, (element.scrollHeight - element.clientHeight) * part), part);
        // What's on screen is rows, from the top of the view to its bottom, and not the room kept for them.
        await page.waitForFunction(() => {
          const box = document.querySelector(".details-scroll").getBoundingClientRect();
          return [0.2, 0.5, 0.8].every((at) => document.elementFromPoint(box.left + box.width / 2, box.top + box.height * at)?.closest(".file"));
        }, null, { timeout: 5000 });
        const now = await height();
        expect(now === before, `the ${layout} went from ${before}px to ${now}px high, scrolled to ${part}`);
      }
    }
    await files.getByRole("button", { name: "List", exact: true }).click();
    await scroller.evaluate((element) => element.scrollTo(0, 0));
  });
}
