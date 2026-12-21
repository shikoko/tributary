// Where the search box's kind of search is drawn, in the screen's own pixels: for the smoke
// test's check that it sits in the middle of its box (steps/merging.mjs).
import { decodePng } from "../../e2e/png.mjs";

/**
 * Where the search box's kind of search ("Everything") is drawn in its box, in `page`'s own
 * screen pixels: the rows of the box above its capitals and below them, and the row of their
 * baseline and of the baseline of what's typed beside it (the box's placeholder). The words are
 * swapped for H's for it, in their own font and place (flat on the baseline, as tall as
 * capitals), and put back. The box's rows are those, in a column just after the H's, unlike
 * the search box's background above it; a row is the H's where, between their ends, one pixel
 * differs from the next by at least half the most any does. Their baseline is the last such
 * row. The rows above them are what's left of the box over the capitals' height in whole
 * screen pixels (the name's own height, --cap-pixels), as in centred.mjs: their top row is
 * only partly covered, and with the font hinted, as on the CI's Linux, it can be too faint to
 * count.
 */
export async function searchKindRows(page) {
  const scale = await page.evaluate(() => devicePixelRatio);
  const where = await page.evaluate(() => {
    const label = document.querySelector(".search-mode-label");
    const input = document.querySelector(".search input");
    window.__searchKind = [label.firstChild.data, input.placeholder];
    label.firstChild.data = "HH";
    input.placeholder = "HH";
    const range = document.createRange();
    range.selectNodeContents(label);
    const words = range.getBoundingClientRect();
    const box = label.parentElement.getBoundingClientRect();
    const capitals = label.getBoundingClientRect().height;
    // The placeholder's H's, from where the box's words start, as wide as the name's.
    const typed = input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingLeft);
    return { top: box.top, bottom: box.bottom, left: words.left, right: words.right, typed, capitals };
  });
  let shot;
  try {
    shot = decodePng(await page.screenshot());
  } finally {
    await page.evaluate(() => {
      const [name, placeholder] = window.__searchKind;
      document.querySelector(".search-mode-label").firstChild.data = name;
      document.querySelector(".search input").placeholder = placeholder;
    });
  }
  const difference = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const column = Math.round((where.right + 4) * scale);
  const outside = shot.at(column, Math.round((where.top - 2) * scale));
  let [top, bottom] = Array(2).fill(Math.round(((where.top + where.bottom) / 2) * scale));
  while (difference(shot.at(column, top - 1), outside) > 6) top--;
  while (difference(shot.at(column, bottom + 1), outside) > 6) bottom++;
  /** The last row of the H's between `left` and `right` (CSS pixels): their baseline. */
  const baseline = (left, right) => {
    const rows = [];
    for (let y = top; y <= bottom; y++) {
      let sharpest = 0;
      for (let x = Math.ceil(left * scale) + 1; x < Math.floor(right * scale); x++) sharpest = Math.max(sharpest, difference(shot.at(x, y), shot.at(x - 1, y)));
      rows.push(sharpest);
    }
    const full = Math.max(...rows);
    return bottom - [...rows].reverse().findIndex((value) => value >= full / 2);
  };
  const last = baseline(where.left, where.right);
  const height = bottom - top + 1;
  const below = bottom - last;
  return { height, above: height - below - Math.round(where.capitals * scale), below, baseline: last, typedBaseline: baseline(where.typed, where.typed + where.right - where.left) };
}
