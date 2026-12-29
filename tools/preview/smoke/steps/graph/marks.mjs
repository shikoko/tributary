// The smoke test's graph steps, continued: the marks beside the scrollbar, what they say and where a click on one goes.
import { execFileSync } from "node:child_process";
import { OLDER_BRANCH } from "../../../demo/older.mjs";
import { withOlderHistory } from "./older.mjs";

/** Runs among `graph.mjs`'s steps, on the same window and demos. */
export default async function (context) {
  const { page, demos, step, expect, still } = context;
  const list = page.locator(".list-scroller");
  const card = page.locator(".mark-card");

  // The marks, from their canvas: the middle of each run of painted rows. `marks` has those on the
  // strip's left half (your branches) and `right` on its right half (the remotes'), and both have
  // the ones across all of it. `x` is on the left half and `xRight` on the right (a whole
  // pixel: Chromium takes one that's part of the way to the details panel's edge for being on it).
  const read = () => page.evaluate(() => {
    const canvas = document.querySelector(".list-markers");
    const box = canvas.getBoundingClientRect();
    const runs = (across) => {
      const data = canvas.getContext("2d").getImageData(Math.floor(canvas.width * across), 0, 1, canvas.height).data;
      const marks = [];
      for (let y = 0, start = -1; y <= canvas.height; y++) {
        const painted = y < canvas.height && data[y * 4 + 3] > 0;
        if (painted && start < 0) start = y;
        if (!painted && start >= 0) {
          marks.push(((start + y) / 2) * (box.height / canvas.height));
          start = -1;
        }
      }
      return marks;
    };
    const at = (across) => box.left + box.width * across;
    return { x: at(0.25), xRight: Math.floor(at(0.85)), top: box.top, marks: runs(0.25), right: runs(0.85) };
  });
  // Once they've stopped moving: the list draws them again a moment after what it shows
  // changes (a hidden branch shown again), and a pointer put on a mark's old place finds nothing.
  // Nor are those the pointer is on there: they're lit up over the canvas, not drawn on it.
  const readMarks = async () => {
    await page.mouse.move(5, 5);
    let strip = await read();
    for (let tries = 0; tries < 30; tries++) {
      await page.waitForTimeout(100);
      const again = await read();
      const same = JSON.stringify(again) === JSON.stringify(strip);
      strip = again;
      if (same && strip.marks.length > 0) break;
    }
    expect(strip.marks.length > 0, "no marks beside the scrollbar");
    return strip;
  };
  const away = async (strip) => {
    await page.mouse.move(strip.x - 300, strip.top + 200);
    await card.waitFor({ state: "detached", timeout: 5000 });
  };

  await step("says what a mark beside the scrollbar is, and lights it up", async () => {
    const strip = await readMarks();
    await page.mouse.move(strip.x, strip.top + strip.marks[0]);
    await card.locator(".mark-entry-name").first().waitFor({ timeout: 5000 });
    expect((await page.locator(".mark-glow").count()) > 0, "the mark doesn't light up");
    expect((await card.locator(".mark-entry-summary").count()) > 0, "the card doesn't say which commit");
    // The row under the pointer doesn't show its preview over the card.
    await page.mouse.move(strip.x, strip.top + strip.marks[0] + 1);
    await page.waitForTimeout(900);
    expect((await page.locator(".commit-preview").count()) === 0, "a row's preview opened over the mark's card");
    await away(strip);
  });

  await withOlderHistory(context, async () => {
    const scrolled = () => list.evaluate((element) => element.scrollTop);
    /** Where the row whose message is `summary` is, from the middle of the list; null when it isn't drawn. */
    const fromTheMiddle = (summary) => list.evaluate((element, summary) => {
      const row = [...element.querySelectorAll(".commit-row")].find((row) => row.querySelector(".summary")?.textContent.includes(summary));
      if (!row) return null;
      const [at, within] = [row.getBoundingClientRect(), element.getBoundingClientRect()];
      return at.top + at.height / 2 - (within.top + within.height / 2);
    }, summary);
    /** Points at the lowest mark: the older history's own, a long way down. */
    const pointAtTheLowest = async () => {
      const strip = await readMarks();
      const y = strip.top + strip.marks.at(-1);
      await page.mouse.move(strip.x, y);
      await card.locator(".mark-entry-name", { hasText: "first-version" }).waitFor({ timeout: 5000 });
      return { ...strip, y };
    };

    await step("goes straight to a mark's commit when it's clicked, and leaves the selected one selected", async () => {
      // The one selected: the first commit, whose details stay open.
      const picked = page.locator(".commit-row", { hasNot: page.locator(".summary.wip") }).first();
      const summary = await picked.locator(".summary").innerText();
      await picked.click();
      const details = page.locator(".details", { hasText: summary }).first();
      await details.waitFor({ timeout: 5000 });
      await still();
      const strip = await pointAtTheLowest();
      const tip = await card.locator(".mark-entry-summary").first().innerText();
      expect((await fromTheMiddle(tip)) === null, `"${tip}" is on screen already`);
      const cursor = await page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)).cursor, strip);
      expect(cursor === "pointer", `the pointer over a mark is "${cursor}"`);
      // Each place the list stops at on its way: it goes there in one go, and it's pressed that does it.
      await list.evaluate((element) => {
        element.stops = [];
        element.addEventListener("scroll", () => element.stops.push(element.scrollTop));
      });
      await page.mouse.down();
      await page.locator(".commit-row .arrival").waitFor({ timeout: 5000 });
      const off = await fromTheMiddle(tip);
      expect(off !== null && Math.abs(off) <= 1, `"${tip}" is ${off}px from the middle of the list`);
      await page.mouse.up();
      await still();
      const stops = await list.evaluate((element) => element.stops);
      expect(new Set(stops).size === 1, `the list stopped at ${stops.join(", ")}`);
      expect(await details.isVisible(), `"${summary}" isn't selected any more`);
      expect((await page.evaluate(() => document.activeElement?.className)) === "list-scroller", "the list hasn't got the focus");
      await page.locator(".arrival").waitFor({ state: "detached", timeout: 5000 });
      await away(strip);
    });

    await step("marks the branches that are only on a remote on the right, and goes to one", async () => {
      const git = (args, input) => execFileSync("git", ["-C", demos.notebook, ...args], { input, encoding: "utf8" });
      const ref = "refs/remotes/origin/release/first";
      const crowd = git(["rev-list", "--max-count=140", OLDER_BRANCH]).trim().split("\n").map((id, index) => [`refs/remotes/origin/crowd/${index}`, id]);
      const label = page.locator(".sidebar .sidebar-name", { hasText: /^(release|crowd)/ }).first();
      const before = await readMarks();
      try {
        git(["update-ref", ref, `${OLDER_BRANCH}~80`]);
        const summary = git(["log", "-1", "--format=%s", ref]).trim();
        await page.keyboard.press("F5");
        // Once it's marked: one more on the right, and as many as there were on the left.
        let strip = await readMarks();
        for (let tries = 0; tries < 20 && strip.right.length === before.right.length; tries++) strip = await readMarks();
        expect(strip.right.length === before.right.length + 1, `${strip.right.length} marks on the right, and there were ${before.right.length}`);
        expect(strip.marks.length === before.marks.length, "a remote's branch is marked on the left too");
        const mark = strip.right.find((y) => !before.right.some((was) => Math.abs(was - y) < 3));
        await page.mouse.move(strip.xRight, strip.top + mark);
        await card.locator(".mark-entry-name", { hasText: "origin/release/first" }).waitFor({ timeout: 5000 });
        await page.mouse.down();
        await page.mouse.up();
        await page.locator(".commit-row .arrival").waitFor({ timeout: 5000 });
        const off = await fromTheMiddle(summary);
        expect(off !== null && Math.abs(off) <= 1, `"${summary}" is ${off}px from the middle of the list`);
        await away(strip);
        // One on almost every commit: they don't run together.
        git(["update-ref", "--stdin"], crowd.map(([name, id]) => `create ${name} ${id}\n`).join(""));
        await page.keyboard.press("F5");
        for (let tries = 0; tries < 20 && strip.right.length < 50; tries++) strip = await readMarks();
        const gaps = strip.right.slice(1).map((y, index) => y - strip.right[index]);
        expect(strip.right.length >= 50, `only ${strip.right.length} marks on the right for ${crowd.length} branches`);
        expect(Math.min(...gaps) >= 3, `marks ${Math.min(...gaps)}px apart`);
        expect(strip.marks.length === before.marks.length, "your own branches' marks changed");
      } finally {
        git(["update-ref", "--stdin"], [`delete ${ref}\n`, ...crowd.map(([name]) => `delete ${name}\n`)].join(""));
        await list.evaluate((element) => element.scrollTo(0, 0));
        await page.keyboard.press("F5");
        await label.waitFor({ state: "detached", timeout: 10_000 });
      }
    });

    await step("keeps the details panel's edge off the marks, and still drags it", async () => {
      const width = () => page.locator(".details-frame").evaluate((element) => element.getBoundingClientRect().width);
      const box = await page.locator(".list-body").boundingBox();
      const [edge, y] = [box.x + box.width, Math.round(box.y + box.height / 2)];
      const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).className, { x: edge - 1, y });
      expect(!under.includes("resize-handle"), "the panel's edge lies over the marks on the right");
      const before = await width();
      const drag = async (from, to) => {
        await page.mouse.move(from, y);
        await page.mouse.down();
        await page.mouse.move(to, y, { steps: 4 });
        await page.mouse.up();
      };
      await drag(edge + 2, edge - 38);
      const wider = await width();
      await drag(edge - 38, edge + 2);
      expect(wider === before + 40, `dragged 40px, the panel went from ${before}px to ${wider}px wide`);
      expect((await width()) === before, "the panel isn't as wide as it was");
    });

    await step("scrolls with the wheel over a mark, and with the scrollbar where there's none", async () => {
      await list.evaluate((element) => element.scrollTo(0, 0));
      await page.evaluate(() => {
        window.__moves = [];
        const note = (text) => { window.__moves.push(`${Math.round(performance.now())} ${text}`.slice(0, 130)); };
        for (const type of ["pointermove", "mousemove", "wheel", "pointerleave", "pointerout", "scroll", "resize", "blur", "focus"])
          window.addEventListener(type, (e) => note(`${type} ${e.clientX ?? ""},${e.clientY ?? ""} b${e.buttons ?? ""} ${e.target?.className ?? ""}`), true);
        new MutationObserver((all) => { for (const one of all) {
          for (const node of one.addedNodes) if (node.classList?.contains("mark-card")) note(`+card ${node.innerText.split("\n")[0]}`);
          for (const node of one.removedNodes) if (node.classList?.contains("mark-card")) note("-card");
          if (one.type === "attributes" && one.target.classList?.contains("mark-card")) note(`card ${one.target.className} ${one.target.innerText.split("\n")[0]}`);
        } }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
      });
      const strip = await pointAtTheLowest();
      await page.mouse.wheel(0, 200);
      await page.waitForFunction(() => document.querySelector(".list-scroller").scrollTop > 100, null, { timeout: 5000 });
      // Between two marks, there's nothing over the scrollbar.
      const gap = strip.marks.findIndex((mark, index) => strip.marks[index + 1] - mark > 20);
      expect(gap >= 0, `no room between the marks at ${strip.marks.join(", ")}`);
      const between = strip.top + (strip.marks[gap] + strip.marks[gap + 1]) / 2;
      const seen = () => page.evaluate(({ x, y }) => ({
        now: Math.round(performance.now()),
        under: document.elementsFromPoint(x, y).slice(0, 4).map((e) => e.className),
        card: document.querySelector(".mark-card")?.innerText,
        glow: [...document.querySelectorAll(".mark-glow")].map((g) => g.getAttribute("style")),
        strip: JSON.stringify(document.querySelector(".list-markers").getBoundingClientRect()),
        list: ["scrollTop", "scrollHeight", "clientHeight"].map((k) => document.querySelector(".list-scroller")[k]),
        moves: window.__moves.slice(-30),
      }), { x: strip.x, y: between });
      context.log(`DIAG ${JSON.stringify({ x: strip.x, y: strip.y, top: strip.top, between, marks: strip.marks, right: strip.right })}`);
      await page.mouse.move(strip.x, between);
      try {
        await card.waitFor({ state: "detached", timeout: 3000 });
        context.log(`DIAG gone ${JSON.stringify(await seen())}`);
      } catch (error) {
        const stuck = await seen();
        await page.mouse.move(strip.x, between + 1);
        await page.waitForTimeout(500);
        throw new Error(`DIAG stuck ${JSON.stringify({ x: strip.x, y: strip.y, top: strip.top, between, marks: strip.marks, right: strip.right })} ${JSON.stringify(stuck)} THEN ${await card.count()} card(s) ${JSON.stringify((await seen()).moves.slice(-6))}`, { cause: error });
      }
      const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).className, { x: strip.x, y: between });
      expect(!under.includes("mark-target"), "a click between the marks isn't the scrollbar's");
      await away(strip);
    });

    await step("drags the scrollbar's thumb from under a mark, and goes to the mark when it's only clicked", async () => {
      // Chromium without a window hides its scrollbars; WebKit has them.
      if ((await list.evaluate((element) => element.offsetWidth - element.clientWidth)) === 0) return;
      const strip = await pointAtTheLowest();
      await page.mouse.down();
      await page.mouse.up();
      await still();
      // The thumb is around the mark now. Pressed a little off its middle, it doesn't move…
      const there = await scrolled();
      await page.mouse.move(strip.x, strip.y + 2);
      await card.waitFor({ timeout: 5000 });
      await page.mouse.down();
      expect((await scrolled()) === there, "pressing the thumb moved the list");
      // …until it's dragged, and it stays where it's dropped.
      await page.mouse.move(strip.x, strip.y - 40, { steps: 5 });
      await page.waitForFunction((there) => document.querySelector(".list-scroller").scrollTop < there - 100, there, { timeout: 5000 });
      await page.mouse.up();
      await still();
      expect((await scrolled()) < there - 100, "the list went back to the mark after the thumb was dragged from it");
      // Dragged back until the mark is under it, off its middle: a click on it goes to the mark.
      await list.evaluate((element, to) => element.scrollTo(0, to), there - 60);
      await page.mouse.move(strip.x, strip.y + 1);
      await card.waitFor({ timeout: 5000 });
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForFunction((there) => Math.abs(document.querySelector(".list-scroller").scrollTop - there) <= 1, there, { timeout: 5000 });
      await away(strip);
    });
  });
}
