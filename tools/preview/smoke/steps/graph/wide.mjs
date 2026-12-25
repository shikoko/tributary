// The smoke test's graph steps, continued: more branches side by side than the graph has room for, and scrolling sideways to them.
import { execFileSync } from "node:child_process";
import { addParallelBranches, PARALLEL_BRANCHES } from "../../../demo/parallel.mjs";

/** Runs among `graph.mjs`'s steps, on the same window and demos. */
export default async function (context) {
  const { demos, page, step, accessible, expect, still, scrollList, row, restoreSize } = context;
  const list = page.locator(".list-scroller");
  const bar = page.locator(".graph-scrollbar");
  /** The newest commit of the branches added. */
  const added = row("Dim the lines around the cursor");
  /** How far along the scrollbar is and the most it can be, and how far along the graph is drawn. */
  const read = () =>
    page.evaluate(() => {
      const bar = document.querySelector(".graph-scrollbar");
      return { left: Math.round(bar.scrollLeft), most: bar.scrollWidth - bar.clientWidth, drawn: parseFloat(document.querySelector(".commit-list").style.getPropertyValue("--graph-left")) };
    });
  /**
   * Waits for the graph to be where `there` says it should, given what `read` does, and drawn as far
   * along as its scrollbar is: it glides, which can take a while to start on a busy computer.
   */
  const goes = async (there, how) => {
    let now;
    for (let tries = 0; tries < 80; tries++) {
      now = await read();
      if (now.drawn === now.left && (await there(now))) return now;
      await page.waitForTimeout(60);
    }
    throw new Error(`${how}, the scrollbar is ${now.left}px along, of ${now.most}, and the graph is drawn ${now.drawn}px along`);
  };
  /** How far the picture (or dot) of the commit in `row` is in from the graph column's edges: it's on screen when neither is below 0. */
  const inside = async (row) => {
    const [node, column] = [await row.locator(".graph-node").boundingBox(), await page.locator(".graph-heading").boundingBox()];
    return Math.min(node.x - column.x, column.x + column.width - (node.x + node.width));
  };
  /** A commit in the first lane, with commits of the branches added around it. */
  const main = row("Prepare the 0.3 release notes");
  /** Scrolls the list down to `row`, to the middle: only the rows on screen are drawn. */
  const reach = async (row) => {
    await scrollList("start");
    // The rows drawn before are still there until the list is drawn again.
    await still();
    for (let screen = 0; screen < 20 && (await row.count()) === 0; screen++) {
      await list.evaluate((element) => element.scrollBy(0, element.clientHeight / 2));
      await still();
    }
    await row.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await still();
  };
  /** The commit on screen in the lane furthest to the right, of those where `counts` its right edge and the graph column's. */
  const furthest = async (counts) => {
    const nodes = await page.evaluate(() => {
      const edge = document.querySelector(".graph-heading").getBoundingClientRect().right;
      const { top, bottom } = document.querySelector(".list-scroller").getBoundingClientRect();
      return [...document.querySelectorAll(".commit-row")]
        .map((row) => ({ id: row.id, row: row.getBoundingClientRect(), node: row.querySelector(".graph-node")?.getBoundingClientRect() }))
        .filter(({ row, node }) => node && row.top >= top && row.bottom <= bottom - 20)
        .map(({ id, node }) => ({ id, right: node.right, edge }));
    });
    const [found] = nodes.filter(({ right, edge }) => counts(right, edge)).sort((a, b) => b.right - a.right);
    expect(found, `none of the ${nodes.length} commits on screen is where one is looked for`);
    return page.locator(`[id="${found.id}"]`);
  };
  const middle = async () => {
    const box = await bar.boundingBox();
    const { y, height } = await list.boundingBox();
    return { x: box.x + box.width / 2, y: y + height / 2 };
  };

  expect((await bar.count()) === 0, "the graph has a scrollbar with every lane in view");
  addParallelBranches(demos.notebook);
  // Narrow enough for the first and the last lanes never to be in view at once.
  const size = page.viewportSize();
  await page.setViewportSize({ width: 1000, height: size.height });
  try {
    await page.keyboard.press("F5");
    await scrollList("start");
    await added.waitFor({ timeout: 15_000 });
    await bar.waitFor({ timeout: 5000 });
    await still();

    await step("scrolls sideways to the lanes that don't fit, with its scrollbar, the wheel and the arrow keys", async () => {
      await goes(({ left, most }) => left === 0 && most > 40, "At first");
      // Along the bottom of the graph's own column.
      const [box, column, body] = [await bar.boundingBox(), await page.locator(".graph-heading").boundingBox(), await list.boundingBox()];
      expect(Math.abs(box.x - column.x) <= 1 && Math.abs(box.width - column.width) <= 1, `the scrollbar is from ${box.x} for ${box.width}px, and the graph's column from ${column.x} for ${column.width}px`);
      expect(Math.abs(box.y + box.height - (body.y + body.height)) <= 1, "the scrollbar isn't at the bottom of the list");
      // Off the rows, so no commit's card covers the details.
      await page.mouse.move(5, 5);
      await page.locator(".commit-preview").waitFor({ state: "detached", timeout: 5000 });
      await accessible("a graph with more lanes than fit");

      const { x, y } = await middle();
      await page.mouse.move(x, y);
      await page.keyboard.down("Shift");
      await page.mouse.wheel(0, 30);
      await page.keyboard.up("Shift");
      await goes(({ left }) => left === 30, "With Shift and the wheel turned 30px");
      await page.mouse.wheel(-20, 2);
      await goes(({ left }) => left === 10, "With a touchpad, 20px back");
      // Up and down is still the list's.
      const top = await list.evaluate((element) => element.scrollTop);
      await page.mouse.wheel(0, 90);
      await page.waitForFunction((top) => document.querySelector(".list-scroller").scrollTop > top, top, { timeout: 5000 });
      await still();
      await goes(({ left }) => left === 10, "With the wheel turned down");
      await scrollList("start");
      await list.focus();
      await page.keyboard.press("ArrowRight");
      const along = await goes(({ left, most }) => left >= Math.min(30, most), "With the right arrow key");
      expect(along.left <= 40, `the right arrow key went ${along.left - 10}px along, more than a lane`);
      for (let press = 0; press < 3; press++) await page.keyboard.press("ArrowLeft");
      await goes(({ left }) => left === 0, "With the left arrow key");
    });

    await step("brings a picked commit's lane into view, and goes back for one at the start", async () => {
      await reach(main);
      await goes(({ left }) => left === 0, "Before picking");
      const far = await furthest((right, edge) => right > edge + 20);
      await far.locator(".summary").click();
      await goes(async () => (await inside(far)) >= 0, "With a commit past the edge picked");
      expect((await inside(main)) < 0, "the first lane is in view too: nothing had to scroll");
      await main.locator(".summary").click();
      await goes(async () => (await inside(main)) >= 0, "With a commit in the first lane picked");
    });

    await step("keeps a picked commit's lane in view as its details slide in and the graph gets narrower", async () => {
      await list.focus();
      await page.keyboard.press("Escape");
      await page.locator(".details").waitFor({ state: "detached", timeout: 5000 });
      await still();
      await reach(main);
      await goes(({ left }) => left === 0, "With the details closed");
      const picked = await furthest((right, edge) => right <= edge);
      const before = (await page.locator(".graph-heading").boundingBox()).width;
      await picked.locator(".summary").click();
      await page.locator(".details").waitFor({ timeout: 5000 });
      await still();
      const { width } = await page.locator(".graph-heading").boundingBox();
      expect(width < before, `the graph is ${width}px wide with the details open, and was ${before}px`);
      await goes(async ({ left }) => left > 0 && (await inside(picked)) >= 0, "With a commit's details opened");
      await main.locator(".summary").click();
      await goes(({ left }) => left === 0, "Back at the first lane");
    });

    await step("draws the lines where the commits are, scrolled sideways, and fades out at the edges", async () => {
      await page.mouse.move(5, 5);
      await bar.evaluate((element) => element.scrollTo({ left: 37 }));
      await goes(({ left }) => left === 37, "Scrolled 37px");
      await still();
      // The columns with a line in them, halfway down a row without a commit in the graph's way: the
      // lanes' middles, 37px further left than they are at the start.
      const lanes = await page.evaluate(() => {
        const canvas = document.querySelector(".graph-canvas");
        const scale = canvas.width / parseFloat(canvas.style.width);
        const data = canvas.getContext("2d").getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data;
        const found = [];
        for (let x = 0, start = -1; x <= canvas.width; x++) {
          const painted = x < canvas.width && data[x * 4 + 3] > 128;
          if (painted && start < 0) start = x;
          if (!painted && start >= 0) {
            if ((x - start) / scale < 5) found.push((start + x) / 2 / scale);
            start = -1;
          }
        }
        return found;
      });
      expect(lanes.length >= 5, `only ${lanes.length} lanes are drawn`);
      const pictures = await page.evaluate(() => {
        const column = document.querySelector(".graph-heading").getBoundingClientRect().left;
        return [...document.querySelectorAll(".graph-node")].map((node) => (node.getBoundingClientRect().left + node.getBoundingClientRect().right) / 2 - column);
      });
      const apart = (x) => Math.min(...lanes.map((lane) => Math.abs(lane - x)));
      const lined = pictures.filter((x) => x > lanes[0] - 1 && x < lanes.at(-1) + 1);
      expect(lined.length >= 5, `only ${lined.length} commits are over the lanes drawn`);
      // A lane that ends or starts further down has no line at this height: most have one.
      expect(lined.filter((x) => apart(x) < 1).length >= lined.length / 2, `the pictures are ${lined.map((x) => apart(x).toFixed(1)).join(", ")}px from the lines`);
      const mask = await page.locator(".graph-canvas").evaluate((element) => getComputedStyle(element).maskImage || getComputedStyle(element).webkitMaskImage);
      expect(/28px/.test(mask), `the graph's edges don't fade: ${mask}`);
      await bar.evaluate((element) => element.scrollTo({ left: 0 }));
      await goes(({ left }) => left === 0, "Back at the start");
    });
  } finally {
    execFileSync("git", ["-C", demos.notebook, "branch", "-q", "-D", ...PARALLEL_BRANCHES]);
    await restoreSize(size);
    await scrollList("start");
    await page.keyboard.press("F5");
    await added.waitFor({ state: "detached", timeout: 15_000 });
  }

  await step("has no scrollbar once every lane fits again", async () => {
    await bar.waitFor({ state: "detached", timeout: 5000 });
    expect((await page.locator(".commit-list").evaluate((element) => element.style.getPropertyValue("--graph-left"))) === "0px", "the graph isn't back at its start");
  });
}
