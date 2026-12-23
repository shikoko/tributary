// The smoke test's view steps, continued: trying themes on from the View panel, and the Themes window with its preview and every colour.
import { crowded } from "../../../fits.mjs";

/** Runs after `views.mjs`'s light theme step, on the notebook, and leaves the appearance as it was. */
export default async function ({ page, step, accessible, still, restoreSize, expect, row }) {
  const window_ = page.getByRole("alertdialog", { name: "Themes" });
  const panel = page.locator(".view-panel");
  const theme = (within, name) => within.getByRole("radio", { name, exact: true });
  /** Wait until the page's `role` is `colour`. */
  const shows = (role, colour) =>
    page.waitForFunction(([role, colour]) => getComputedStyle(document.documentElement).getPropertyValue(role).trim() === colour, [role, colour], { timeout: 5000 }).catch(async () => {
      throw new Error(`${role} is ${await page.evaluate((role) => getComputedStyle(document.documentElement).getPropertyValue(role), role)}, not ${colour}`);
    });
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("tributary.appearance") ?? "{}"));
  /** The colour `role` has in the preview. */
  const previewed = (role) => window_.locator(".theme-scene").evaluate((scene, role) => scene.style.getPropertyValue(role), role);
  /** Pick a colour as the system's colour window does: its own words can't be clicked from here. */
  const pick = (name, colour) => window_.getByLabel(name, { exact: true }).first().fill(colour);
  /** Whether the commit graph has `colour` (as [red, green, blue]) in it. */
  const drawn = (colour) =>
    page.waitForFunction(
      (colour) =>
        [...document.querySelectorAll(".commit-list canvas")].some((canvas) => {
          if (canvas.width === 0 || canvas.height === 0) return false;
          const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
          for (let at = 0; at < data.length; at += 4) if (data[at + 3] === 255 && colour.every((value, channel) => Math.abs(data[at + channel] - value) <= 1)) return true;
          return false;
        }),
      colour,
      { timeout: 5000 },
    );
  const closeWindow = async () => {
    await page.keyboard.press("Escape");
    await window_.waitFor({ state: "detached", timeout: 5000 });
  };
  const fits = async (where) => {
    await still();
    const found = await page.evaluate(`(${crowded})()`);
    expect(found.length === 0, `${where}: ${found.slice(0, 4).join("; ")}`);
  };

  await step("tries a theme on the whole window from the View panel, and uses it with a click", async () => {
    await page.getByRole("button", { name: "View options" }).click();
    await panel.waitFor({ timeout: 5000 });
    // Resting on a tile shows it everywhere, the graph too; leaving it goes back.
    await theme(panel, "Catppuccin Latte").hover();
    await shows("--bg", "#eff1f5");
    await drawn([223, 142, 29]);
    expect((await stored()).lightTheme !== "catppuccin-latte", "resting on a theme chose it");
    await panel.getByText("Look", { exact: true }).hover();
    await shows("--bg", "#14161b");
    await theme(panel, "Catppuccin Mocha").click();
    await shows("--bg", "#1e1e2e");
    expect((await stored()).darkTheme === "catppuccin-mocha", "the theme clicked wasn't kept");
    await accessible("the View panel, in Mocha");
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached", timeout: 5000 });
    await row("Speed up opening large notebooks").click();
    await drawn([249, 226, 175]);
    await accessible("the repository, in Mocha");
  });

  await step("previews a theme in the Themes window, from the View menu", async () => {
    await page.locator(".menu-bar-item", { hasText: "View" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".context-menu .menu-item", { hasText: "Themes…" }).click();
    await window_.waitFor({ timeout: 5000 });
    expect((await theme(window_, "Catppuccin Mocha").getAttribute("aria-checked")) === "true", "the theme in use isn't picked in the list");
    await fits("the Themes window");
    await accessible("the Themes window");
    await theme(window_, "Catppuccin Latte").hover();
    expect((await previewed("--bg")) === "#eff1f5", `it previews ${await previewed("--bg")}, not Latte`);
    await shows("--bg", "#1e1e2e");
    await window_.getByRole("button", { name: "Buttons and messages" }).click();
    await window_.locator(".theme-parts").waitFor({ timeout: 5000 });
    await fits("the Themes window's buttons and messages");
    await accessible("the Themes window's buttons and messages");
    await window_.getByRole("button", { name: "History", exact: true }).click();
  });

  await step("makes a theme of your own by changing a colour, and takes it back", async () => {
    // A main colour: a copy of the theme, with what follows it changed too, in the app behind.
    await pick("Accent", "#a6e3a1");
    await theme(window_, "My Mocha").waitFor({ timeout: 5000 });
    await shows("--accent", "#a6e3a1");
    expect((await previewed("--accent-fill")) !== "#cba6f7", "the buttons didn't follow the accent");
    // One of the rest, found by clicking it in the preview.
    await window_.locator(".theme-scene").getByText("Branches", { exact: true }).click();
    const found = window_.getByRole("region", { name: "What you clicked" });
    await found.waitFor({ timeout: 5000 });
    expect((await found.locator(".colour-row").count()) === 2, "it doesn't list the text and what it's on");
    await accessible("a part of the preview clicked");
    // Too close to what it's on: it says so, and fixes it.
    await found.getByLabel("Quiet text", { exact: true }).fill("#313244");
    await window_.getByRole("status").getByText("1 colour is hard to read").waitFor({ timeout: 5000 });
    // The window itself still reads: it's in the colours the theme started with.
    await accessible("a colour that's hard to read", page, { within: ".theme-editor" });
    await window_.getByRole("button", { name: "Fix Quiet text" }).first().click();
    await window_.getByRole("status").waitFor({ state: "detached", timeout: 5000 });
    const undo = window_.getByRole("button", { name: "Undo", exact: true });
    for (let tries = 0; tries < 6 && (await undo.isEnabled()); tries++) await undo.click();
    await theme(window_, "My Mocha").waitFor({ state: "detached", timeout: 5000 });
    await shows("--accent", "#cba6f7");
  });

  await step("keeps a theme you made, by the name you gave it, and deletes it", async () => {
    await window_.getByRole("button", { name: "New theme" }).click();
    await window_.getByRole("textbox", { name: "The theme's name" }).fill("Evening");
    await window_.getByRole("button", { name: "Graph" }).click();
    await pick("Main branch", "#ff5fa2");
    await drawn([255, 95, 162]);
    await closeWindow();
    // In the View panel too, and there after the window's opened again.
    await page.getByRole("button", { name: "View options" }).click();
    expect((await theme(panel, "Evening").getAttribute("aria-checked")) === "true", "it isn't among the View panel's themes");
    await panel.getByRole("button", { name: "Preview and change colours…" }).click();
    await window_.waitFor({ timeout: 5000 });
    await window_.getByRole("button", { name: "Delete", exact: true }).click();
    await theme(window_, "Evening").waitFor({ state: "detached", timeout: 5000 });
    expect((await theme(window_, "Catppuccin Mocha").getAttribute("aria-checked")) === "true", "it didn't go back to the theme it started from");
    await closeWindow();
  });

  await step("follows the system with a theme for light and one for dark", async () => {
    await page.keyboard.press("Control+,");
    const settings = page.locator(".settings-window");
    await settings.locator(".settings-nav").getByText("Appearance").click();
    await settings.getByRole("switch", { name: "Follow the system" }).click();
    await theme(settings, "Catppuccin Latte").click();
    try {
      await page.emulateMedia({ colorScheme: "light" });
      await shows("--bg", "#eff1f5");
      await accessible("Settings → Appearance, in Latte");
      // The Themes window opens over Settings, and gives the focus back.
      // From the keyboard: on a Mac, a click on the button wouldn't give it the focus.
      const open = settings.getByRole("button", { name: "Preview and change colours…" });
      await open.focus();
      await page.keyboard.press("Enter");
      await window_.getByText("When your system is light").waitFor({ timeout: 5000 });
      await accessible("the Themes window following the system, in Latte");
      await closeWindow();
      expect(await open.evaluate((element) => element === document.activeElement), "the focus didn't go back to Settings");
      await page.emulateMedia({ colorScheme: "dark" });
      await shows("--bg", "#1e1e2e");
    } finally {
      await page.emulateMedia({ colorScheme: null });
    }
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("fits the Themes window in the smallest window, and starts the appearance over", async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 900, height: 560 });
    try {
      await page.keyboard.press("Control+k");
      await page.getByRole("dialog", { name: "Commands" }).locator("input").fill("themes");
      await page.keyboard.press("Enter");
      await window_.waitFor({ timeout: 5000 });
      await fits("the Themes window, in the smallest window");
      await accessible("the Themes window, in the smallest window");
      await closeWindow();
    } finally {
      await restoreSize(size);
    }
    await page.keyboard.press("Control+,");
    const settings = page.locator(".settings-window");
    await settings.locator(".settings-nav").getByText("Appearance").click();
    await settings.getByRole("button", { name: "Reset appearance" }).click();
    await shows("--bg", "#14161b");
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });
  });
}
