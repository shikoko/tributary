// 0.27.0's scenes in the history (see clips/v0.27.0.mjs).
import { BRISK, press, rest } from "./common.mjs";

/** The size of a small laptop's window, 16:10. */
const WINDOW = { width: 1200, height: 750 };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

export default {
  /**
   * The branch labels moved under the messages from the View panel: the messages line up, and
   * have the width of the labels', author and date columns. A label still lights up its
   * branch's lanes. Then back in their column.
   */
  async "labels-under-the-message"({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const view = page.getByRole("button", { name: "View options" });
    const panel = page.locator(".view-panel");
    const heading = page.locator(".list-header .refs-heading");
    /**
     * The panel is taller than the window: a little way down it, to where the branch labels go.
     * Not with the wheel, whose turns can come late while the window is being recorded.
     */
    const toLabels = async () => {
      await point(page, panel.getByText("Lines bend"), { pace: BRISK });
      for (let top = 20; top <= 100; top += 20) {
        await panel.evaluate((element, top) => element.scrollTo(0, top), top);
        await pause(page, 40);
      }
      await pause(page, 300);
    };
    await heading.waitFor({ timeout: 15_000 });
    await page.waitForTimeout(900);
    await rest(page, CORNER);
    await record(page, { x: 0, y: 0, ...WINDOW }, async () => {
      await pause(page, 900);
      await press(page, point, pause, view, 0);
      await panel.waitFor({ timeout: 5000 });
      await pause(page, 500);
      await toLabels();
      await press(page, point, pause, panel.getByRole("button", { name: "Under message" }), 0);
      await heading.waitFor({ state: "detached", timeout: 5000 });
      await pause(page, 900);
      // Closed with its button (Esc would close the commit's details too).
      await press(page, point, pause, view, 0);
      await panel.waitFor({ state: "detached", timeout: 5000 });
      await pause(page, 1200);
      // A label under its message, pointed at: its branch's lanes light up.
      await point(page, page.locator(".commit-row .under-labels .ref-pill", { hasText: "themes" }).first(), { pace: BRISK });
      await page.locator(".commit-list.lane-lit").waitFor({ timeout: 5000 });
      await pause(page, 2000);
      // Back in their column.
      await press(page, point, pause, view, 0);
      await panel.waitFor({ timeout: 5000 });
      await pause(page, 200);
      await toLabels();
      await press(page, point, pause, panel.getByRole("button", { name: "Column", exact: true }), 0);
      await heading.waitFor({ timeout: 5000 });
      await pause(page, 500);
      await press(page, point, pause, view, 0);
      await panel.waitFor({ state: "detached", timeout: 5000 });
      await point(page, CORNER, { pace: BRISK });
      await pause(page, 500);
    }, { width: 960 });
    await page.close();
  },
};
