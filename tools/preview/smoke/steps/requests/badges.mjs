// The smoke test's pull request steps, continued: pull request badges on their branches, and the words, icons and numbers in the middle of them at each scale.
import { STUDIO_PULL_REQUESTS } from "../../../demo.mjs";
import { CONTROLS, EXCEPT } from "../../../aligned.mjs";
import { describeOffCentre, moving, offCentre as offInPixels, probe } from "../../../../e2e/centred.mjs";
import { decodePng } from "../../../../e2e/png.mjs";

/**
 * The pull request badges in `screenshot` off the middle of their branch's label, or whose
 * checks' icon or number is off the middle of the badge: each one's name and the rows of
 * pixels above and below it. Off the middle is more rows on one side than one more than the
 * other (where the room left is odd, it can't be shared evenly). Where the badge is a whole
 * number of screen pixels tall, its number has to be in the same place in every badge too:
 * when it can't be in the middle, a row nearer the bottom (5 rows above it and 4 below at
 * 150%), never nearer the top. `badges` are where each badge, its icon, its number (when it
 * shows) and its label (when it's in one, at full strength) are, in CSS pixels. The badge's
 * colour is taken just inside its top, above the icon; a row is the badge's where most of it
 * is that colour, and the icon's or the number's where, between the row's ends (the corners
 * are round), a pixel differs from it by at least half the most any does. The label's rows
 * are those of its colour in the gap just before the badge.
 */
function badgesOffMiddle(screenshot, badges, scale) {
  const difference = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const found = [];
  for (const { name, box, icon, number, label } of badges) {
    const [left, right] = [Math.floor(box.left * scale), Math.ceil(box.right * scale)];
    const fill = screenshot.at(Math.round(((icon.left + icon.right) / 2) * scale), Math.round((box.top + 1) * scale));
    const rows = [];
    for (let y = Math.floor(box.top * scale) - 2; y < Math.ceil(box.bottom * scale) + 2; y++) {
      const filled = [];
      for (let x = left; x < right; x++) if (difference(screenshot.at(x, y), fill) < 30) filled.push(x);
      if (filled.length >= (right - left) * 0.3) rows.push({ y, first: filled[0], last: filled.at(-1) });
    }
    if (!rows.length) {
      found.push(`${name}: no badge found`);
      continue;
    }
    /** The rows above and below what's drawn between `from` and `to`, in the badge. */
    const around = ({ left: from, right: to }) => {
      const ink = rows.map(({ y, first, last }) => {
        let most = 0;
        for (let x = Math.max(Math.floor(from * scale), first + 1); x < Math.min(Math.ceil(to * scale), last); x++) most = Math.max(most, difference(screenshot.at(x, y), fill));
        return most;
      });
      const full = Math.max(...ink);
      if (full < 90) return null;
      return [ink.findIndex((value) => value >= full / 2), [...ink].reverse().findIndex((value) => value >= full / 2)];
    };
    const iconRows = around(icon);
    if (!iconRows) found.push(`${name}: no icon found`);
    else if (Math.abs(iconRows[0] - iconRows[1]) > 1) found.push(`${name}'s icon: ${iconRows[0]} above, ${iconRows[1]} below (of ${rows.length})`);
    const numberRows = number && around(number);
    if (number && !numberRows) found.push(`${name}: no number found`);
    else if (numberRows) {
      const [above, below] = numberRows;
      const whole = Math.abs((box.bottom - box.top) * scale - Math.round((box.bottom - box.top) * scale)) < 0.01;
      if (Math.abs(above - below) > 1 || (whole && above < below)) found.push(`${name}'s number: ${above} above, ${below} below (of ${rows.length})`);
    }
    if (!label) continue;
    const x = Math.round((box.left - 2) * scale);
    const labelFill = screenshot.at(x, Math.round(((label.top + label.bottom) / 2) * scale));
    const inLabel = (y) => difference(screenshot.at(x, y), labelFill) < 20;
    let [top, bottom] = [rows[0].y, rows.at(-1).y];
    while (inLabel(top - 1)) top--;
    while (inLabel(bottom + 1)) bottom++;
    const [above, under] = [rows[0].y - top, bottom - rows.at(-1).y];
    if (Math.abs(above - under) > 1) found.push(`${name} in its label: ${above} above, ${under} below (of ${bottom - top + 1})`);
  }
  return found;
}

/** Runs first in `requests.mjs`, once the notebook and studio demos are open. */
export default async function ({ browserName, page, demos, preview, browser, userAgent, step, expect, row }) {
  await step("shows pull requests on their branches", async () => {
    await page.locator(".pr-badge").first().waitFor({ timeout: 10_000 });
    // On the commit list's labels, the icon for the checks alone (a cross for #14's failed
    // ones), with the number in the badge's name for screen readers. The sidebar has both.
    const label = page.locator(".commit-list .pr-badge.failure", { hasText: "#14" }).first();
    expect(await label.locator(".pr-check-icon").isVisible(), "no icon for the failed checks");
    expect(!(await label.locator(".pr-number").isVisible()), "the number shows on the label");
    expect((await label.getAttribute("aria-label")).includes("#14"), `the badge's name is ${await label.getAttribute("aria-label")}`);
    expect(await page.locator(".sidebar-item .pr-badge.failure .pr-number", { hasText: "#14" }).first().isVisible(), "no number in the sidebar");
  });

  await step("keeps the words in the middle of badges and buttons at 150% and 200% too", async () => {
    // The checks so far are at 100%. At other scales letters round differently: their baseline
    // goes on a whole CSS pixel and a control's edges on the nearest screen pixel, so a control
    // starting half a pixel down had its words a screen pixel low (the sidebar's pull request
    // badges, and the toolbar's buttons and branch). In a page of its own at each scale, in
    // Chromium: WebKit's rounding hasn't been looked at at these scales.
    if (browserName !== "chromium") return;
    for (const scale of [1.5, 2]) {
      const scaled = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: scale, userAgent });
      try {
        await scaled.addInitScript(([pick, pullRequests]) => {
          window.__PREVIEW__ = { pick, pullRequests };
          localStorage.setItem("tributary.fetch.auto", "false");
          localStorage.setItem("tributary.whatsNew.seen", JSON.stringify("999.0.0"));
          localStorage.setItem("tributary.tours.off", "true");
          // Nor the offer to write commit messages with AI (its own smoke step shows it).
          localStorage.setItem("tributary.ai.offered", "true");
        }, [demos.studio, STUDIO_PULL_REQUESTS]);
        await scaled.goto(preview.url);
        await scaled.getByText("Open repository").first().click();
        await scaled.locator(".sidebar-item .pr-badge").first().waitFor({ timeout: 15_000 });
        await scaled.evaluate(() => document.fonts.ready);
        await scaled.waitForFunction(`(${moving})() === 0`, null, { timeout: 3000 }).catch(() => {});
        const measured = await scaled.evaluate(`(${probe})(${JSON.stringify(CONTROLS)}, ${JSON.stringify(EXCEPT)})`);
        expect(measured.some((control) => control.classes === "pr-badge"), "no pull request badge measured");
        const shot = await scaled.screenshot();
        const found = describeOffCentre(offInPixels(shot, measured, { tolerance: 1 }));
        expect(found.length === 0, `at ${scale * 100}%: ${found.slice(0, 6).join("; ")}`);
      } finally {
        await scaled.close();
      }
    }
  });

  await step("keeps pull request badges in the middle of their labels, and their icons and numbers in the middle of them, at 125% to 200%", async () => {
    // At 150%, in the app's window on Windows, the cross on a commit list's label was a screen
    // pixel low in its badge: 6 pixels of the badge above it and 4 below. And the badge sat
    // high in its label, in the commit list and in a commit's details: 4 pixels of the label
    // above it and 6 below (6 and 8 at 200%). Moved down, it left its number behind: 4 pixels
    // of the badge above the number and 5 below, where it had been 5 and 4. A page given its scale by Playwright, as above, is
    // laid out in CSS pixels and rounds otherwise (the cross was in the middle there), so this
    // is a browser of its own at each scale, as a display set to it gives one. With the window's
    // content a pixel lower too: where a badge starts, on an odd or an even screen pixel,
    // decided which way it rounded. The option is Chromium's.
    if (browserName !== "chromium") return;
    for (const scale of [1.25, 1.5, 1.75, 2]) {
      const scaled = await browser.browserType().launch({ args: [`--force-device-scale-factor=${scale}`, "--window-size=1440,860"] });
      try {
        const page = await scaled.newPage({ viewport: null, userAgent });
        await page.addInitScript(([pick, pullRequests]) => {
          window.__PREVIEW__ = { pick, pullRequests };
          localStorage.setItem("tributary.fetch.auto", "false");
          localStorage.setItem("tributary.whatsNew.seen", JSON.stringify("999.0.0"));
          localStorage.setItem("tributary.tours.off", "true");
          localStorage.setItem("tributary.ai.offered", "true");
        }, [demos.studio, STUDIO_PULL_REQUESTS]);
        await page.goto(preview.url);
        await page.getByText("Open repository").first().click();
        await page.locator(".commit-list .pr-badge.success").first().waitFor({ timeout: 15_000 });
        await page.evaluate(() => document.fonts.ready);
        expect((await page.evaluate(() => devicePixelRatio)) === scale, `the page's scale is ${await page.evaluate(() => devicePixelRatio)}, not ${scale}`);
        // The commit with #14's failed checks, so its details show the badge with its number.
        await page.locator(".commit-row", { has: page.locator(".pr-badge.failure") }).first().click();
        await page.locator(".details-refs .pr-badge").first().waitFor({ timeout: 5000 });
        await page.mouse.move(700, 855);
        for (const lower of [0, 1]) {
          await page.evaluate((lower) => {
            const root = document.getElementById("root");
            root.style.marginTop = lower ? `${lower}px` : "";
            root.style.height = lower ? `calc(100% - ${lower}px)` : "";
          }, lower);
          await page.waitForFunction(`(${moving})() === 0`, null, { timeout: 3000 }).catch(() => {});
          const badges = await page.evaluate(() =>
            [...document.querySelectorAll(".commit-list .pr-badge.with-icon, .sidebar-item .pr-badge.with-icon, .details-refs .pr-badge.with-icon")].flatMap((badge) => {
              const box = badge.getBoundingClientRect();
              const icon = badge.querySelector(".pr-check-icon").getBoundingClientRect();
              const digits = badge.querySelector(".pr-number");
              const number = getComputedStyle(digits).display === "none" ? null : digits.getBoundingClientRect();
              if (box.top < 0 || box.bottom > innerHeight || box.right > innerWidth) return [];
              // A label faded with its row has too little colour to tell from the row's.
              const pill = badge.closest(".ref-pill");
              const label = pill && getComputedStyle(pill).opacity === "1" ? pill.getBoundingClientRect() : null;
              const where = badge.closest(".sidebar") ? "the sidebar's" : badge.closest(".details") ? "the details'" : "a label's";
              return [{ name: `${where} ${badge.getAttribute("aria-label")}`, box: { top: box.top, bottom: box.bottom, left: box.left, right: box.right }, icon: { left: icon.left, right: icon.right }, number: number && { left: number.left, right: number.right }, label: label && { top: label.top, bottom: label.bottom } }];
            }),
          );
          const measured = (where) => badges.some((badge) => badge.name.startsWith(where));
          expect(measured("a label's") && measured("the sidebar's") && measured("the details'") && badges.filter((badge) => badge.label).length >= 2, `badges measured: ${badges.map((badge) => `${badge.name}${badge.label ? " (and its label)" : ""}`).join(", ")}`);
          const found = badgesOffMiddle(decodePng(await page.screenshot()), badges, scale);
          expect(found.length === 0, `at ${scale * 100}%${lower ? ", a pixel lower" : ""}: ${found.join("; ")}`);
        }
      } finally {
        await scaled.close();
      }
    }
  });

  await step("shows pull requests' numbers on their labels when asked", async () => {
    const number = page.locator(".commit-list .pr-badge.failure", { hasText: "#14" }).first().locator(".pr-number");
    await page.keyboard.press("Control+,");
    const settings = page.locator(".dialog", { hasText: "Settings" }).first();
    await settings.locator(".settings-nav").getByText("Commit list").click();
    const toggle = settings.getByRole("switch", { name: "Pull request numbers" });
    await toggle.click();
    await number.waitFor({ state: "visible", timeout: 5000 });
    await toggle.click();
    await number.waitFor({ state: "hidden", timeout: 5000 });
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });
  });
}
