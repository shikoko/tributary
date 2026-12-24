// The smoke test's app steps, continued: importing settings, the page that shows what they'd change first, and Undo after it.
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { crowded } from "../../../fits.mjs";

/** Settings as another computer would have exported them: things to add, and settings that are different. */
const exported = (notebook) => ({
  appearance: {
    theme: "dark",
    darkTheme: "own-1",
    ownThemes: [
      { id: "own-1", name: "Harbour", start: "tributary-dark", main: { background: "#0f1d24", accent: "#2dc4b6" }, set: {}, aside: [] },
      { id: "own-2", name: "Paper Lantern", start: "tributary-light", main: { background: "#fbf3e4", text: "#46382c" }, set: {}, aside: [] },
    ],
  },
  customCommands: [{ id: "rider", name: "Open in Rider", kind: "run", program: "rider", args: ["{folder}"], places: ["open", "palette"], repositories: [], quiet: true, confirm: false, direct: false }],
  identities: [{ id: "personal", label: "Personal", name: "Maya Chen", email: "maya@example.com", signing: "usual", signingKey: null, sshKey: null, accounts: [] }],
  "rows.compact": true,
  "fetch.minutes": 15,
  [`pins:/Users/maya/Projects/${notebook}`]: ["refs/heads/main"],
});
/** What of it is kept, and what importing changes, by its key. */
const KEYS = ["appearance", "customCommands", "identities", "rows.compact", "fetch.minutes"];

/** Runs after `app/protected.mjs`, on the same window and demos, and leaves the settings as they were. */
export default async function ({ page, step, expect, accessible, still, restoreSize, folder, demos }) {
  const settings = page.locator(".settings-window");
  const title = settings.getByRole("heading", { name: "What do you want to import?" });
  const row = (name) => settings.getByRole("region", { name, exact: true });
  const opener = (name) => row(name).getByRole("button");
  const tick = (name) => settings.getByRole("checkbox", { name: `Import ${name}`, exact: true });
  const saying = (text) => page.locator(".toast", { hasText: text });
  const kept = () => page.evaluate((keys) => keys.map((key) => localStorage.getItem(`tributary.${key}`)), KEYS);
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
  const openPage = async () => {
    await page.keyboard.press("Control+,");
    await settings.getByRole("tab", { name: "Export and import" }).click();
    await settings.getByRole("button", { name: "Import from a file…" }).click();
    await title.waitFor({ timeout: 5000 });
  };
  let before;
  let look;

  await step("shows what a file of settings would add and change, a row for each kind, before anything does", async () => {
    const file = join(folder, "tributary-settings.json");
    const values = Object.entries(exported(basename(demos.notebook))).map(([key, value]) => [key, JSON.stringify(value)]);
    writeFileSync(file, JSON.stringify({ app: "Tributary", version: 1, exported: "2026-12-14T10:00:00.000Z", settings: Object.fromEntries(values) }));
    await page.evaluate((file) => void (window.__PREVIEW__.pick = file), file);
    [before, look] = [await kept(), await accent()];
    await openPage();
    expect(await title.evaluate((heading) => heading === document.activeElement), "the page's title doesn't have the focus");
    const names = await settings.locator(".import-row").evaluateAll((rows) => rows.map((one) => one.getAttribute("aria-label")));
    expect(names.join() === "Themes,Custom commands,Identities,Appearance,Commit list,Fetching,Repositories", `it lists ${names}`);
    await accessible("Settings → Export and import, before an import");
    expect((await kept()).join() === before.join(), "something changed before Import was pressed");
  });

  await step("opens a row to what's in it: the window now and after importing, and what changes from what to what", async () => {
    await opener("Appearance").click();
    await row("Appearance").getByText("After importing").waitFor({ timeout: 5000 });
    expect((await row("Appearance").locator(".theme-scene").count()) === 2, "there aren't two pictures of the window");
    expect(await tick("Appearance").isChecked(), "opening the row turned it off");
    for (const name of ["Themes", "Custom commands", "Identities", "Commit list", "Repositories"]) await opener(name).click();
    await row("Custom commands").getByText("rider {folder}").waitFor({ timeout: 5000 });
    await row("Commit list").getByText("Compact rows").waitFor({ timeout: 5000 });
    await accessible("the rows of an import, open");
    // Left out, they can still be read.
    await tick("Identities").click();
    await tick("Appearance").click();
    expect((await opener("Identities").getAttribute("aria-expanded")) === "true", "the checkbox closed the row");
    await accessible("the rows of an import, left out");
    await tick("Appearance").click();
  });

  await step("fits what an import changes in the smallest window", async () => {
    const size = page.viewportSize();
    try {
      await page.setViewportSize({ width: 900, height: 560 });
      await still();
      for (const name of ["Themes", "Appearance", "Repositories"]) {
        await row(name).scrollIntoViewIfNeeded();
        const found = await page.evaluate(`(${crowded})()`);
        expect(found.length === 0, `${name}: ${found.slice(0, 4).join("; ")}`);
      }
    } finally {
      await restoreSize(size);
    }
  });

  await step("imports what's ticked, looks like it at once, and puts everything back with Undo", async () => {
    await settings.getByRole("button", { name: "Import", exact: true }).click();
    const done = saying("Settings imported");
    await done.waitFor({ timeout: 15_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
    expect((await done.innerText()).includes("3 added and 5 changed"), `it says ${await done.innerText()}`);
    expect((await accent()) === "#2dc4b6", `the accent colour is ${await accent()}`);
    const [appearance, commands, identities, compact] = await kept();
    expect(JSON.parse(appearance).ownThemes.some(({ name }) => name === "Harbour"), "the theme isn't there");
    expect(JSON.parse(commands).some(({ name }) => name === "Open in Rider"), "the custom command isn't there");
    expect(identities === before[2], "the identity was imported, and it wasn't ticked");
    expect(compact === "true", "the rows aren't compact");
    await accessible("what was imported", page, { within: ".toast" });
    await done.getByRole("button", { name: "Undo" }).click();
    await saying("Your settings are back as they were").waitFor({ timeout: 15_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
    expect((await kept()).join() === before.join(), "the settings aren't as they were");
    expect((await accent()) === look, `the accent colour is ${await accent()}, and it was ${look}`);
    await saying("Your settings are back as they were").click();
  });
}
