// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { CommitRow, RefKind } from "../../api";
import type { CanvasColors } from "../../lib/applyAppearance";
import { commitRow, render } from "../../test/interface";
import { marksNear, scrollMarks } from "./canvases";
import { MarkHover } from "./MarkHover";

const colors = { lanes: ["#aa0000", "#00aa00"], match: "#0000aa", accent: "#00aaaa", ring: "#ffffff" } as unknown as CanvasColors;
/** A commit with labels, like `branch:main`. */
const commit = (id: string, ...labels: string[]) => {
  const refs = labels.map((label) => ({ kind: label.slice(0, label.indexOf(":")) as RefKind, name: label.slice(label.indexOf(":") + 1), current: false }));
  return { ...commitRow(`Commit ${id}`, id), graph: { column: 0, lines: [] }, refs } as unknown as CommitRow;
};

interface Pointed {
  /** How tall each commit's row is on the strip, in pixels. */
  step?: number;
  /** The commit whose mark the pointer is on, on the strip's right half. */
  at?: number;
  headId?: string;
  matchIds?: Set<string>;
  headBranch?: string | null;
}

/** The card for the marks of `commits` the pointer is on. */
function card(commits: CommitRow[], { step = 20, at = 0, headId, matchIds, headBranch = "main" }: Pointed = {}) {
  const height = commits.length * step;
  const indexById = new Map(commits.map((each, index) => [each.id, index]));
  const slotOf = commits.map((_, index) => index);
  const marks = scrollMarks({ commits, slotOf, indexById, rowHeight: step, contentHeight: height, height, matchIds: matchIds ?? null, headId: headId ?? null, selectedIds: new Set(), colors });
  const strip = { top: 0, right: 300, bottom: height, width: 12 };
  const { container } = render(<MarkHover near={marksNear(marks, (at + 0.5) * step, true)} strip={strip} commits={commits} headBranch={headBranch} />);
  const texts = (selector: string) => [...container.querySelectorAll(selector)].map((element) => element.textContent);
  return {
    names: texts(".mark-entry-name"),
    states: texts(".mark-entry-states"),
    more: texts(".mark-entry-more"),
    summaries: texts(".mark-entry-summary"),
    /** Where the marks lit up are on the strip: from its left, and their width. */
    lit: [...container.querySelectorAll<HTMLElement>(".mark-glow")].map(({ style }) => [parseFloat(style.left) - 288, parseFloat(style.width)]),
  };
}

describe("the card on a mark beside the scrollbar", () => {
  it("names a branch that's only on a remote with the remote's name", () => {
    const { names, summaries, lit } = card([commit("a", "remote:origin/feature/door")]);
    expect(names).toEqual(["origin/feature/door"]);
    expect(summaries).toEqual(["Commit a"]);
    // On the strip's right half.
    expect(lit).toEqual([[7, 4]]);
  });

  it("names a branch that's here and on the remote once, on the strip's left", () => {
    const { names, lit } = card([commit("a", "branch:main", "remote:origin/main", "remote:fork/main")]);
    expect(names).toEqual(["main"]);
    expect(lit).toEqual([[1, 5]]);
  });

  it("names yours first, then the others that are only on a remote", () => {
    expect(card([commit("a", "remote:origin/release", "branch:main", "remote:origin/main", "tag:v1")]).names).toEqual(["main, origin/release"]);
  });

  it("names every remote a branch is on", () => {
    expect(card([commit("a", "remote:origin/door", "remote:fork/door")]).names).toEqual(["origin/door, fork/door"]);
  });

  it("says what else a remote branch's commit is", () => {
    const { names, states } = card([commit("a", "remote:origin/door")], { headId: "a", matchIds: new Set(["a"]), headBranch: null });
    expect(names).toEqual(["origin/door"]);
    expect(states).toEqual(["Checked out · Matches the search"]);
  });

  it("still says what a mark with no branch is", () => {
    expect(card([commit("a", "tag:v1")], { matchIds: new Set(["a"]) }).names).toEqual(["Matches the search"]);
    expect(card([commit("a")], { headId: "a" }).names).toEqual(["main"]);
  });
});

describe("the card where there are too many remote branches to draw", () => {
  // A pixel apart: c0, c4 and c8 are drawn.
  const crowd = Array.from({ length: 12 }, (_, index) => commit(`c${index}`, `remote:origin/feature-${index}`));

  it("names the nearest ones, drawn or not, and counts the rest", () => {
    const { names, more } = card(crowd, { step: 1, at: 6 });
    expect(names[0]).toBe("origin/feature-6");
    expect(names).toHaveLength(3);
    expect(more).toEqual(["and 6 more commits here"]);
  });

  it("lights up those that are drawn, and the one a click goes to", () => {
    expect(card(crowd, { step: 1, at: 6 }).lit).toHaveLength(3);
    expect(card(crowd, { step: 1, at: 4 }).lit).toHaveLength(3);
  });
});
