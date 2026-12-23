// The smoke test's graph steps, continued: the button back to the top, from far down a long history.
import { execFileSync } from "node:child_process";
import { addOlderHistory, OLDER_BRANCH } from "../../../demo/older.mjs";

/** Runs among `graph.mjs`'s steps, on the same window and demos. */
export default async function ({ demos, page, step, accessible, expect, still, restoreSize, scrollList }) {
  const list = page.locator(".list-scroller");
  // By its name: hidden, it isn't there for a screen reader, nor for this.
  const button = page.getByRole("button", { name: "Back to top" });
  const older = page.locator(".sidebar .sidebar-name", { hasText: /first-version$/ });
  const scrolled = () => list.evaluate((element) => element.scrollTop);
  /** Scrolls to `screens` of the list from its top. */
  const scrollTo = (screens) => list.evaluate((element, screens) => element.scrollTo(0, screens * element.clientHeight), screens);
  const atTheTop = async (how) => {
    await button.waitFor({ state: "detached", timeout: 5000 });
    await page.waitForFunction(() => document.querySelector(".list-scroller").scrollTop === 0, null, { timeout: 5000 }).catch(() => {});
    expect((await scrolled()) === 0, `${how}, the list stopped ${await scrolled()}px from its top`);
    const focused = await page.evaluate(() => document.activeElement?.className ?? "nothing");
    expect(focused === "list-scroller", `${how}, the focus is on "${focused}", not the list`);
  };

  addOlderHistory(demos.notebook, 150);
  try {
    await page.keyboard.press("F5");
    await older.waitFor({ timeout: 15_000 });

    await step("goes back to the top of a long history, and leaves the selected commit selected", async () => {
      expect((await button.count()) === 0, "the button is there at the top");
      await scrollTo(1);
      await still();
      expect((await button.count()) === 0, "the button is there a screen down, where scrolling back is as quick");
      // The pointer rests on a label as the list jumps: with the label gone, its lane goes out.
      await scrollTo(0);
      await page.locator(".commit-row .ref-pill", { hasText: "feature/themes" }).first().hover();
      const lit = page.locator(".commit-list.lane-lit");
      await lit.waitFor({ timeout: 5000 });
      await scrollTo(4);
      await lit.waitFor({ state: "detached", timeout: 5000 });
      await button.waitFor({ timeout: 5000 });
      // A commit down here, selected: its details stay open at the top.
      const box = await list.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const commit = page.locator(".commit-row.selected");
      await commit.waitFor({ timeout: 5000 });
      const summary = await commit.locator(".summary").innerText();
      const details = page.locator(".details", { hasText: summary }).first();
      await details.waitFor({ timeout: 5000 });
      await page.mouse.move(5, 5);
      await accessible("the commit list, scrolled far down");
      // In the corner, clear of the scrollbar and the marks beside it.
      const [at, within] = await Promise.all([button.boundingBox(), list.evaluate((element) => ({ right: element.getBoundingClientRect().left + element.clientWidth, bottom: element.getBoundingClientRect().bottom }))]);
      const gaps = [within.right - (at.x + at.width), within.bottom - (at.y + at.height)];
      expect(gaps.every((gap) => gap >= 6 && gap <= 20), `the button is ${gaps[0]}px from the scrollbar and ${gaps[1]}px from the bottom`);
      await button.click();
      await atTheTop("clicked");
      expect(await details.isVisible(), `"${summary}" isn't selected any more`);
      // The arrow keys carry on from the selected commit, further down.
      await page.keyboard.press("ArrowDown");
      await page.waitForFunction(() => document.querySelector(".list-scroller").scrollTop > 0, null, { timeout: 5000 });
    });

    await step("goes back to the top from the keyboard, without gliding when the system asks for less motion", async () => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      try {
        await scrollList("end");
        await button.waitFor({ timeout: 5000 });
        await button.focus();
        // Where the list is in the moment the button is pressed: a glide would only have started.
        await list.evaluate((element) => {
          element.addEventListener("scroll", () => (element.dataset.first ??= String(element.scrollTop)), { once: true });
        });
        await page.keyboard.press("Enter");
        await atTheTop("pressed");
        const first = await list.evaluate((element) => {
          const { first } = element.dataset;
          delete element.dataset.first;
          return first;
        });
        expect(first === "0", `it scrolled by ${first}px first`);
      } finally {
        await page.emulateMedia({ reducedMotion: null });
      }
    });

    await step("keeps the button back to the top in the list in the smallest window, with compact rows too", async () => {
      const size = page.viewportSize();
      const view = page.getByRole("button", { name: "View options" });
      const choose = async (rows) => {
        await view.click();
        await page.locator(".view-panel").getByRole("button", { name: rows }).click();
        await view.click();
        await page.locator(".view-panel").waitFor({ state: "detached", timeout: 5000 });
      };
      await page.setViewportSize({ width: 900, height: 560 });
      try {
        for (const rows of ["Compact", "Roomy"]) {
          await choose(rows);
          await scrollTo(4);
          await button.waitFor({ timeout: 5000 });
          await still();
          const [at, inside] = await Promise.all([button.boundingBox(), list.boundingBox()]);
          expect(at.x >= inside.x && at.x + at.width <= inside.x + inside.width && at.y >= inside.y && at.y + at.height <= inside.y + inside.height, `with ${rows.toLowerCase()} rows, the button is outside the list`);
          await button.click();
          await atTheTop(`with ${rows.toLowerCase()} rows`);
        }
      } finally {
        await restoreSize(size);
      }
    });
  } finally {
    execFileSync("git", ["-C", demos.notebook, "branch", "-D", OLDER_BRANCH]);
    await scrollList("start");
    await page.keyboard.press("F5");
    await older.waitFor({ state: "detached", timeout: 15_000 });
  }
}
