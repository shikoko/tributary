import { describe, expect, it } from "vitest";
import type { WorktreeStatus } from "../api";
import { change, conflict, mergeStatus } from "../test/conflicts";
import { commit, context, find, labels } from "../test/menus";
import { commitMenu } from "./commitMenus";

const row = commit("worktree", { kind: "worktree", summary: "Uncommitted changes" });
const STAGE = "Stage all changes";
const UNSTAGE = "Unstage all changes";

/** Which of the two can be picked, with these changes. */
function offered(worktree: WorktreeStatus, canChange = true) {
  const items = commitMenu(context({ worktree, canChange }).ctx, row);
  return [STAGE, UNSTAGE].filter((label) => !find(items, label).disabled);
}

const changes = (staged: string[], unstaged: string[]): WorktreeStatus => ({
  staged: staged.map((path) => change(path, "modified")),
  unstaged: unstaged.map((path) => change(path, "untracked")),
  conflicts: [],
});

describe("the uncommitted changes' menu", () => {
  it("has the same items whatever is staged", () => {
    const names = [STAGE, UNSTAGE, "Stash changes…", "Discard all changes…"];
    for (const worktree of [changes(["a.ts"], []), changes([], ["a.ts"]), mergeStatus([conflict("a.ts")])]) {
      expect(labels(commitMenu(context({ worktree }).ctx, row))).toEqual(names);
    }
  });

  it("can stage everything only while something isn't staged, and unstage only while something is", () => {
    expect(offered(changes(["a.ts", "b.ts"], []))).toEqual([UNSTAGE]);
    expect(offered(changes([], ["a.ts"]))).toEqual([STAGE]);
    expect(offered(changes(["a.ts"], ["b.ts"]))).toEqual([STAGE, UNSTAGE]);
    // Some of a file's lines staged, and the others not.
    expect(offered(changes(["a.ts"], ["a.ts"]))).toEqual([STAGE, UNSTAGE]);
  });

  it("can do neither while something else is running", () => {
    expect(offered(changes(["a.ts"], ["b.ts"]), false)).toEqual([]);
  });

  it("counts neither the conflicts still to fix nor the fixed ones while merging", () => {
    expect(offered(mergeStatus([conflict("a.ts", { conflicts: 2 }), conflict("b.png"), conflict("c.ts", { fixed: "theirs" })]))).toEqual([]);
    expect(offered(mergeStatus([conflict("a.ts", { conflicts: 2 })], ["new.ts"]))).toEqual([UNSTAGE]);
    const more = mergeStatus([conflict("a.ts", { conflicts: 2 })]);
    expect(offered({ ...more, unstaged: [...more.unstaged, change("notes.md", "untracked")] })).toEqual([STAGE]);
  });

  it("can stage a conflict fixed in an editor", () => {
    expect(offered(mergeStatus([conflict("a.ts", { conflicts: 0 })]))).toEqual([STAGE]);
  });

  it("stages and unstages everything", () => {
    const { ctx, ran } = context({ worktree: changes(["a.ts"], ["b.ts"]) });
    const items = commitMenu(ctx, row);
    find(items, STAGE).onSelect();
    find(items, UNSTAGE).onSelect();
    expect(ran).toEqual([{ kind: "stageAll" }, { kind: "unstageAll" }]);
  });
});
