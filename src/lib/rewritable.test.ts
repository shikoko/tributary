import { describe, expect, it } from "vitest";
import type { CommitRow } from "../api";
import { needsAllCommits, rewritable, showsSome } from "./graph";

const onBranch = { headBranch: "main", headCommit: "c3" };
const detached = { headBranch: null, headCommit: "c3" };

describe("rewritable", () => {
  const commit = (id: string, parents: string[]) => ({ id, kind: "commit", parents, summary: id, refs: [] }) as unknown as CommitRow;
  const commits = [commit("c3", ["c2"]), commit("c2", ["c1"]), commit("c1", [])];
  const byId = new Map(commits.map((c) => [c.id, c]));
  const history = new Set(["c3", "c2", "c1"]);

  it("lists the commits after one on the checked-out branch", () => {
    expect((rewritable(commits[2], { ...onBranch, commits }, history, byId) as CommitRow[]).map((c) => c.id)).toEqual(["c3", "c2"]);
  });

  it("says why it can't", () => {
    expect(rewritable(commits[2], { ...detached, commits }, history, byId)).toBe("check out a branch first");
    expect(rewritable(commits[0], { ...onBranch, commits }, history, byId)).toBe("main has nothing after this commit");
    expect(rewritable(commit("x", []), { ...onBranch, commits }, history, byId)).toBe("not part of main");
  });

  it("needs every commit loaded, not only a file's or a search's", () => {
    expect(rewritable(commits[2], { ...onBranch, commits, paths: ["a.txt"] }, history, byId)).toBe('turn off "Only these commits" first');
    expect(rewritable(commits[2], { ...onBranch, commits, only: ["c3", "c1"] }, history, byId)).toBe('turn off "Only these commits" first');
    expect(rewritable(commits[2], { ...onBranch, commits, paths: [], only: [] }, history, byId)).not.toBeTypeOf("string");
  });
});

describe("showsSome and needsAllCommits", () => {
  it("tell when only some commits are loaded, and what to turn off", () => {
    expect(showsSome({ paths: [], only: [] })).toBe(false);
    expect(showsSome({})).toBe(false);
    expect(showsSome({ paths: ["docs/"] })).toBe(true);
    expect(showsSome({ only: ["c1"] })).toBe(true);
    expect(needsAllCommits({ paths: [], only: [] })).toBeNull();
    expect(needsAllCommits({ only: ["c1"] })).toBe('turn off "Only these commits" first');
    expect(needsAllCommits({ paths: ["a.txt"], only: ["c1"] })).toBe('turn off "Only these commits" first');
  });
});
