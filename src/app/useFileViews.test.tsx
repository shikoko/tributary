// @vitest-environment happy-dom
import { useMemo, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { WORKTREE_ID, type CommitRow, type ConflictedFile, type RepoSnapshot } from "../api";
import { act, commitRow, render } from "../test/interface";
import { conflict, mergeStatus } from "../test/conflicts";
import type { CommitDetailsCache } from "./useCommitDetails";
import { useFileViews, type FileViews } from "./useFileViews";
import type { Highlight } from "./useHighlight";
import type { Selection } from "./useSelection";

const WIP = { ...commitRow("Uncommitted changes", WORKTREE_ID), kind: "worktree" } as unknown as CommitRow;
const HEAD = commitRow("Version 3");
const details = { cache: { current: new Map() }, load: async () => ({ files: [] }) } as unknown as CommitDetailsCache;
const highlight = { isHistoryFile: undefined } as unknown as Highlight;
const left = (path: string) => conflict(path, { conflicts: 1 });
const fixed = (path: string, how: ConflictedFile["fixed"] = "edited") => conflict(path, { fixed: how });

/** The files a merge left in conflict, as they're fixed; what's shown over the list. */
function merging(...files: ConflictedFile[]) {
  let views!: FileViews;
  const closeOthers = vi.fn();
  let pick!: (id: string) => void;
  function App({ files, going }: { files: ConflictedFile[]; going: boolean }) {
    const [selectedId, select] = useState<string | null>(WORKTREE_ID);
    pick = select;
    const snapshot = useMemo(
      () => ({ path: "/work/notebook", commits: [WIP, HEAD], worktree: mergeStatus(files, ["trash.ts"]), operation: going ? { kind: "merge" } : null }) as unknown as RepoSnapshot,
      [files, going],
    );
    const selection = { selectedId, selected: snapshot.commits.find((commit) => commit.id === selectedId), multi: false, select } as unknown as Selection;
    views = useFileViews({ snapshot, selection, details, highlight, byId: new Map(), closeOthers, request: null });
    return null;
  }
  const { rerender } = render(<App files={files} going />);
  return {
    now: (...files: ConflictedFile[]) => rerender(<App files={files} going />),
    over: () => rerender(<App files={[]} going={false} />),
    shown: () => (views.allFixed !== null ? `all ${views.allFixed} fixed` : (views.shownDiff?.file.path ?? null)),
    do: (what: (views: FileViews) => void) => act(() => what(views)),
    pick: (id: string) => act(() => pick(id)),
  };
}

describe("fixing one conflicted file after another", () => {
  it("goes on to the next file once one is fixed, and says when they all are", () => {
    const view = merging(left("a.ts"), left("b.ts"), left("c.ts"));
    expect(view.shown()).toBeNull();
    view.do((views) => views.fixConflicts());
    expect(view.shown()).toBe("a.ts");
    view.now(fixed("a.ts"), left("b.ts"), left("c.ts"));
    expect(view.shown()).toBe("b.ts");
    // Keeping mine leaves nothing changed in it, and its conflict is over all the same.
    view.now(fixed("a.ts"), fixed("b.ts", "mine"), left("c.ts"));
    expect(view.shown()).toBe("c.ts");
    view.now(fixed("a.ts"), fixed("b.ts", "mine"), fixed("c.ts", "theirs"));
    expect(view.shown()).toBe("all 3 fixed");
  });

  it("starts from the top again after the last file in the list", () => {
    const view = merging(left("a.ts"), left("b.ts"));
    view.do((views) => views.showChanges({ path: "b.ts", oldPath: null, status: "conflicted" }, { kind: "unstaged" }));
    view.now(left("a.ts"), fixed("b.ts"));
    expect(view.shown()).toBe("a.ts");
  });

  it("stays on the file that's open when another one is fixed", () => {
    const view = merging(left("a.ts"), left("b.ts"));
    view.do((views) => views.fixConflicts());
    view.now(left("a.ts"), fixed("b.ts", "theirs"));
    expect(view.shown()).toBe("a.ts");
  });

  it("opens nothing when no conflict was open", () => {
    const view = merging(left("a.ts"), left("b.ts"));
    view.now(fixed("a.ts"), left("b.ts"));
    view.now(fixed("a.ts"), fixed("b.ts"));
    expect(view.shown()).toBeNull();
  });

  it("goes back to a file whose conflict is put back", () => {
    const view = merging(left("a.ts"));
    view.do((views) => views.fixConflicts());
    view.now(fixed("a.ts"));
    expect(view.shown()).toBe("all 1 fixed");
    view.now(left("a.ts"));
    expect(view.shown()).toBe("a.ts");
  });

  it("closes, and stays closed", () => {
    const view = merging(left("a.ts"));
    view.do((views) => views.fixConflicts());
    view.now(fixed("a.ts"));
    view.do((views) => views.closeDiff());
    expect(view.shown()).toBeNull();
    view.now(fixed("a.ts"));
    expect(view.shown()).toBeNull();
  });

  it("makes way for a commit, and goes when the merge is over", () => {
    const view = merging(left("a.ts"));
    view.do((views) => views.fixConflicts());
    view.now(fixed("a.ts"));
    view.pick(HEAD.id);
    expect(view.shown()).toBeNull();
    const other = merging(left("a.ts"));
    other.do((views) => views.fixConflicts());
    other.now(fixed("a.ts"));
    other.over();
    expect(other.shown()).toBeNull();
  });

  it("closes the file when the merge is aborted", () => {
    const view = merging(left("a.ts"), left("b.ts"));
    view.do((views) => views.fixConflicts());
    view.over();
    expect(view.shown()).toBeNull();
  });

  it("looks over what was staged, from the first file", () => {
    const view = merging(left("a.ts"));
    view.do((views) => views.fixConflicts());
    view.now(fixed("a.ts"));
    view.do((views) => views.lookOver!());
    expect(view.shown()).toBe("a.ts");
    // It's a staged file now, not one to fix: nothing else opens after it.
    view.now(fixed("a.ts"));
    expect(view.shown()).toBe("a.ts");
  });
});
