// 0.27.0's scene of the way back to the top of the history (see clips/v0.27.0.mjs).
import { execFileSync } from "node:child_process";
import { addOlderHistory, OLDER_BRANCH } from "../../demo/older.mjs";
import { press, rest } from "./common.mjs";

/** A small window, 16:10: each turn of the wheel redraws the whole list, which a big picture has no room for. */
const WINDOW = { width: 960, height: 600 };

export default {
  /**
   * A long way down the history, the round button shows in the corner. A commit is selected
   * there, then the button goes back to the top, with the commit's details still open.
   */
  async "back-to-top"({ open, point, pause, demos, record }) {
    addOlderHistory(demos.notebook, 150);
    // No cards over the commits the pointer passes.
    const page = await open(demos.notebook, { ...WINDOW, storage: { "tributary.previews": false } });
    const list = page.locator(".list-scroller");
    const button = page.getByRole("button", { name: "Back to top" });
    await page.locator(".details").waitFor({ timeout: 15_000 });
    await page.waitForTimeout(900);
    const box = await list.boundingBox();
    const middle = { x: box.x + box.width * 0.55, y: box.y + box.height * 0.5 };
    await rest(page, middle);
    await record(page, { x: 0, y: 0, ...WINDOW }, async () => {
      await pause(page, 700);
      // Down the list, faster, then slower.
      for (let turn = 0; turn < 6; turn++) {
        await page.mouse.wheel(0, 120 + 560 * Math.sin((Math.PI * turn) / 5));
        await pause(page, 110);
      }
      await button.waitFor({ timeout: 5000 });
      await pause(page, 500);
      await press(page, point, pause, middle, 900);
      await press(page, point, pause, button, 0);
      await button.waitFor({ state: "detached", timeout: 5000 });
      await pause(page, 1500);
      await point(page, middle);
      await pause(page, 400);
    }, { fadeBack: true, width: 800 });
    await page.close();
    execFileSync("git", ["-C", demos.notebook, "branch", "-D", OLDER_BRANCH]);
  },
};
