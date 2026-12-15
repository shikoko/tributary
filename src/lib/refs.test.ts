import { describe, expect, it } from "vitest";
import type { CommitRow } from "../api";
import { collectRefs, entryCommit, labelledRows, stashIndexOf, stashNumber } from "./refs";

const row = (id: string, kind: "commit" | "stash", refs: [string, string][] = [], parents: string[] = []) =>
  ({ id, kind, parents, summary: id, graph: { column: 0, lines: [] }, refs: refs.map(([kind, name]) => ({ kind, name, current: false })) }) as unknown as CommitRow;

describe("stashes that aren't drawn", () => {
  // main with a stash drawn on it, and another stash that isn't a row: made from a commit too
  // far back to load, or listed in the first-parent view.
  const commits = [row("m2", "commit", [["branch", "main"]], ["m1"]), row("s0", "stash", [["stash", "stash@{0}"]], ["m1"]), row("m1", "commit")];
  const unlisted = [row("s1", "stash", [["stash", "stash@{1}"]], ["old"])];
  const labelled = labelledRows({ commits, unlisted });
  const byId = new Map(commits.map((commit) => [commit.id, commit]));

  it("are still listed under Stashes, in their order", () => {
    const stashes = collectRefs(labelled).stashes;
    expect(stashes.map((entry) => [entry.name, entry.commitId])).toEqual([
      ["stash@{0}", "s0"],
      ["stash@{1}", "s1"],
    ]);
  });

  it("are left out when there are none", () => {
    expect(labelledRows({ commits, unlisted: [] })).toBe(commits);
  });

  it("have a row for their menu, with their number", () => {
    const [drawn, undrawn] = collectRefs(labelled).stashes;
    expect(entryCommit(drawn, byId, labelled)).toBe(commits[1]);
    const commit = entryCommit(undrawn, byId, labelled)!;
    expect(commit).toBe(unlisted[0]);
    expect(stashIndexOf(commit)).toBe(1);
  });

  it("don't give a branch or tag whose commit isn't loaded a row", () => {
    const elsewhere = [row("f1", "commit", [["branch", "feature"]])];
    const all = labelledRows({ commits, unlisted: elsewhere });
    const [feature] = collectRefs(all).branches.filter((entry) => entry.name === "feature");
    expect(entryCommit(feature, byId, all)).toBeUndefined();
    const [main] = collectRefs(all).branches.filter((entry) => entry.name === "main");
    expect(entryCommit(main, byId, all)).toBe(commits[0]);
  });
});

describe("stashNumber", () => {
  it("reads the number in a stash's name", () => {
    expect(stashNumber("stash@{0}")).toBe(0);
    expect(stashNumber("stash@{12}")).toBe(12);
    expect(stashNumber("main")).toBeNull();
  });
});
