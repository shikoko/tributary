import { isValidElement, type ReactElement } from "react";
import { describe, expect, it } from "vitest";
import type { Action, CommitRow, RepoSnapshot, Worktree } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import type { MenuContext, OpenDialog } from "./context";
import { dropMenu } from "./labelMenus";
import { checkedOutItems, moveHereItem, moveItems, tipOf } from "./moveItems";

const row = (id: string, summary: string, refs: object[] = []) =>
  ({ id, kind: "commit", summary, parents: [], refs }) as unknown as CommitRow;

// main (checked out) at "speed", testing (tracking origin/testing) at "staging", and
// feature/sync at "kit", whose label sits beside origin/main's.
const kit = row("a1b2c3d4e5f6", "Use the editor kit's faster rendering", [
  { kind: "branch", name: "feature/sync", upstream: null },
  { kind: "remote", name: "origin/main" },
]);
const staging = row("5e6f7a8b9c0d", "Point the test server at the staging data", [
  { kind: "branch", name: "testing", upstream: "origin/testing" },
  { kind: "remote", name: "origin/testing" },
]);
const speed = row("9f8e7d6c5b4a", "Speed up opening large notebooks", [{ kind: "branch", name: "main", upstream: "origin/main" }]);
const older = row("0a0b0c0d0e0f", "Start the notebook");

type Calls = { moved: [string, string, boolean][]; ran: Action[]; opened: OpenDialog[] };

/** A repository on main, with testing and feature/sync, and origin. */
function context(options: { canChange?: boolean; worktrees?: Worktree[]; reaches?: boolean; changes?: number; beforeHead?: string[] } = {}) {
  const calls: Calls = { moved: [], ran: [], opened: [] };
  const unstaged = Array.from({ length: options.changes ?? 0 }, (_, i) => ({ path: `notes/${i}.md`, status: "modified" }));
  const snapshot = {
    path: "/work/notebook",
    bare: false,
    headBranch: "main",
    headCommit: speed.id,
    operation: null,
    worktree: { staged: [], unstaged: [...unstaged, { path: "draft.md", status: "untracked" }] },
    remotes: ["origin"],
    pushRemotes: {},
    hiddenRefs: [],
    upstream: null,
    commits: [kit, staging, speed, older],
    unlisted: [],
    paths: [],
  } as unknown as RepoSnapshot;
  const before = new Set(options.beforeHead ?? [older.id]);
  const ctx = {
    snapshot,
    canChange: options.canChange ?? true,
    localBranches: new Set(["main", "testing", "feature/sync"]),
    worktrees: options.worktrees ?? [],
    beforeHead: (commit: CommitRow) => before.has(commit.id),
    reaches: () => options.reaches,
    moveBranch: (branch: string, target: CommitRow, push: boolean) => calls.moved.push([branch, target.id, push]),
    run: (action: Action) => calls.ran.push(action),
    open: (dialog: OpenDialog) => calls.opened.push(dialog),
  } as unknown as MenuContext;
  return { ctx, calls };
}

const labels = (items: MenuItem[]) => items.map((item) => item.label);
const find = (items: MenuItem[], label: string) => {
  const item = items.find((entry) => entry.label === label);
  if (!item) throw new Error(`no "${label}" in ${JSON.stringify(labels(items))}`);
  return item;
};
/** A detail line worked out by git: what it asks about. */
const hint = (item: MenuItem) => {
  expect(isValidElement(item.detail)).toBe(true);
  return (item.detail as ReactElement<{ branch: string; to: string; kind: string; at: string }>).props;
};

describe("where a branch is", () => {
  it("finds a local branch's commit, and a remote branch's", () => {
    const { ctx } = context();
    expect(tipOf(ctx.snapshot, "testing")).toBe(staging.id);
    expect(tipOf(ctx.snapshot, "origin/main", "remote")).toBe(kit.id);
    // A local branch of the same name isn't a remote one.
    expect(tipOf(ctx.snapshot, "main", "remote")).toBeUndefined();
    expect(tipOf(ctx.snapshot, "gone")).toBeUndefined();
  });
});

describe("a local branch dropped on a commit", () => {
  it("offers to move it there first, then to push it there, then the merges", () => {
    const { ctx } = context({ reaches: true });
    const items = dropMenu(ctx, "testing", kit, true);
    expect(labels(items)).toEqual([
      "Move testing here",
      "Move testing here and push it to origin",
      "Merge testing into main",
      "Merge testing with a merge commit",
      "Squash testing into main",
      "Rebase main onto testing",
    ]);
    // A line between moving and merging, and none among the merges.
    expect(items.map((item) => Boolean(item.separated))).toEqual([false, false, true, false, false, false]);
  });

  it("moves it, or moves and pushes it, to the commit it was dropped on", () => {
    const { ctx, calls } = context({ reaches: true });
    const items = dropMenu(ctx, "testing", kit, true);
    find(items, "Move testing here").onSelect();
    find(items, "Move testing here and push it to origin").onSelect();
    expect(calls.moved).toEqual([
      ["testing", kit.id, false],
      ["testing", kit.id, true],
    ]);
    expect(calls.ran).toEqual([]);
  });

  it("says how far it goes and what pushing does, as git tells", () => {
    const { ctx } = context({ reaches: true });
    const [move, push] = moveItems(ctx, "testing", kit);
    expect(hint(move)).toMatchObject({ branch: "testing", to: kit.id, kind: "move" });
    expect(hint(push)).toMatchObject({ branch: "testing", to: kit.id, kind: "push" });
    // Asked again once the branch or its remote branch moves.
    expect(hint(move).at).toBe(`${staging.id}:${staging.id}`);
  });

  it("calls it a force push when the commit doesn't have what's on the remote branch", () => {
    const { ctx } = context({ reaches: false });
    expect(labels(moveItems(ctx, "testing", older))).toEqual(["Move testing here", "Move testing here and force push it to origin"]);
  });

  it("doesn't call it a force push when the loaded commits can't tell", () => {
    const { ctx } = context({ reaches: undefined });
    expect(labels(moveItems(ctx, "testing", older))[1]).toBe("Move testing here and push it to origin");
  });

  it("only moves a branch that doesn't go with a remote branch", () => {
    const { ctx } = context();
    expect(labels(moveItems(ctx, "feature/sync", staging))).toEqual(["Move feature/sync here"]);
  });

  it("has nothing to move onto the commit it's on: only the merges", () => {
    const { ctx } = context();
    expect(moveItems(ctx, "testing", staging)).toEqual([]);
    const items = dropMenu(ctx, "testing", staging, true);
    expect(labels(items)[0]).toBe("Merge testing into main");
    expect(items.some((item) => item.separated)).toBe(false);
  });

  it("can't move one checked out in another working tree, and says why", () => {
    const worktree = { path: "/work/notebook-testing", branch: "testing", current: false } as unknown as Worktree;
    const { ctx } = context({ worktrees: [worktree] });
    const items = moveItems(ctx, "testing", kit);
    expect(items.every((item) => item.disabled)).toBe(true);
    expect(items[0].detail).toBe("It's checked out in another working tree");
  });

  it("can't move it while something else is running", () => {
    const { ctx } = context({ canChange: false });
    const items = moveItems(ctx, "testing", kit);
    expect(items.every((item) => item.disabled)).toBe(true);
    expect(items[0].detail).toBeUndefined();
  });
});

describe("other labels dropped on a commit", () => {
  it("only merge, as before, for a remote branch or a tag", () => {
    const { ctx } = context();
    for (const revision of ["origin/testing", "v0.2.0"]) {
      const items = dropMenu(ctx, revision, kit, false);
      expect(labels(items)[0]).toBe(`Merge ${revision} into main`);
      expect(items).toHaveLength(4);
      expect(items.some((item) => item.separated)).toBe(false);
    }
  });
});

describe("the checked-out branch dropped on a commit", () => {
  it("moves back keeping the files, or anywhere changing them to match", () => {
    const { ctx, calls } = context();
    const items = dropMenu(ctx, "main", older, true);
    expect(labels(items)).toEqual(["Move main here and keep your files as they are", "Move main here and change your files to match…"]);
    find(items, "Move main here and keep your files as they are").onSelect();
    expect(calls.ran).toEqual([{ kind: "resetSoft", id: older.id }]);
    find(items, "Move main here and change your files to match…").onSelect();
    expect(calls.opened).toEqual([{ kind: "reset", target: older }]);
    expect(hint(items[0])).toMatchObject({ branch: "main", to: older.id, kind: "keep" });
    expect(items[1].danger).toBe(true);
  });

  it("only changes the files to match a commit that isn't in its history", () => {
    const { ctx } = context();
    expect(labels(checkedOutItems(ctx, kit))).toEqual(["Move main here and change your files to match…"]);
  });

  it("says which uncommitted changes would be lost (new files are kept)", () => {
    const { ctx } = context({ changes: 2 });
    const change = find(checkedOutItems(ctx, kit), "Move main here and change your files to match…");
    expect((change.detail as ReactElement<{ children: string }>).props.children).toBe("Uncommitted changes to 2 files will be lost");
    expect(find(checkedOutItems(context().ctx, kit), "Move main here and change your files to match…").detail).toBeUndefined();
  });

  it("has nothing for its own commit", () => {
    const { ctx } = context();
    expect(dropMenu(ctx, "main", speed, true)).toEqual([]);
  });

  it("can't be moved while something else is running", () => {
    const { ctx } = context({ canChange: false });
    expect(checkedOutItems(ctx, older).every((item) => item.disabled)).toBe(true);
  });
});

describe("Move a branch here, in a commit's menu", () => {
  it("lists each local branch but the checked-out one, in order", () => {
    const { ctx } = context();
    const item = moveHereItem(ctx, kit);
    expect(item.label).toBe("Move a branch here");
    expect(item.disabled).toBe(false);
    expect(labels(item.submenu!)).toEqual(["feature/sync", "testing"]);
  });

  it("moves the one chosen there, without pushing it", () => {
    const { ctx, calls } = context();
    find(moveHereItem(ctx, older).submenu!, "testing").onSelect();
    expect(calls.moved).toEqual([["testing", older.id, false]]);
  });

  it("says one is there already, and how far the others would go", () => {
    const { ctx } = context();
    const [sync, testing] = moveHereItem(ctx, kit).submenu!;
    expect(sync.detail).toBe("Already here");
    expect(sync.disabled).toBe(true);
    expect(hint(testing)).toMatchObject({ branch: "testing", to: kit.id, kind: "move", at: staging.id });
    expect(testing.disabled).toBe(false);
  });

  it("can't move one checked out in another working tree", () => {
    const worktree = { path: "/work/notebook-testing", branch: "testing", current: false } as unknown as Worktree;
    const { ctx } = context({ worktrees: [worktree] });
    const testing = find(moveHereItem(ctx, older).submenu!, "testing");
    expect(testing.disabled).toBe(true);
    expect(testing.detail).toBe("It's checked out in another working tree");
  });

  it("can't be chosen while something else is running, or with no other branch", () => {
    expect(moveHereItem(context({ canChange: false }).ctx, kit).disabled).toBe(true);
    const { ctx } = context();
    ctx.localBranches = new Set(["main"]);
    expect(moveHereItem(ctx, kit).disabled).toBe(true);
  });
});
