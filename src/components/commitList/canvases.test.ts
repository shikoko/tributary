import { describe, expect, it } from "vitest";
import type { CommitRow } from "../../api";
import type { CanvasColors } from "../../lib/applyAppearance";
import { markRect, marksNear, scrollMarks } from "./canvases";

const commit = (id: string, column: number, branches: string[] = [], remotes: string[] = []) =>
  ({
    id,
    graph: { column, lines: [] },
    refs: [...branches.map((name) => ({ kind: "branch", name, current: false })), ...remotes.map((name) => ({ kind: "remote", name, current: false }))],
  }) as unknown as CommitRow;

const colors = { lanes: ["#lane0", "#lane1"], match: "#match", accent: "#accent", ring: "#ring" } as unknown as CanvasColors;

describe("scrollMarks", () => {
  // Four commits in four rows of 10px, on a strip as tall as the list: row middles at 5, 15, 25, 35.
  const commits = [commit("a", 0, ["main"]), commit("b", 1), commit("c", 1, ["feat/door"]), commit("d", 0)];
  const indexById = new Map(commits.map((each, index) => [each.id, index]));
  const marks = scrollMarks({
    commits,
    slotOf: [0, 1, 2, 3],
    indexById,
    rowHeight: 10,
    contentHeight: 40,
    height: 40,
    matchIds: new Set(["b"]),
    headId: "a",
    selectedIds: new Set(["c"]),
    colors,
  });

  it("marks branch tips in their lanes' colours, then matches, the checked-out commit and the selection", () => {
    expect(marks.map((mark) => [mark.kind, mark.index, mark.y, mark.color])).toEqual([
      ["branch", 0, 5, "#lane0"],
      ["branch", 2, 25, "#lane1"],
      ["match", 1, 15, "#match"],
      ["head", 0, 5, "#accent"],
      ["selected", 2, 25, "#ring"],
    ]);
  });

  it("finds the marks within a few pixels of the pointer, nearest first", () => {
    expect(marksNear(marks, 24).map((mark) => [mark.kind, mark.index])).toEqual([
      ["branch", 2],
      ["selected", 2],
    ]);
    expect(marksNear(marks, 11).map((mark) => mark.kind)).toEqual(["match"]);
  });

  it("reaches a little further for the nearest commit's marks when none is that near", () => {
    expect(marksNear(marks, 31).map((mark) => [mark.kind, mark.index])).toEqual([
      ["branch", 2],
      ["selected", 2],
    ]);
    // Both 5px away: one commit's, not both.
    expect(new Set(marksNear(marks, 20).map((mark) => mark.index)).size).toBe(1);
    expect(marksNear(marks, 33)).toEqual([]);
    expect(marksNear([], 5)).toEqual([]);
  });

  it("places each mark on the strip: branch tips on its left, the checked-out commit full width and thicker", () => {
    const [main, , match, head] = marks;
    expect(markRect(main, 12)).toEqual({ x: 1, y: 4, width: 5, height: 2 });
    expect(markRect(head, 12)).toEqual({ x: 0, y: 4, width: 12, height: 3 });
    expect(markRect(match, 12)).toEqual({ x: 1, y: 14, width: 10, height: 2 });
    // A narrower strip takes less off the sides.
    expect(markRect(main, 6)).toEqual({ x: 0, y: 4, width: 3, height: 2 });
    expect(markRect(match, 6)).toEqual({ x: 0.5, y: 14, width: 5, height: 2 });
  });
});

describe("the marks of remote branches", () => {
  /** The marks of `commits`, one row each, on a strip `step` pixels tall for each of them. */
  const marksOf = (commits: CommitRow[], step = 10, more: { matchIds?: Set<string>; headId?: string; selectedIds?: Set<string> } = {}) =>
    scrollMarks({
      commits,
      slotOf: commits.map((_, index) => index),
      indexById: new Map(commits.map((each, index) => [each.id, index])),
      rowHeight: step,
      contentHeight: commits.length * step,
      height: commits.length * step,
      matchIds: null,
      headId: null,
      selectedIds: new Set(),
      colors,
      ...more,
    });
  const remote = (index: number, column = 0) => commit(`c${index}`, column, [], [`origin/feature-${index}`]);

  it("are for commits with no branch of your own, in their lanes' colours", () => {
    const marks = marksOf([commit("a", 0, ["main"], ["origin/main"]), commit("b", 1, [], ["origin/door"]), commit("c", 1), commit("d", 0, ["sink"], ["origin/tap"])]);
    // One mark each: yours, where there's one of yours, whatever else is there.
    expect(marks.map((mark) => [mark.kind, mark.index, mark.color])).toEqual([
      ["branch", 0, "#lane0"],
      ["remote", 1, "#lane1"],
      ["branch", 3, "#lane0"],
    ]);
  });

  it("mark where a branch is on its remote when that isn't where yours is", () => {
    const marks = marksOf([commit("a", 0, ["main"]), commit("b", 0), commit("c", 0, [], ["origin/main"])]);
    expect(marks.map((mark) => [mark.kind, mark.index])).toEqual([
      ["branch", 0],
      ["remote", 2],
    ]);
  });

  it("are under the marks of a search match, the checked-out commit and the selection", () => {
    const marks = marksOf([remote(0), remote(1)], 10, { matchIds: new Set(["c1"]), headId: "c0", selectedIds: new Set(["c1"]) });
    expect(marks.map((mark) => mark.kind)).toEqual(["remote", "remote", "match", "head", "selected"]);
  });

  it("aren't made for tags and stashes", () => {
    const tagged = { ...commit("a", 0), refs: [{ kind: "tag", name: "v1", current: false }, { kind: "stash", name: "stash@{0}", current: false }] } as unknown as CommitRow;
    expect(marksOf([tagged])).toEqual([]);
  });

  it("are left out when they'd run together: at least 4 pixels apart, the newest first", () => {
    const drawn = (marks: ReturnType<typeof marksOf>) => marks.filter((mark) => !mark.crowded).map((mark) => mark.index);
    // A pixel each: every fourth is drawn, and the rest can still be pointed at.
    const marks = marksOf(Array.from({ length: 12 }, (_, index) => remote(index)), 1);
    expect(marks).toHaveLength(12);
    expect(drawn(marks)).toEqual([0, 4, 8]);
    expect(drawn(marksOf(Array.from({ length: 5 }, (_, index) => remote(index)), 4))).toEqual([0, 1, 2, 3, 4]);
  });

  it("never fill the strip, however many there are", () => {
    const count = 5000;
    const commits = Array.from({ length: count }, (_, index) => remote(index));
    const marks = marksOf(commits, 800 / count);
    const tops = marks.filter((mark) => !mark.crowded).map((mark) => markRect(mark, 12).y);
    expect(tops.length).toBeGreaterThan(150);
    expect(Math.min(...tops.slice(1).map((top, index) => top - tops[index]))).toBeGreaterThanOrEqual(4);
  });

  it("never have your own branches' marks left out, nor are left out for those: they're beside them", () => {
    const marks = marksOf([commit("a", 0, ["one"]), remote(1), commit("b", 0, ["two"]), commit("c", 0, ["three"]), remote(4)], 1);
    expect(marks.map((mark) => [mark.kind, mark.index, Boolean(mark.crowded)])).toEqual([
      ["branch", 0, false],
      ["remote", 1, false],
      ["branch", 2, false],
      ["branch", 3, false],
      ["remote", 4, true],
    ]);
  });

  it("are on the strip's right, a pixel from yours on its left", () => {
    const [mine, theirs] = marksOf([commit("a", 0, ["main"]), remote(1)]);
    for (const width of [6, 12, 15, 17]) {
      const [left, right] = [markRect(mine, width), markRect(theirs, width)];
      expect(left.x + left.width + 1, `on a strip ${width}px wide`).toBe(right.x);
      expect(right.x + right.width).toBeLessThanOrEqual(width);
      expect(right.width).toBeGreaterThanOrEqual(2);
      expect(left.width).toBeGreaterThanOrEqual(right.width);
    }
    expect(markRect(theirs, 12)).toEqual({ x: 7, y: 14, width: 4, height: 2 });
    expect(markRect(theirs, 6)).toEqual({ x: 4, y: 14, width: 2, height: 2 });
  });

  describe("beside one of your own", () => {
    // Yours at 1px down the strip, the remote's at 3.
    const marks = marksOf([commit("a", 0, ["main"]), remote(1)], 2);
    const near = (y: number, right: boolean, among = marks) => marksNear(among, y, right).map((mark) => mark.kind);

    it("come first when the pointer is on their side, and yours on yours", () => {
      expect(near(1, false)).toEqual(["branch", "remote"]);
      expect(near(3, false)).toEqual(["branch", "remote"]);
      expect(near(1, true)).toEqual(["remote", "branch"]);
      expect(near(3, true)).toEqual(["remote", "branch"]);
    });

    it("are found from either side when they're alone there", () => {
      const alone = marksOf([remote(0), commit("a", 0), commit("b", 0, ["main"])]);
      expect(near(5, false, alone)).toEqual(["remote"]);
      expect(near(25, true, alone)).toEqual(["branch"]);
      // A little further away than right on it, too.
      expect(near(11, false, alone)).toEqual(["remote"]);
    });

    it("leave the nearest first among the rest, whichever side the pointer is on", () => {
      // Your branch at 1px, the checked-out commit at 3, and nothing of a remote's.
      const mine = marksOf([commit("a", 0, ["one"]), commit("b", 0)], 2, { headId: "b" });
      expect(near(1, true, mine)).toEqual(["branch", "head"]);
      expect(near(1, false, mine)).toEqual(["branch", "head"]);
    });

    it("reach a little further for one commit's marks, on the pointer's side", () => {
      // Yours at 5px and the remote's at 6, with the pointer 5 or 6 pixels away.
      const pair = marksOf([...Array.from({ length: 5 }, (_, index) => commit(`x${index}`, 0)), commit("a", 0, ["main"]), remote(6)], 1);
      expect(near(11.4, false, pair)).toEqual(["branch"]);
      expect(near(11.4, true, pair)).toEqual(["remote"]);
    });
  });
});
