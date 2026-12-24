// 0.27.0's scene of the portable version for Windows (see clips/v0.27.0.mjs).
import { BRISK, press, rest } from "./common.mjs";

/** A small window, so the update window is big in the picture. */
const WINDOW = { width: 960, height: 600 };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** The next version, as the portable version is offered it. */
const UPDATE = {
  version: "0.28.0",
  current: "0.27.0",
  notes: "## New\n- Sort the branches in the sidebar by date\n\n## Better\n- Opening a big repository is faster\n- The commit message box keeps its height",
  date: null,
  portable: "https://github.com/shikoko/tributary/releases/download/v0.28.0/Tributary_0.28.0_x64-portable.zip",
};

export default {
  /**
   * The portable version says there's a new one: Update, in the tab bar, opens the window with
   * what's new and how to change to it, whose Download gets the .zip in the browser.
   */
  async portable({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, { ...WINDOW, version: UPDATE.current, fakes: { update: UPDATE } });
    try {
      const pill = page.locator(".update-pill");
      const dialog = page.locator(".dialog", { hasText: "Tributary 0.28.0 is available" });
      await pill.waitFor({ timeout: 20_000 });
      // The message that says so too is over the list, and goes by itself: not in the picture.
      await page.addStyleTag({ content: ".toast { display: none; }" });
      await page.waitForTimeout(900);
      await rest(page, CORNER);
      await record(page, { x: 0, y: 0, ...WINDOW }, async () => {
        await pause(page, 900);
        await press(page, point, pause, pill, 0);
        await dialog.waitFor({ timeout: 5000 });
        await pause(page, 2400);
        await press(page, point, pause, dialog.getByRole("button", { name: "Download" }), 1100);
        await press(page, point, pause, dialog.getByRole("button", { name: "Later" }), 0);
        await dialog.waitFor({ state: "detached", timeout: 5000 });
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 1000);
      });
    } finally {
      await page.close();
    }
  },
};
