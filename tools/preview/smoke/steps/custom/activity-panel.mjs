// The smoke test's custom command steps, continued: the Activity panel's header (its title, what its
// tab shows and its checkbox on the line of its tabs' words), and its tabs' highlight sliding to the
// one picked as the list fades across.
import { decodePng } from "../../../../e2e/png.mjs";

/**
 * The rows of pixels the words of each element in `root` matching `selectors` are drawn on,
 * from the top of their capitals to their baseline: `[selector, first, last]`, in `root`'s
 * own screenshot. The words are swapped for H's for it, in their own font and place (flat on
 * the baseline, as tall as capitals), and put back. A row is theirs where, between their
 * ends, one pixel differs from the next by at least half the most any does. Words the
 * screenshot was taken too early for (WebKit draws what just faded in a moment later) are
 * looked for in another one, and `first` and `last` are null for ones that never show.
 */
async function wordRows(page, root, selectors) {
  const box = await root.boundingBox();
  const words = await root.evaluate((element, selectors) => {
    window.__wordRows = [];
    // Every one swapped before any is measured: H's are narrower, and move what's after them.
    const swapped = selectors.flatMap((selector) =>
      [...element.querySelectorAll(selector)].flatMap((each) => {
        const walker = document.createTreeWalker(each, NodeFilter.SHOW_TEXT);
        let text = null;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.data.trim()) continue;
          window.__wordRows.push([node, node.data]);
          node.data = "H".repeat(Math.min(node.data.trim().length, 6));
          text = node;
        }
        return text ? [{ selector, text }] : [];
      }),
    );
    const left = element.getBoundingClientRect().left;
    return swapped.map(({ selector, text }) => {
      const range = document.createRange();
      range.selectNodeContents(text);
      const rect = range.getBoundingClientRect();
      return { selector, left: rect.left - left, right: rect.right - left };
    });
  }, selectors);
  const difference = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  let rows;
  for (let tries = 0; tries < 4; tries++) {
    if (tries > 0) await page.waitForTimeout(100);
    const shot = decodePng(await page.screenshot({ clip: box }));
    rows = words.map(({ selector, left, right }) => {
      const ink = [];
      for (let y = 0; y < shot.height; y++) {
        let sharpest = 0;
        for (let x = Math.ceil(left) + 1; x < Math.min(Math.floor(right), shot.width); x++) sharpest = Math.max(sharpest, difference(shot.at(x, y), shot.at(x - 1, y)));
        ink.push(sharpest);
      }
      const full = Math.max(...ink);
      if (full === 0) return [selector, null, null];
      return [selector, ink.findIndex((value) => value >= full / 2), ink.length - 1 - [...ink].reverse().findIndex((value) => value >= full / 2)];
    });
    if (rows.every(([, first]) => first !== null)) break;
  }
  await root.evaluate(() => {
    for (const [node, data] of window.__wordRows.reverse()) node.data = data;
  });
  return rows;
}

/**
 * Waits until nothing in `locator` is moving: no animation with an end is running (one that
 * goes on, like a spinner, doesn't count), for a few frames in a row, as one can start when
 * another ends (a tab's list coming in once the last one has faded out).
 */
const still = (locator) =>
  locator.evaluate(async (element) => {
    for (let quiet = 0; quiet < 3; ) {
      const moving = element.getAnimations({ subtree: true }).filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime !== Infinity);
      if (moving.length > 0) {
        quiet = 0;
        await Promise.all(moving.map((animation) => animation.finished.catch(() => {})));
      } else {
        quiet++;
        await new Promise((done) => requestAnimationFrame(done));
      }
    }
  });

/**
 * The switches on screen whose highlight (SwitchHighlight) isn't exactly over their picked
 * button, or whose picked button still draws its own background under it, in a few words each.
 */
const highlightsOff = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".switch-highlight:not([hidden])")].flatMap((highlight) => {
      const picked = highlight.parentElement.querySelector(":scope > button.selected");
      if (!picked) return [`a highlight in .${highlight.parentElement.className.split(" ").join(".")} with no button picked`];
      const name = `"${picked.textContent.trim()}"`;
      const drawn = highlight.getBoundingClientRect();
      const button = picked.getBoundingClientRect();
      const off = ["left", "top", "width", "height"].filter((side) => Math.abs(drawn[side] - button[side]) > 0.02);
      const background = getComputedStyle(picked).backgroundColor;
      return [
        ...(off.length > 0 ? [`${name}'s highlight: ${off.map((side) => `${side} ${drawn[side].toFixed(2)}, not ${button[side].toFixed(2)}`).join(", ")}`] : []),
        ...(/^(transparent|rgba\(.*,\s*0\))$/.test(background) ? [] : [`${name} draws its own background too (${background})`]),
      ];
    }),
  );

/** Runs after `custom.mjs`'s first steps, on the same window and demos. */
export default async function ({ page, step, expect, row }, { panel }) {
  await step("keeps the Activity panel's title, what its tab shows and its checkbox on the line of its tabs' words", async () => {
    // "Activity" and what the tab shows were centred by their whole line, a pixel above the
    // words on the tabs and on Clear (two screen pixels at 150% and 200%), and so was the Git
    // commands tab's checkbox.
    const header = panel.locator(".activity-header");
    const selectors = [".activity-title", ".activity-about", ".activity-only-here", "[role=tab] .button-label", "button:not([role=tab]) .button-label"];
    for (const tab of ["Custom commands", "Git commands"]) {
      await panel.getByRole("tab", { name: tab }).click();
      // What the tab shows fades in, and the tabs' words brighten.
      await still(panel);
      const rows = await wordRows(page, header, selectors);
      const missing = selectors.filter((selector) => (tab === "Git commands" || selector !== ".activity-only-here") && !rows.some(([found]) => found === selector));
      expect(missing.length === 0, `on the ${tab} tab, no words in ${missing.join(", ")}`);
      const undrawn = rows.filter(([, top]) => top === null).map(([selector]) => selector);
      expect(undrawn.length === 0, `on the ${tab} tab, nothing drawn where the words of ${undrawn.join(", ")} are`);
      // On the same baseline, and with their capitals' tops within a row of each other: with
      // the font hinted, as on the CI's Linux, bold and regular capitals can start a row apart.
      const [, first, last] = rows.find(([selector]) => selector === "[role=tab] .button-label");
      const off = rows.filter(([, top, bottom]) => Math.abs(top - first) > 1 || bottom !== last).map(([selector, top, bottom]) => `${selector} on rows ${top}-${bottom}`);
      expect(off.length === 0, `on the ${tab} tab, the tabs' words are on rows ${first}-${last}: ${off.join(", ")}`);
    }
    await panel.getByRole("tab", { name: "Custom commands" }).click();
  });

  await step("slides the Activity panel's highlight to the tab picked as its list fades across, and switches at once with reduced motion", async () => {
    /**
     * Clicks the tabs named, one straight after another (each as soon as the app has taken the
     * last), and says what moved just after: how many slides the highlight had and fades the
     * list had, where the highlight started and was going, and where it was half way.
     */
    const pick = (...names) =>
      panel.evaluate(async (element, names) => {
        const highlight = element.querySelector(".switch-highlight");
        const list = element.querySelector(".activity-list");
        const tab = (name) => [...element.querySelectorAll("[role=tab]")].find((each) => each.textContent.trim() === name);
        const from = highlight.getBoundingClientRect().left;
        const to = tab(names.at(-1)).getBoundingClientRect().left;
        for (const name of names) {
          tab(name).click();
          // React draws what a click changed just after it, and runs its effects then.
          await new Promise((done) => setTimeout(done));
        }
        // Not counting the hundredth of a millisecond every change takes with reduced motion (notices-more.css).
        const moving = (each) => each.getAnimations().filter((animation) => animation.effect.getComputedTiming().duration > 1);
        const slides = moving(highlight);
        const fades = moving(list);
        let middle = null;
        if (slides.length === 1) {
          slides[0].pause();
          slides[0].currentTime = slides[0].effect.getComputedTiming().duration / 2;
          middle = highlight.getBoundingClientRect().left;
          slides[0].play();
        }
        return { from, to, middle, slides: slides.length, fades: fades.length };
      }, names);
    /** The list's opacity and transform once it's still. */
    const settled = async () => {
      await still(panel);
      const { opacity, transform } = await panel.locator(".activity-list").evaluate((list) => ({ opacity: getComputedStyle(list).opacity, transform: getComputedStyle(list).transform }));
      expect(opacity === "1" && transform === "none", `the list was left at opacity ${opacity}, ${transform}`);
      const off = await highlightsOff(page);
      expect(off.length === 0, off.join("; "));
    };
    const commands = panel.locator(".activity-entry:not(.custom-run) .activity-command");
    const runs = panel.locator(".custom-run");

    await panel.getByRole("tab", { name: "Custom commands" }).click();
    await settled();
    const moved = await pick("Git commands");
    expect(moved.slides === 1 && moved.fades === 1, `just after Git commands was picked, the highlight had ${moved.slides} slides and the list ${moved.fades} fades`);
    expect(moved.middle > Math.min(moved.from, moved.to) + 1 && moved.middle < Math.max(moved.from, moved.to) - 1, `half way, the highlight was at ${moved.middle}, not between ${moved.from} and ${moved.to}`);
    // The last tab's list stays until it has faded out.
    expect((await runs.count()) > 0, "the Custom commands list went at once");
    await settled();
    await commands.first().waitFor({ timeout: 5000 });
    expect((await runs.count()) === 0, "the Custom commands list stayed");

    // Two picked one after another: the last one's list comes in.
    await pick("Your actions", "Custom commands");
    await settled();
    await runs.first().waitFor({ timeout: 5000 });
    expect((await commands.count()) === 0, "the Git commands list stayed");
    // The list's own tab picked again while it fades out: it stays, whole.
    await pick("Git commands", "Custom commands");
    await settled();
    expect((await runs.count()) > 0 && (await commands.count()) === 0, "the Custom commands list didn't stay");

    // With reduced motion, at once.
    await page.emulateMedia({ reducedMotion: "reduce" });
    try {
      const quick = await pick("Git commands");
      expect(quick.slides === 0 && quick.fades === 0, `with reduced motion, the highlight had ${quick.slides} slides and the list ${quick.fades} fades`);
      await still(panel);
      const off = await highlightsOff(page);
      expect(off.length === 0, `with reduced motion: ${off.join("; ")}`);
      await commands.first().waitFor({ timeout: 1000 });
    } finally {
      await page.emulateMedia({ reducedMotion: null });
    }

    // The commit's Details and Changes switch slides too, and ends over the button picked.
    await row("Fix the note counter in the sidebar").click();
    const details = page.locator(".details");
    await details.getByRole("button", { name: /^Changes/ }).click();
    await still(details);
    let off = await highlightsOff(page);
    expect(off.length === 0, `with Changes picked: ${off.join("; ")}`);
    await details.getByRole("button", { name: "Details", exact: true }).click();
    await still(details);
    off = await highlightsOff(page);
    expect(off.length === 0, `with Details picked: ${off.join("; ")}`);
    await panel.getByRole("tab", { name: "Custom commands" }).click();
    await settled();
  });
}
