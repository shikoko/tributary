// @vitest-environment happy-dom
import { useMemo, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WORKTREE_ID, type CommitRow, type ConflictedFile, type DiffSource, type FileChange, type RepoSnapshot, type WorktreeStatus } from "../api";
import type { FileSort } from "../lib/fileSort";
import { act, commitRow, render, waitFor } from "../test/interface";
import { change, conflict, mergeStatus } from "../test/conflicts";
import type { CommitDetailsCache } from "./useCommitDetails";
import { useFileViews, type FileViews } from "./useFileViews";
import type { Highlight } from "./useHighlight";
import type { Selection } from "./useSelection";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("../api/invoke", async (original) => ({ ...(await original<typeof import("../api/invoke")>()), invoke }));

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

describe("going from one file to the next", () => {
  const MIN = 60;
  const many = (status: FileChange["status"] = "modified") => Array.from({ length: 12 }, (_, n) => change(`Files/${String.fromCharCode(97 + n)}.txt`, status));
  // a.txt is the smallest and changed last, l.txt the biggest and changed first.
  const SIZES = Object.fromEntries(many().map((file, n) => [file.path, { before: null, after: (n + 1) * 1000, lfs: false, changedAt: 1_700_000_000 - n * MIN }]));
  const choose = (sort: FileSort) => localStorage.setItem("tributary.files.sort", JSON.stringify(sort));

  beforeEach(() => {
    localStorage.clear();
    invoke.mockReset().mockImplementation((command: string) => (command === "file_sizes" ? Promise.resolve(SIZES) : Promise.reject(new Error("not in this test"))));
  });

  /** The views over a commit (its files are `files`) or your changes. */
  function viewing({ worktree = null, commits = {} }: { worktree?: WorktreeStatus | null; commits?: Record<string, FileChange[]> }) {
    let views!: FileViews;
    let selectedId = worktree ? WORKTREE_ID : Object.keys(commits)[0];
    const rows = [WIP, ...Object.keys(commits).map((id) => ({ ...commitRow(id, id), kind: "commit" }) as unknown as CommitRow)];
    const read = new Map(Object.entries(commits).map(([id, files]) => [id, { files }]));
    const cache = { cache: { current: read }, load: async (id: string) => read.get(id) } as unknown as CommitDetailsCache;
    function App() {
      const [selected, select] = useState(selectedId);
      selectedId = selected;
      const snapshot = useMemo(() => ({ path: `/work/${Object.keys(commits).join("-") || "changes"}`, commits: rows, worktree, operation: null }) as unknown as RepoSnapshot, []);
      const selection = { selectedId: selected, selected: rows.find((commit) => commit.id === selected), multi: false, select } as unknown as Selection;
      const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), []);
      views = useFileViews({ snapshot, selection, details: cache, highlight, byId, closeOthers: () => {}, request: null });
      return null;
    }
    render(<App />);
    return {
      views: () => views,
      selected: () => selectedId,
      open: (path: string, source: DiffSource) => act(async () => views.showChanges({ path, oldPath: null, status: "modified" }, source)),
      order: () => views.diffTargets.map((target) => target.file.path.replace(/^Files\/|\.txt$/g, "")).join(" "),
    };
  }

  it("goes through a commit's files as they're sorted, the biggest first", async () => {
    choose({ by: "size", reversed: false });
    const view = viewing({ commits: { "size-1": many() } });
    await view.open("Files/l.txt", { kind: "commit", id: "size-1" });
    await waitFor(() => expect(view.order()).toBe("l k j i h g f e d c b a"));
    act(() => view.views().stepDiff(view.views().diffIndex + 1));
    expect(view.views().shownDiff?.file.path).toBe("Files/k.txt");
  });

  it("goes through your changes as each list is sorted, with what's in conflict first and by path", async () => {
    choose({ by: "time", reversed: true });
    const worktree = { staged: many().slice(0, 4), unstaged: [change("Files/z.txt", "conflicted"), ...many().slice(4), change("Files/y.txt", "conflicted")], conflicts: [] };
    const view = viewing({ worktree });
    await view.open("Files/a.txt", { kind: "staged" });
    await waitFor(() => expect(view.order()).toBe("z y d c b a l k j i h g f e"));
  });

  it("goes by path through a few files, whatever's chosen, and reads no sizes by path", async () => {
    choose({ by: "name", reversed: true });
    const few = viewing({ commits: { "few-1": many().slice(0, 5) } });
    await few.open("Files/a.txt", { kind: "commit", id: "few-1" });
    expect(few.order()).toBe("a b c d e");
    choose({ by: "path", reversed: false });
    const all = viewing({ commits: { "path-1": many() } });
    await all.open("Files/a.txt", { kind: "commit", id: "path-1" });
    expect(all.order()).toBe("a b c d e f g h i j k l");
    expect(invoke.mock.calls.filter(([command]) => command === "file_sizes")).toEqual([]);
  });

  it("goes through a tree folder by folder", async () => {
    localStorage.setItem("tributary.files.layout", JSON.stringify("tree"));
    const files = [change("a.txt", "modified"), change("b/c.txt", "modified"), change("b/a.txt", "modified")];
    const view = viewing({ commits: { "tree-1": files } });
    await view.open("a.txt", { kind: "commit", id: "tree-1" });
    expect(view.views().diffTargets.map((target) => target.file.path)).toEqual(["b/a.txt", "b/c.txt", "a.txt"]);
  });

  it("goes on to the first file listed of a commit that hasn't the same one", async () => {
    choose({ by: "size", reversed: false });
    const view = viewing({ commits: { "next-1": [change("only.txt", "modified")], "next-2": many() } });
    await view.open("only.txt", { kind: "commit", id: "next-1" });
    await act(async () => view.views().commitSteps!.onStep(1));
    await waitFor(() => expect(view.selected()).toBe("next-2"));
    await waitFor(() => expect(view.views().shownDiff?.file.path).toBe("Files/l.txt"));
  });
});
