// 0.27.0's scene of the marks beside the scrollbar (see clips/v0.27.0.mjs).
import { execFileSync } from "node:child_process";
import { addOlderHistory, OLDER_BRANCH } from "../../demo/older.mjs";
import { BRISK, rest } from "./common.mjs";

/** A branch far down the older history, to go to. */
const FAR = "release/0.1";
/** A small window, 16:10: each jump redraws the whole list, which a big picture has no room for. */
const WINDOW = { width: 960, height: 600 };

export default {
  /**
   * A branch's mark beside the scrollbar is pointed at, which says what it is, then clicked:
   * the list goes straight to the branch's commit. Then back up to another's.
   */
  async "click-a-mark"({ open, point, pause, demos, record }) {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args]);
    addOlderHistory(demos.notebook, 150);
    git("branch", FAR, `${OLDER_BRANCH}~85`);
    const page = await open(demos.notebook, { ...WINDOW, storage: { "tributary.previews": false }, scrollbars: true });
    await page.locator(".details").waitFor({ timeout: 15_000 });
    await page.waitForTimeout(900);
    const box = await page.locator(".list-scroller").boundingBox();
    const middle = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.6 };
    /** Where the mark of the branch whose label says `branch` is down the strip: its row is looked for down the list, a screen at a time. */
    const markOf = (branch) => page.evaluate(async (branch) => {
      const list = document.querySelector(".list-scroller");
      const at = list.getBoundingClientRect();
      let row;
      for (let screen = 0; !row && screen * list.clientHeight < list.scrollHeight; screen++) {
        list.scrollTop = screen * list.clientHeight;
        await new Promise((done) => setTimeout(done, 100));
        row = [...list.querySelectorAll(".ref-pill")].find((pill) => pill.textContent.includes(branch))?.closest(".commit-row");
      }
      const { top, height } = row.getBoundingClientRect();
      const y = at.top + ((top + height / 2 - at.top + list.scrollTop) * list.clientHeight) / list.scrollHeight;
      list.scrollTop = 0;
      return { x: at.right - 6, y };
    }, branch);
    const far = await markOf(FAR);
    const near = await markOf("/themes");
    await page.waitForTimeout(300);
    const click = async (mark) => {
      await point(page, mark, { pace: BRISK });
      await pause(page, 900);
      await page.mouse.click(mark.x, mark.y);
      await pause(page, 1700);
    };
    await rest(page, middle);
    await record(page, { x: 0, y: 0, ...WINDOW }, async () => {
      await pause(page, 500);
      await click(far);
      await click(near);
      await point(page, middle, { pace: BRISK });
      await pause(page, 500);
    }, { fadeBack: true, width: 1000 });
    await page.close();
    git("branch", "-D", FAR, OLDER_BRANCH);
  },
};
