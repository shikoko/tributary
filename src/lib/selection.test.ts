import { describe, expect, it } from "vitest";
import type { CommitRow } from "../api";
import { stepThrough } from "./search";
import { firstCommit, keptCommit, NO_SELECTION, selectCommit } from "./selection";

const row = (id: string, kind = "commit") => ({ id, kind, parents: [], refs: [] }) as unknown as CommitRow;
const commits = [row("wt", "worktree"), row("a"), row("b"), row("c"), row("d")];
const indexById = new Map(commits.map((c, i) => [c.id, i]));
const pick = (current: typeof NO_SELECTION, id: string | null, how = {}) => selectCommit(current, id, how, commits, indexById);

describe("selectCommit", () => {
  it("selects one commit and remembers it as the anchor", () => {
    expect(pick(NO_SELECTION, "b")).toEqual({ selectedId: "b", ids: null, anchor: "b" });
  });

  it("selects a range with shift, leaving out the uncommitted changes", () => {
    const fromD = pick(NO_SELECTION, "d");
    expect(pick(fromD, "wt", { extend: true })).toEqual({ selectedId: "wt", ids: null, anchor: "wt" });
    expect(pick(fromD, "b", { extend: true })).toEqual({ selectedId: "b", ids: ["b", "c", "d"], anchor: "d" });
  });

  it("adds and removes commits with ⌘ or Ctrl", () => {
    const two = pick(pick(NO_SELECTION, "a"), "c", { toggle: true });
    expect(two.ids).toEqual(["a", "c"]);
    const back = pick(two, "c", { toggle: true });
    expect(back).toEqual({ selectedId: "a", ids: null, anchor: "c" });
  });

  it("clears the selection but keeps the anchor", () => {
    expect(pick({ selectedId: "a", ids: ["a", "b"], anchor: "a" }, null)).toEqual({ selectedId: null, ids: null, anchor: "a" });
  });
});

describe("stepThrough", () => {
  it("moves to the next or previous index, wrapping around", () => {
    expect(stepThrough([2, 5, 9], -1, 1)).toBe(2);
    expect(stepThrough([2, 5, 9], 5, 1)).toBe(9);
    expect(stepThrough([2, 5, 9], 9, 1)).toBe(2);
    expect(stepThrough([2, 5, 9], 5, -1)).toBe(2);
    expect(stepThrough([2, 5, 9], 2, -1)).toBe(9);
    expect(stepThrough([], 0, 1)).toBeUndefined();
  });
});

describe("the commit selected once the list has been loaded again", () => {
  const listed = (ids: string[], headCommit: string | null = "a") => ({ commits: ids.map((id) => row(id, id === "wt" ? "worktree" : "commit")), headCommit });
  const before = listed(["wt", "a", "x1", "x2", "b", "c"]);

  it("is the same one while it's there, wherever it went", () => {
    expect(keptCommit("b", before, listed(["new", "wt", "a", "b", "c"], "new"))).toBe("b");
    expect(keptCommit("wt", before, before)).toBe("wt");
  });

  it("is none when none was, however often it's loaded", () => {
    expect(keptCommit(null, before, listed(["wt", "a", "b", "c"]))).toBeNull();
  });

  it("is the first one made in a repository that had none", () => {
    expect(keptCommit(null, listed([], null), listed(["a"]))).toBe("a");
    expect(keptCommit(null, null, listed(["wt", "a"]))).toBe("a");
  });

  it("is the one after it when its branch was deleted, not the one checked out", () => {
    const deleted = listed(["wt", "a", "b", "c"]);
    expect(keptCommit("x1", before, deleted)).toBe("b");
    expect(keptCommit("x2", before, deleted)).toBe("b");
  });

  it("is the one before it when nothing's left after it", () => {
    expect(keptCommit("c", before, listed(["wt", "a", "x1", "x2", "b"]))).toBe("b");
  });

  it("is the one checked out once the changes selected are committed or discarded", () => {
    expect(keptCommit("wt", before, listed(["new", "a", "x1", "x2", "b", "c"], "new"))).toBe("new");
    expect(keptCommit("wt", listed(["wt", "x1", "a"]), listed(["x1", "a"]))).toBe("a");
  });

  it("is the one checked out when that moved, as an amend or a rebase moves it", () => {
    expect(keptCommit("a", before, listed(["wt", "x1", "amended", "b"], "amended"))).toBe("amended");
    expect(keptCommit("b", before, listed(["wt", "moved", "b2", "c"], "moved"))).toBe("moved");
  });

  it("is the one checked out, or the newest, when the list is all others", () => {
    expect(keptCommit("b", before, listed(["y", "z"]))).toBe("y");
    expect(keptCommit("b", before, listed(["y", "z"], "z"))).toBe("z");
    expect(keptCommit("never listed", before, listed(["wt", "a", "b"]))).toBe("a");
    expect(keptCommit("b", before, listed([], null))).toBeNull();
  });

  it("is the one checked out when a repository opens, or the newest when that isn't listed", () => {
    expect(firstCommit(before)).toBe("a");
    expect(firstCommit(listed(["wt", "b"]))).toBe("wt");
    expect(firstCommit(listed([], null))).toBeNull();
  });
});
