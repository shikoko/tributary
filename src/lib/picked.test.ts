import { describe, expect, it } from "vitest";
import type { CommitRow } from "../api";
import { selectable } from "./picked";

const commit = (id: string, parents = 1, kind = "commit") => ({ kind, id, parents: Array.from({ length: parents }, (_, n) => `${id}-parent${n}`), refs: [] }) as unknown as CommitRow;

describe("selectable", () => {
  const listed = [commit("worktree", 0, "worktree"), commit("m5"), commit("m4", 2), commit("m3"), commit("m2"), commit("other"), commit("m1")];
  const missing = new Set(["m5", "m4", "m3", "m2", "m1", "worktree", "not-loaded"]);

  it("offers the listed commits among them, newest first", () => {
    expect(selectable(listed, new Set(["m5", "m3", "m2"]), null)).toEqual({ ids: ["m5", "m3", "m2"], notIn: null, merges: 0 });
  });

  it("leaves out merges, which can't be cherry-picked with the others, and counts them", () => {
    expect(selectable(listed, missing, null)).toEqual({ ids: ["m5", "m3", "m2", "m1"], notIn: null, merges: 1 });
  });

  it("leaves out the commits the branch has a copy of already, and names it", () => {
    expect(selectable(listed, missing, { onto: "stable", ids: new Set(["m3", "m4"]) })).toEqual({ ids: ["m5", "m2", "m1"], notIn: "stable", merges: 0 });
  });

  it("names the branch only when it leaves one out", () => {
    expect(selectable(listed, new Set(["m5", "m2"]), { onto: "stable", ids: new Set(["m3"]) })).toEqual({ ids: ["m5", "m2"], notIn: null, merges: 0 });
  });

  it("offers nothing without a list", () => {
    expect(selectable(listed, null, null)).toEqual({ ids: [], notIn: null, merges: 0 });
  });
});
