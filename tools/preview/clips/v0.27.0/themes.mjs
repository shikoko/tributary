// 0.27.0's scene of the themes (see clips/v0.27.0.mjs).
import { BRISK, press, rest } from "./common.mjs";

/** A small window, 16:10: each theme redraws all of it, and the recording has to stay under 400 KB. */
const WINDOW = { width: 1080, height: 675 };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

export default {
  /**
   * Themes tried on from the View panel, the whole window in each. Then the Themes window: a
   * new accent makes a copy of Mocha, a click in the preview finds the colours there, and the
   * repository is in the new theme. Back to Tributary's own at the end.
   */
  async themes({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const view = page.getByRole("button", { name: "View options" });
    const panel = page.locator(".view-panel");
    const tile = (name) => panel.getByRole("radio", { name, exact: true });
    const themes = page.getByRole("alertdialog", { name: "Themes" });
    await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(900);
    await rest(page, CORNER);
    await record(
      page,
      { x: 0, y: 0, ...WINDOW },
      async () => {
        await pause(page, 500);
        await press(page, point, pause, view, 0);
        await panel.waitFor({ timeout: 5000 });
        await pause(page, 400);
        await point(page, tile("Catppuccin Latte"), { pace: BRISK });
        await pause(page, 1300);
        await press(page, point, pause, tile("Catppuccin Mocha"), 900);
        await press(page, point, pause, panel.getByRole("button", { name: "Preview and change colours…" }), 0);
        await themes.waitFor({ timeout: 5000 });
        await pause(page, 1100);
        // A new accent, typed as a code (the system's own colour window can't be recorded).
        await press(page, point, pause, themes.getByLabel("Accent, as a code").first(), 100);
        await page.keyboard.press("Control+a");
        for (const letter of "#94e2d5") {
          await page.keyboard.type(letter);
          await pause(page, 70);
        }
        await page.keyboard.press("Enter");
        await themes.getByRole("radio", { name: "My Mocha" }).waitFor({ timeout: 5000 });
        await pause(page, 1300);
        await press(page, point, pause, themes.locator(".theme-scene-label").first(), 1700);
        await press(page, point, pause, themes.locator("> .dialog-close"), 0);
        await themes.waitFor({ state: "detached", timeout: 5000 });
        await pause(page, 1500);
        await press(page, point, pause, view, 0);
        await panel.waitFor({ timeout: 5000 });
        await pause(page, 300);
        await press(page, point, pause, tile("Tributary Dark"), 600);
        await press(page, point, pause, view, 0);
        await panel.waitFor({ state: "detached", timeout: 5000 });
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 500);
      },
      { width: 960 },
    );
    await page.close();
  },
};
