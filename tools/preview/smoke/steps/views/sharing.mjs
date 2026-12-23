// The smoke test's view steps, continued: sharing a theme you made, and adding one someone shared.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crowded } from "../../../fits.mjs";

/** A theme someone else made, as its file has it. */
const LANTERN = {
  tributaryTheme: 1,
  name: "Paper Lantern",
  startedFrom: "tributary-light",
  main: { background: "#fbf3e4", text: "#46382c", accent: "#a84a24" },
  colours: { "lane-main": "#c2531f", "lane-1": "#4f7326" },
};

/** Runs after `themes.mjs`, on the notebook in Tributary's dark theme, and leaves the appearance as it was. */
export default async function ({ page, folder, step, accessible, still, restoreSize, expect, dismissToast }) {
  const window_ = page.getByRole("alertdialog", { name: "Themes" });
  const theme = (name) => window_.getByRole("radio", { name, exact: true });
  const question = window_.locator(".theme-question");
  const previewed = (role) => window_.locator(".theme-scene").evaluate((scene, role) => scene.style.getPropertyValue(role), role);
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("tributary.appearance") ?? "{}"));
  /** What the system's file window gives back. */
  const picks = (pick) => page.evaluate((pick) => Object.assign(window.__PREVIEW__, { pick }), pick);
  const drag = (type, payload) => page.evaluate(([type, payload]) => window.__PREVIEW__.emit(`tauri://drag-${type}`, payload), [type, payload]);
  const position = { x: 200, y: 200 };
  const openWindow = async () => {
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Commands" }).locator("input").fill("themes");
    await page.keyboard.press("Enter");
    await window_.waitFor({ timeout: 5000 });
  };
  const closeWindow = async () => {
    await page.keyboard.press("Escape");
    await window_.waitFor({ state: "detached", timeout: 5000 });
  };
  const fits = async (where) => {
    await still();
    const found = await page.evaluate(`(${crowded})()`);
    expect(found.length === 0, `${where}: ${found.slice(0, 4).join("; ")}`);
  };
  /** Whether it can be read by everyone: not the preview, whose colours are whatever the theme's maker chose. */
  const readable = async (where) => {
    for (const within of [".themes-list", ".theme-question", ".theme-editor"]) await accessible(`${where} (${within})`, page, { within });
  };
  const lantern = join(folder, "Paper Lantern.tributary-theme");
  writeFileSync(lantern, JSON.stringify(LANTERN));

  await step("exports a theme you made to a file, and brings it back from it", async () => {
    await openWindow();
    await window_.getByRole("button", { name: "New theme" }).click();
    await window_.getByRole("textbox", { name: "The theme's name" }).fill("Evening");
    await window_.getByLabel("Accent", { exact: true }).first().fill("#ff8c5a");
    await window_.getByRole("button", { name: "Share" }).click();
    await page.getByRole("menuitem", { name: "Copy as text" }).waitFor({ timeout: 5000 });
    await fits("the Share menu");
    await accessible("the Share menu");
    const file = join(folder, "Evening.tributary-theme");
    await picks(file);
    await page.getByRole("menuitem", { name: "Export to a file…" }).click();
    await page.locator(".toast", { hasText: "Exported Evening" }).waitFor({ timeout: 5000 });
    await dismissToast();
    expect(existsSync(file), "there's no file");
    const { tributaryTheme, name, startedFrom, main } = JSON.parse(readFileSync(file, "utf8"));
    expect(tributaryTheme === 1 && name === "Evening" && startedFrom === "tributary-dark" && main.accent === "#ff8c5a", `the file has ${readFileSync(file, "utf8")}`);
    // Deleted here, and imported again.
    await window_.getByRole("button", { name: "Delete", exact: true }).click();
    await theme("Evening").waitFor({ state: "detached", timeout: 5000 });
    await picks([file]);
    await window_.getByRole("button", { name: "Import…" }).click();
    await page.getByRole("menuitem", { name: "From a file…" }).click();
    await question.getByText("Add Evening to your themes?").waitFor({ timeout: 5000 });
    expect((await previewed("--accent")) === "#ff8c5a", `the preview's accent is ${await previewed("--accent")}`);
    expect((await stored()).ownThemes.length === 0, "it was added before Add was pressed");
    await page.keyboard.press("Enter");
    await theme("Evening").waitFor({ timeout: 5000 });
    expect((await theme("Evening").getAttribute("aria-checked")) === "true", "it isn't the theme in use");
    // The same one again: it's there already.
    await window_.getByRole("button", { name: "Import…" }).click();
    await page.getByRole("menuitem", { name: "From a file…" }).click();
    await question.getByText("You already have this theme: Evening").waitFor({ timeout: 5000 });
    await question.getByRole("button", { name: "Cancel" }).click();
    await closeWindow();
  });

  await step("shows a theme that's dropped on the window, and adds it", async () => {
    await drag("enter", { paths: [lantern], position });
    await page.locator(".drop-overlay", { hasText: "Drop the theme to see it" }).waitFor({ timeout: 5000 });
    await drag("drop", { paths: [lantern], position });
    await question.getByText("Add Paper Lantern to your themes?").waitFor({ timeout: 5000 });
    expect((await page.locator(".drop-overlay").count()) === 0, "the window still says to drop it");
    expect((await previewed("--bg")) === "#fbf3e4", `the preview's background is ${await previewed("--bg")}`);
    await fits("a theme that isn't added yet");
    await readable("a theme that isn't added yet");
    await question.getByRole("button", { name: "Add" }).click();
    await theme("Paper Lantern").waitFor({ timeout: 5000 });
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() === "#fbf3e4", null, { timeout: 5000 });
    await window_.getByRole("button", { name: "Undo", exact: true }).click();
    await theme("Paper Lantern").waitFor({ state: "detached", timeout: 5000 });
  });

  await step("takes a theme pasted as text, in the smallest window too", async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 900, height: 560 });
    try {
      await window_.getByRole("button", { name: "Import…" }).click();
      await page.getByRole("menuitem", { name: "From text…" }).click();
      const paste = page.getByRole("alertdialog", { name: "Import a theme" });
      const text = paste.getByRole("textbox", { name: "The theme's text" });
      await text.fill("Have a look at my theme");
      await paste.getByText("That isn't a theme.").waitFor({ timeout: 5000 });
      await fits("the window to paste a theme in");
      const [box, window] = [await text.boundingBox(), await paste.boundingBox()];
      expect(box.width > window.width - 60, `the box for the text is ${box.width}px wide, in a window of ${window.width}px`);
      await accessible("the window to paste a theme in");
      await text.fill(`Have a look at my theme:\n${JSON.stringify(LANTERN, null, 2)}`);
      await question.getByText("From the text you pasted").waitFor({ timeout: 5000 });
      await fits("a theme that isn't added yet, in the smallest window");
      await readable("a theme that isn't added yet, in the smallest window");
      await question.getByRole("button", { name: "Cancel" }).click();
      await question.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      await restoreSize(size);
    }
    await theme("Evening").click();
    await window_.getByRole("button", { name: "Delete", exact: true }).click();
    await theme("Evening").waitFor({ state: "detached", timeout: 5000 });
    await theme("Tributary Dark").click();
    await closeWindow();
  });
}
