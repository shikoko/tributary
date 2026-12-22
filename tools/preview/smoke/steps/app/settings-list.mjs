// The smoke test's app steps, continued: the list of sections in Settings, whose long names take two lines.
import { readFileSync } from "node:fs";

/** The display scales the rows are measured at (as aligned.mjs does). */
const SCALES = [1, 1.25, 1.5, 2];

/**
 * What's wrong with the rows of the list, and how many names take two lines. A name's lines
 * are inside its row, with as much room above the first one's capitals as under the last one's
 * baseline, and at least the row's padding (less a pixel, for rounding); its icon is level with
 * the middle of them; and no row is over the next one.
 */
function measure(scales) {
  const root = document.documentElement;
  const before = root.style.getPropertyValue("--device-pixel");
  const wrong = [];
  let twoLines = 0;
  try {
    for (const scale of scales) {
      root.style.setProperty("--device-pixel", `${1 / scale}px`);
      const rows = [...document.querySelectorAll(".settings-nav .settings-tab")];
      let end = -Infinity;
      for (const row of rows) {
        const words = row.querySelector(".settings-tab-text > span:only-child");
        const box = row.getBoundingClientRect();
        if (box.top < end - 0.1) wrong.push(`"${row.innerText}" is over the row above it at ${scale * 100}%`);
        end = box.bottom;
        if (!words) continue;
        const range = document.createRange();
        range.selectNodeContents(words);
        const drawn = [...range.getClientRects()];
        const lines = new Set(drawn.map((line) => Math.round(line.top))).size;
        if (lines > 1 && scale === scales[0]) twoLines++;
        const text = words.getBoundingClientRect();
        const icon = row.querySelector(".settings-tab-icon").getBoundingClientRect();
        const say = (problem) => wrong.push(`"${row.innerText}" (${lines} lines) ${problem} at ${scale * 100}%`);
        // The lines as drawn, not the box they're in: they could stick out of one too short for them.
        if (drawn.some((line) => line.top < box.top || line.bottom > box.bottom)) say("sticks out of its row");
        const [above, below] = [text.top - box.top, box.bottom - text.bottom];
        if (Math.min(above, below) < 9) say(`has ${above.toFixed(1)}px above it and ${below.toFixed(1)}px below`);
        if (Math.abs(above - below) * scale > 1) say(`is off the middle, ${above.toFixed(1)}px above and ${below.toFixed(1)}px below`);
        const level = (icon.top + icon.bottom) / 2 - (box.top + box.bottom) / 2;
        if (Math.abs(level) > 0.51) say(`has its icon ${level.toFixed(1)}px off the middle`);
      }
    }
  } finally {
    if (before) root.style.setProperty("--device-pixel", before);
    else root.style.removeProperty("--device-pixel");
  }
  return { wrong, twoLines };
}

/** Runs after `app/updates.mjs`, on the same window and demos. */
export default async function ({ page, step, expect, accessible }) {
  const settings = page.locator(".settings-window");
  const open = async () => {
    await page.keyboard.press("Control+Comma");
    await settings.locator(".settings-nav").waitFor({ timeout: 5000 });
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });
  };
  /** Checks every row of the list, and says how many names take two lines. */
  const check = async (where) => {
    await page.waitForFunction(() => document.fonts.status === "loaded", null, { timeout: 5000 });
    // Once Settings has finished opening: it grows to its size, and part way a row and its words
    // can be measured a fraction of a pixel apart.
    await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running" || animation.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 5000 });
    const { wrong, twoLines } = await page.evaluate(measure, SCALES);
    expect(wrong.length === 0, `${where}: ${wrong.slice(0, 4).join("; ")}`);
    return twoLines;
  };

  await step("fits a Settings section's name on two lines in its row, with its icon in the middle", async () => {
    const tab = (name) => settings.getByRole("tab", { name, exact: true });
    // As laid out: on screen, the rows are a little smaller while Settings opens.
    const height = (name) => tab(name).evaluate((row) => row.offsetHeight);
    await open();
    await check("Settings");
    const oneLine = await height("GitHub");
    // Letters further apart, so the longer names take two lines whatever the system's text is like.
    const spread = await page.addStyleTag({ content: ".settings-tab-text { letter-spacing: 1px; }" });
    try {
      await tab("Codeberg and Forgejo").click();
      expect((await check("Settings, with long names")) > 0, "no name takes two lines");
      // The highlight is the row's: it grows with a second line, and a short name's row stays as it was.
      const [long, short] = [await height("Codeberg and Forgejo"), await height("GitHub")];
      expect(long > short + 9, `the row on two lines is ${long}px tall, and one on one line ${short}px`);
      expect(short === oneLine, `a one-line row went from ${oneLine}px to ${short}px`);
      await accessible("Settings, with long names", page, { within: ".settings-nav" });
    } finally {
      await spread.evaluate((element) => element.remove());
    }
    await close();
  });

  await step("fits every Settings section's name in its row, in each language", async () => {
    const codes = [...readFileSync(new URL("../../../../../src/i18n/languages.ts", import.meta.url), "utf8").matchAll(/code: "([^"]+)"/g)].map((match) => match[1]).filter((code) => code !== "en");
    try {
      for (const code of codes) {
        await page.evaluate((code) => localStorage.setItem("tributary.language", JSON.stringify(code)), code);
        await page.reload();
        await page.waitForFunction((code) => document.documentElement.lang === code, code, { timeout: 15_000 });
        await page.waitForSelector(".commit-row", { timeout: 15_000 });
        await open();
        await check(`Settings in ${code}`);
        await close();
      }
    } finally {
      await page.evaluate(() => localStorage.removeItem("tributary.language"));
      await page.reload();
      await page.waitForFunction(() => document.documentElement.lang === "en", null, { timeout: 15_000 });
      await page.waitForSelector(".commit-row", { timeout: 15_000 });
    }
  });
}
