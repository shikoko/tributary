// The smoke test's history steps, continued: the button that closes a file's changes, its key and cross, at 100% to 200%.
import { decodePng } from "../../../../e2e/png.mjs";

/**
 * Rows of screen pixels around the parts of the button that closes a file's changes, in
 * `screenshot` (decoded) at `scale`: inside its border, above and below its key; inside the
 * key's border, above and below its words; and above and below its cross. `parts` are where the
 * button, its key, the key's words and the cross are, in CSS pixels. Nothing's drawn inside the
 * button between its key and its cross, so its border is the rows there that differ from the
 * header; the key's are the rows that differ from the button's inside just past its round
 * corner; the words and the cross are the rows where something is drawn at half the strength
 * of their strongest row or more.
 */
function closeButtonRows(screenshot, parts, scale) {
  const difference = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const px = (value) => Math.round(value * scale);
  const { button, key, words, cross } = parts;
  const between = px((key.right + cross.left) / 2);
  const header = screenshot.at(between, px(button.top) - 3);
  const rows = [];
  for (let y = px(button.top) - 2; y <= px(button.bottom) + 2; y++) rows.push({ y, edge: difference(screenshot.at(between, y), header) > 20 });
  const top = rows.findIndex((row) => row.edge);
  const bottom = rows.findLastIndex((row) => row.edge);
  if (top < 0 || bottom <= top) return { problem: "no border found" };
  const inside = [rows.slice(top).find((row) => !row.edge).y, rows.slice(0, bottom + 1).findLast((row) => !row.edge).y];
  // The key: its border is a whole number of screen pixels, at least one.
  const keyRows = [];
  for (let y = inside[0]; y <= inside[1]; y++) if (difference(screenshot.at(px(key.left + 5), y), header) > 12) keyRows.push(y);
  if (!keyRows.length) return { problem: "no key found" };
  const border = Math.max(1, Math.floor(scale));
  const keyInside = [keyRows[0] + border, keyRows.at(-1) - border];
  /** The first and last rows between `from` and `to` drawn on at half the strength of the strongest, between `left` and `right`. */
  const ink = (left, right, [from, to], background) => {
    const strength = [];
    for (let y = from; y <= to; y++) {
      let most = 0;
      for (let x = px(left); x < px(right); x++) most = Math.max(most, difference(screenshot.at(x, y), background));
      strength.push(most);
    }
    const full = Math.max(...strength);
    return [from + strength.findIndex((value) => value >= full / 2), from + strength.findLastIndex((value) => value >= full / 2)];
  };
  const letters = ink(words.left, words.right, keyInside, screenshot.at(px(key.left + 3), Math.round((keyInside[0] + keyInside[1]) / 2)));
  // The cross's lines stand 4px inside its box.
  const lines = ink(cross.left + 4, cross.right - 4, inside, header);
  return {
    key: [keyRows[0] - inside[0], inside[1] - keyRows.at(-1)],
    words: [letters[0] - keyInside[0], keyInside[1] - letters[1]],
    cross: [lines[0] - inside[0], inside[1] - lines[1]],
  };
}

/** Runs after `history/changes-tab.mjs`, on the same window and demos. */
export default async function ({ browserName, page, demos, preview, browser, userAgent, step, restoreSize, accessible, expect, row }) {
  await step("closes a file's changes from a button with a border that shows its key, Esc, after the view's icons", async () => {
    // The cross that closed them was one more icon at the end of the view's (Wrap lines, Side
    // by side, who changed each line), easy to miss. It has a border now, and Esc before it.
    const view = page.locator(".diff-view");
    const open = async () => {
      await row("Speed up opening large notebooks").click();
      await page.locator(".details .file", { hasText: "store.ts" }).first().click();
      await view.locator(".diff-row").first().waitFor({ timeout: 10_000 });
    };
    await open();
    const close = view.getByRole("button", { name: "Close the changes" });
    const key = close.locator("kbd.diff-close-key");
    expect((await close.getAttribute("title")) === "Close (Esc)", `its tooltip says ${await close.getAttribute("title")}`);
    // Named for what it does, then the key on it: speech control finds a button by its words.
    expect((await view.getByRole("button", { name: "Close the changes Esc", exact: true }).count()) === 1, "it isn't named \"Close the changes Esc\"");
    expect((await key.isVisible()) && (await key.innerText()).trim() === "Esc", `its key says ${await key.innerText()}`);
    const look = await view.evaluate((view) => {
      const header = view.querySelector(".diff-header");
      const close = header.querySelector(".diff-close");
      const box = (element) => element.getBoundingClientRect();
      const bordered = (element) => parseFloat(getComputedStyle(element).borderTopWidth) >= 1 && getComputedStyle(element).borderTopStyle !== "none";
      const icons = [...header.querySelectorAll(".icon-button")].filter((icon) => !icon.closest(".diff-steps"));
      const key = box(close.querySelector(".diff-close-key"));
      const button = box(close);
      return {
        bordered: bordered(close),
        iconsBordered: icons.filter(bordered).map((icon) => icon.getAttribute("aria-label")),
        heights: [button.height, ...icons.map((icon) => box(icon).height)],
        last: [...header.querySelectorAll("button, label")].every((other) => other === close || box(other).right <= button.left),
        keyInside: [key.top - button.top, button.bottom - key.bottom, key.left - button.left],
        cross: box(close.querySelector("svg")).left - key.right,
      };
    });
    expect(look.bordered, "the button that closes the changes has no border");
    expect(look.iconsBordered.length === 0, `the view's icons have borders: ${look.iconsBordered.join(", ")}`);
    expect(new Set(look.heights).size === 1, `it isn't as tall as the view's icons: ${look.heights.join(", ")}px`);
    expect(look.last, "it isn't the last thing in the header");
    expect(Math.abs(look.keyInside[0] - look.keyInside[1]) < 0.5 && look.keyInside[2] > 0 && look.cross > 0, `its key isn't in its middle, before the cross: ${JSON.stringify(look)}`);
    // Pointed at, its key brightens with it.
    const colour = () => key.evaluate((element) => getComputedStyle(element).color);
    const resting = await colour();
    await close.hover();
    expect((await colour()) !== resting, "its key doesn't change when the button is pointed at");
    await page.mouse.move(700, 5);
    await accessible("a file's changes, with the button that closes them");
    // In the smallest window the tool button keeps only its icon; this keeps its key, in the header.
    const size = page.viewportSize();
    await page.setViewportSize({ width: 900, height: 560 });
    try {
      // Once the sidebar is a strip: for a moment before, the changes are narrower still.
      await page.locator(".sidebar-strip").waitFor({ timeout: 5000 });
      await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running" || animation.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 5000 });
      await view.locator(".diff-header .tool-button:not(.diff-close) .button-label").first().waitFor({ state: "hidden", timeout: 5000 });
      expect(await key.isVisible(), "in the smallest window, the button that closes the changes lost its key");
      const room = await view.evaluate((view) => {
        const header = view.querySelector(".diff-header").getBoundingClientRect();
        const close = view.querySelector(".diff-close").getBoundingClientRect();
        const before = view.querySelector(".diff-close").previousElementSibling.getBoundingClientRect();
        return { width: header.width, after: header.right - close.right, before: close.left - before.right };
      });
      expect(room.after >= 0 && room.before >= 0, `in the smallest window, the button that closes the changes doesn't fit in the header: ${JSON.stringify(room)}`);
    } finally {
      await restoreSize(size);
    }
    // It closes them, and so does Esc.
    await close.click();
    await view.waitFor({ state: "detached", timeout: 5000 });
    await open();
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("keeps the key and cross in the middle of the button that closes a file's changes, at 100% to 200%", async () => {
    // Even, as tall as the view's icons, the key is in the button's middle and its words in the
    // key's, on whole screen pixels at 100%, 150% and 200%; at 125% and 175% the room is odd,
    // and each is half a pixel off, either way. In a browser started at each scale, as a display
    // set to it gives one (a page given its scale by Playwright is laid out in CSS pixels and
    // rounds otherwise), with the window's content half a pixel and a pixel lower too: where the
    // button starts decided which way things rounded. The option is Chromium's.
    if (browserName !== "chromium") return;
    for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
      const scaled = await browser.browserType().launch({ args: [`--force-device-scale-factor=${scale}`, "--window-size=1440,860"] });
      try {
        const page = await scaled.newPage({ viewport: null, userAgent });
        await page.addInitScript((pick) => {
          window.__PREVIEW__ = { pick, pullRequests: [] };
          localStorage.setItem("tributary.fetch.auto", "false");
          localStorage.setItem("tributary.whatsNew.seen", JSON.stringify("999.0.0"));
          localStorage.setItem("tributary.tours.off", "true");
          localStorage.setItem("tributary.ai.offered", "true");
        }, demos.notebook);
        await page.goto(preview.url);
        await page.getByText("Open repository").first().click();
        await page.locator(".commit-row", { hasText: "Speed up opening large notebooks" }).first().click({ timeout: 15_000 });
        await page.locator(".details .file", { hasText: "store.ts" }).first().click();
        await page.locator(".diff-view .diff-row").first().waitFor({ timeout: 10_000 });
        await page.evaluate(() => document.fonts.ready);
        expect((await page.evaluate(() => devicePixelRatio)) === scale, `the page's scale is ${await page.evaluate(() => devicePixelRatio)}, not ${scale}`);
        await page.mouse.move(700, 600);
        for (const lower of [0, 0.5, 1]) {
          await page.evaluate((lower) => {
            const root = document.getElementById("root");
            root.style.marginTop = lower ? `${lower}px` : "";
            root.style.height = lower ? `calc(100% - ${lower}px)` : "";
          }, lower);
          await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"), null, { timeout: 3000 }).catch(() => {});
          const parts = await page.evaluate(() => {
            const close = document.querySelector(".diff-close");
            const box = (element) => {
              const { top, bottom, left, right } = element.getBoundingClientRect();
              return { top, bottom, left, right };
            };
            return { button: box(close), key: box(close.querySelector(".diff-close-key")), words: box(close.querySelector(".diff-close-key-label")), cross: box(close.querySelector("svg")) };
          });
          const rows = closeButtonRows(decodePng(await page.screenshot()), parts, scale);
          const where = `at ${scale * 100}%${lower ? `, ${lower}px lower` : ""}`;
          expect(!rows.problem, `${where}: ${rows.problem}`);
          const even = [1, 1.5, 2].includes(scale);
          for (const [part, [above, below]] of Object.entries(rows)) {
            expect(even ? above === below : Math.abs(above - below) <= 1, `${where}, the ${part}: ${above} screen pixels above, ${below} below`);
          }
        }
      } finally {
        await scaled.close();
      }
    }
  });
}
