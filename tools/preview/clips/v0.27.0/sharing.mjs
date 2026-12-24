// 0.27.0's scene of sharing a theme (see clips/v0.27.0.mjs).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BRISK, press, rest } from "./common.mjs";

/** A small window, as the themes' own scene has: a new theme redraws all of it. */
const WINDOW = { width: 1080, height: 675 };
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** A theme someone made, as its file has it. */
const LANTERN = {
  tributaryTheme: 1,
  name: "Paper Lantern",
  startedFrom: "tributary-light",
  main: { background: "#fbf3e4", text: "#46382c", accent: "#a84a24", added: "#4f7326", removed: "#b23a2c", warnings: "#96610f" },
  colours: { "lane-main": "#c2531f", "lane-1": "#4f7326", "lane-2": "#8a4f9e", "lane-3": "#2c7a86" },
};

const FILE = "Paper Lantern.tributary-theme";
const ICON = readFileSync(new URL("../../../../src-tauri/icons/theme-file.svg", import.meta.url), "utf8");

/** A picture of the file under the pointer, as the system drags it: from here it can't be recorded. */
const hold = (page) =>
  page.evaluate(
    ([icon, name]) => {
      const file = document.createElement("div");
      file.id = "dragged-file";
      file.setAttribute("aria-hidden", "true");
      file.innerHTML = `${icon}<span></span>`;
      file.querySelector("span").textContent = name;
      file.style.cssText = "position: fixed; z-index: 2147483645; pointer-events: none; display: grid; justify-items: center; gap: 4px; width: 200px; margin: 6px 0 0 -100px; color: #fff; font: 13px/1.3 system-ui, sans-serif; text-shadow: 0 1px 3px #000; opacity: 0.94;";
      Object.assign(file.querySelector("svg").style, { width: "64px", height: "64px" });
      document.body.append(file);
      window.addEventListener("mousemove", (event) => Object.assign(file.style, { left: `${event.clientX}px`, top: `${event.clientY}px` }));
    },
    [ICON, FILE],
  );

export default {
  /**
   * A theme exported from the Share menu. Then someone else's, dropped on the window: it's in
   * the preview first, and in the whole window once it's added.
   */
  async sharing({ open, point, pause, demos, record }) {
    const page = await open(demos.notebook, WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const themes = page.getByRole("alertdialog", { name: "Themes" });
    const theirs = join(demos.notebook, "..", FILE);
    writeFileSync(theirs, JSON.stringify(LANTERN));
    const drag = (type, payload) => page.evaluate(([type, payload]) => window.__PREVIEW__.emit(`tauri://drag-${type}`, payload), [type, payload]);
    await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
    // A theme of one's own to share, made before the recording starts.
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Commands" }).locator("input").fill("themes");
    await page.keyboard.press("Enter");
    await themes.waitFor({ timeout: 5000 });
    await themes.getByRole("radio", { name: "Catppuccin Mocha" }).click();
    await themes.getByLabel("Accent", { exact: true }).first().fill("#94e2d5");
    await themes.getByRole("radio", { name: "My Mocha" }).waitFor({ timeout: 5000 });
    await page.evaluate((pick) => Object.assign(window.__PREVIEW__, { pick }), join(demos.notebook, "..", "My Mocha.tributary-theme"));
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(900);
    await rest(page, CORNER);
    await record(
      page,
      { x: 0, y: 0, ...WINDOW },
      async () => {
        await pause(page, 600);
        await press(page, point, pause, themes.getByRole("button", { name: "Share" }), 700);
        await press(page, point, pause, page.getByRole("menuitem", { name: "Export to a file…" }), 0);
        await page.locator(".toast", { hasText: "Exported My Mocha" }).waitFor({ timeout: 5000 });
        await pause(page, 1300);
        await page.locator(".toast").evaluate((toast) => toast.click());
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 400);
        await hold(page);
        await drag("enter", { paths: [theirs], position: CORNER });
        await point(page, { x: WINDOW.width / 2, y: WINDOW.height / 2 + 40 }, { pace: BRISK });
        await pause(page, 900);
        await page.evaluate(() => document.getElementById("dragged-file").remove());
        await drag("drop", { paths: [theirs], position: CORNER });
        await themes.locator(".theme-question").waitFor({ timeout: 5000 });
        await pause(page, 1700);
        await press(page, point, pause, themes.locator(".theme-question").getByRole("button", { name: "Add" }), 1200);
        await press(page, point, pause, themes.locator("> .dialog-close"), 0);
        await themes.waitFor({ state: "detached", timeout: 5000 });
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 1600);
      },
      { width: 880, fadeBack: true },
    );
    await page.close();
  },
};
