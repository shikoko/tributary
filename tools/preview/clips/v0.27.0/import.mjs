// 0.27.0's scene of importing settings (see clips/v0.27.0.mjs).
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BRISK, press, rest } from "./common.mjs";

/** A small window, 16:10: importing redraws all of it, and the recording has to stay under 400 KB. */
const WINDOW = { width: 1080, height: 675 };
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** The settings of another computer: a theme, a custom command and an identity, and a few choices. */
const SETTINGS = {
  appearance: {
    theme: "dark",
    darkTheme: "own-1",
    ownThemes: [{ id: "own-1", name: "Harbour", start: "tributary-dark", main: { background: "#0f1d24", accent: "#2dc4b6" }, set: { "--lane-main": "#f0b35a", "--lane-0": "#2dc4b6", "--lane-1": "#8fb8ff" }, aside: [] }],
  },
  customCommands: [{ id: "rider", name: "Open in Rider", kind: "run", program: "rider", args: ["{folder}"], places: ["open", "palette"], repositories: [], quiet: true, confirm: true, direct: false }],
  identities: [{ id: "personal", label: "Personal", name: "Maya Chen", email: "maya@example.com", signing: "usual", signingKey: null, sshKey: null, accounts: [] }],
  "rows.compact": true,
  "fetch.minutes": 15,
};

/** Keeps the appearance when the window reloads, which `open` sets on every load. */
const keepAppearance = () => {
  const kept = sessionStorage.getItem("appearance");
  if (kept) localStorage.setItem("tributary.appearance", kept);
  addEventListener("pagehide", () => sessionStorage.setItem("appearance", localStorage.getItem("tributary.appearance")));
};

export default {
  /**
   * A file of settings, and what it would change before anything does: the window now and
   * after importing in the Appearance row, and Fetching left out. Then it's imported, and
   * Undo puts everything back.
   */
  async import({ open, point, pause, demos, record }) {
    const file = join(dirname(demos.notebook), "tributary-settings.json");
    writeFileSync(file, JSON.stringify({ app: "Tributary", version: 1, exported: "2026-12-14T10:00:00.000Z", settings: Object.fromEntries(Object.entries(SETTINGS).map(([key, value]) => [key, JSON.stringify(value)])) }));
    const page = await open(demos.notebook, WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(keepAppearance);
    await page.evaluate(keepAppearance);
    await page.evaluate((file) => void (window.__PREVIEW__.pick = file), file);
    const settings = page.locator(".settings-window");
    const row = (name) => settings.getByRole("region", { name, exact: true });
    await page.keyboard.press("Control+,");
    await settings.getByRole("tab", { name: "Export and import" }).click();
    await page.waitForTimeout(600);
    await rest(page, CORNER);
    await record(
      page,
      { x: 0, y: 0, ...WINDOW },
      async () => {
        await pause(page, 500);
        await press(page, point, pause, settings.getByRole("button", { name: "Import from a file…" }), 1500);
        await press(page, point, pause, row("Appearance").getByRole("button"), 0);
        await settings.locator(".settings-panel").evaluate((panel) => panel.scrollTo(0, panel.scrollHeight));
        await pause(page, 2400);
        await press(page, point, pause, row("Fetching").getByRole("checkbox"), 900);
        await press(page, point, pause, settings.getByRole("button", { name: "Import", exact: true }), 0);
        const undo = page.locator(".toast").getByRole("button", { name: "Undo" });
        await undo.waitFor({ timeout: 15_000 });
        await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
        await pause(page, 2000);
        await press(page, point, pause, undo, 0);
        await page.locator(".toast", { hasText: "Your settings are back as they were" }).waitFor({ timeout: 15_000 });
        await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 2400);
      },
      { width: 960, fadeBack: true },
    );
    await page.close();
  },
};
