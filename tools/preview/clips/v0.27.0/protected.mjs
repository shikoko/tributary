// 0.27.0's scene of a protected branch's shield (see clips/v0.27.0.mjs).
import { BRISK, press, rest } from "./common.mjs";

/** The size of a small laptop's window, 16:10: the sidebar and the history, with room for a branch's menus. */
const WINDOW = { width: 1200, height: 750 };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

export default {
  /**
   * feature/themes protected from its right-click menu: a shield takes the place of its icon,
   * in the sidebar and on its label in the history, and its menu starts by saying what that
   * does. Then unprotected again.
   */
  async "protected-branches"({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, WINDOW);
    const row = page.locator(".sidebar .sidebar-item", { has: page.locator(".sidebar-name", { hasText: /^themes$/ }) }).first();
    const shield = row.locator(".sidebar-icon[title*='is protected']");
    const menu = page.locator(".context-menu").first();
    const more = menu.locator(".menu-item", { hasText: /^Rename, protect or delete/ });
    const openMenu = async () => {
      await point(page, row, { dx: -40, pace: BRISK });
      await pause(page, 200);
      await page.mouse.click(page.pointerAt.x, page.pointerAt.y, { button: "right" });
      await menu.waitFor({ timeout: 5000 });
    };
    const pick = async (name) => {
      await press(page, point, pause, more, 0);
      const item = page.getByRole("menuitem", { name, exact: true });
      await item.waitFor({ timeout: 5000 });
      await pause(page, 500);
      // Along the row first, then down, so that the pointer doesn't cross the menu's other items.
      const [from, to] = [page.pointerAt, await item.boundingBox()];
      await point(page, { x: to.x + 30, y: from.y }, { pace: BRISK });
      await press(page, point, pause, item, 0);
      await menu.waitFor({ state: "detached", timeout: 5000 });
    };
    await row.waitFor({ timeout: 15_000 });
    await page.getByRole("button", { name: "Close details" }).click();
    await page.waitForTimeout(900);
    await rest(page, CORNER);
    await record(page, { x: 0, y: 0, ...WINDOW }, async () => {
      await pause(page, 900);
      await openMenu();
      await pause(page, 500);
      await pick("Protect feature/themes");
      await shield.waitFor({ timeout: 5000 });
      await point(page, CORNER, { pace: BRISK });
      await pause(page, 1600);
      await openMenu();
      await menu.locator(".menu-note").waitFor({ timeout: 5000 });
      await pause(page, 2200);
      await pick("Unprotect feature/themes");
      await shield.waitFor({ state: "detached", timeout: 5000 });
      await point(page, CORNER, { pace: BRISK });
      await pause(page, 700);
    }, { width: 960 });
    await page.close();
  },
};
