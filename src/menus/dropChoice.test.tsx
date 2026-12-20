import { describe, expect, it } from "vitest";
import type { Action, CommitRow, RepoSnapshot, Worktree } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import type { MenuContext } from "./context";
import { dropChoice, dropChoices, dropItems, type BranchDrops } from "./dropChoice";
import { dropMenu } from "./labelMenus";

const row = (id: string, summary: string, refs: object[] = []) =>
  ({ id, kind: "commit", summary, parents: [], refs }) as unknown as CommitRow;

// main (checked out) at "speed"; testing (tracking origin/testing) at "staging"; feature/sync
// (no remote branch) at "kit", beside origin/main's label; the tag v0.2.0 at "older".
const kit = row("a1b2c3d4e5f6", "Use the editor kit's faster rendering", [
  { kind: "branch", name: "feature/sync", upstream: null },
  { kind: "remote", name: "origin/main" },
]);
const staging = row("5e6f7a8b9c0d", "Point the test server at the staging data", [
  { kind: "branch", name: "testing", upstream: "origin/testing" },
  { kind: "remote", name: "origin/testing" },
]);
const speed = row("9f8e7d6c5b4a", "Speed up opening large notebooks", [{ kind: "branch", name: "main", upstream: "origin/main" }]);
const older = row("0a0b0c0d0e0f", "Start the notebook", [{ kind: "tag", name: "v0.2.0" }]);

type Calls = { moved: [string, string, boolean][]; ran: Action[]; opened: unknown[] };

function context(options: { canChange?: boolean; worktrees?: Worktree[]; operation?: string } = {}) {
  const calls: Calls = { moved: [], ran: [], opened: [] };
  const snapshot = {
    path: "/work/notebook",
    bare: false,
    headBranch: "main",
    headCommit: speed.id,
    operation: options.operation ?? null,
    worktree: { staged: [], unstaged: [] },
    remotes: ["origin"],
    pushRemotes: {},
    hiddenRefs: [],
    upstream: null,
    commits: [kit, staging, speed, older],
    unlisted: [],
    paths: [],
  } as unknown as RepoSnapshot;
  const ctx = {
    snapshot,
    canChange: options.canChange ?? true,
    localBranches: new Set(["main", "testing", "feature/sync"]),
    worktrees: options.worktrees ?? [],
    beforeHead: (commit: CommitRow) => commit.id === older.id,
    reaches: () => true,
    moveBranch: (branch: string, target: CommitRow, push: boolean) => calls.moved.push([branch, target.id, push]),
    run: (action: Action) => calls.ran.push(action),
    open: (dialog: unknown) => calls.opened.push(dialog),
  } as unknown as MenuContext;
  return { ctx, calls };
}

const labels = (items: MenuItem[]) => items.map((item) => item.label);
/** The tick box: the menu's last item. */
const tickBox = (items: MenuItem[]) => items[items.length - 1];

/** What's remembered, and each change to it. */
function remembering(choice: BranchDrops) {
  const set: BranchDrops[] = [];
  return { remember: { choice, set: (next: BranchDrops) => set.push(next) }, set };
}

describe("what a drop menu offers", () => {
  it("names each choice: moving a local branch (and pushing it), then merging and rebasing", () => {
    const { ctx } = context();
    expect(dropChoices(ctx, "testing", kit, true).map(({ kind }) => kind)).toEqual(["move", "movePush", "merge", "mergeCommit", "squash", "rebase"]);
    // No remote branch: nothing to push it to.
    expect(dropChoices(ctx, "feature/sync", staging, true).map(({ kind }) => kind)).toEqual(["move", "merge", "mergeCommit", "squash", "rebase"]);
    // A tag, or a remote branch, can't be moved.
    expect(dropChoices(ctx, "v0.2.0", kit, false).map(({ kind }) => kind)).toEqual(["merge", "mergeCommit", "squash", "rebase"]);
    expect(dropChoices(ctx, "origin/testing", kit, false).map(({ kind }) => kind)).toEqual(["merge", "mergeCommit", "squash", "rebase"]);
  });

  it("offers none of them for the checked-out branch, whose menu resets it", () => {
    const { ctx } = context();
    expect(dropChoices(ctx, "main", older, true)).toEqual([]);
    expect(dropChoice(ctx, "main", older, true, "move")).toBeNull();
    expect(labels(dropMenu(ctx, "main", older, true, remembering("move").remember))).toEqual(["Move main here and keep your files as they are", "Move main here and change your files to match…"]);
  });
});

describe("what a drop does straight away", () => {
  it("shows the menu while nothing is remembered", () => {
    const { ctx } = context();
    expect(dropChoice(ctx, "testing", kit, true, "ask")).toBeNull();
  });

  it("moves a branch there, or moves and pushes it", () => {
    const { ctx, calls } = context();
    const move = dropChoice(ctx, "testing", kit, true, "move");
    expect(move?.label).toBe("Move testing here");
    move!.onSelect();
    const push = dropChoice(ctx, "testing", kit, true, "movePush");
    expect(push?.label).toBe("Move testing here and push it to origin");
    push!.onSelect();
    expect(calls.moved).toEqual([
      ["testing", kit.id, false],
      ["testing", kit.id, true],
    ]);
  });

  it("just moves a branch with no remote branch when moving and pushing is remembered", () => {
    const { ctx, calls } = context();
    const item = dropChoice(ctx, "feature/sync", staging, true, "movePush");
    expect(item?.label).toBe("Move feature/sync here");
    item!.onSelect();
    expect(calls.moved).toEqual([["feature/sync", staging.id, false]]);
  });

  it("merges, squashes or rebases, for a tag or a remote branch too", () => {
    const { ctx, calls } = context();
    for (const choice of ["merge", "mergeCommit", "squash", "rebase"] as const) dropChoice(ctx, "v0.2.0", kit, false, choice)!.onSelect();
    dropChoice(ctx, "origin/testing", kit, false, "merge")!.onSelect();
    expect(calls.ran).toEqual([
      { kind: "merge", target: "v0.2.0" },
      { kind: "merge", target: "v0.2.0", mode: "noFastForward" },
      { kind: "merge", target: "v0.2.0", mode: "squash" },
      { kind: "rebase", onto: "v0.2.0" },
      { kind: "merge", target: "origin/testing" },
    ]);
    expect(dropChoice(ctx, "testing", kit, true, "rebase")?.label).toBe("Rebase main onto testing");
  });

  it("shows the menu where the remembered choice can't be done", () => {
    // A tag can't be moved; nor can a branch onto its own commit.
    expect(dropChoice(context().ctx, "v0.2.0", kit, false, "move")).toBeNull();
    expect(dropChoice(context().ctx, "origin/testing", kit, false, "movePush")).toBeNull();
    expect(dropChoice(context().ctx, "testing", staging, true, "move")).toBeNull();
    // Turned off, where the menu says why: checked out in another worktree, a merge under way, a read-only view.
    const elsewhere = context({ worktrees: [{ path: "/work/notebook-testing", branch: "testing" } as unknown as Worktree] });
    expect(dropChoice(elsewhere.ctx, "testing", kit, true, "move")).toBeNull();
    expect(dropChoice(context({ operation: "merge" }).ctx, "testing", kit, true, "merge")).toBeNull();
    expect(dropChoice(context({ canChange: false }).ctx, "testing", kit, true, "move")).toBeNull();
  });
});

describe("the drop menu's tick box", () => {
  it("comes last, unticked while nothing is remembered, under a line", () => {
    const { ctx } = context();
    const items = dropMenu(ctx, "testing", kit, true, remembering("ask").remember);
    expect(labels(items)).toEqual([
      "Move testing here",
      "Move testing here and push it to origin",
      "Merge testing into main",
      "Merge testing with a merge commit",
      "Squash testing into main",
      "Rebase main onto testing",
      "Do this every time I drop a branch",
    ]);
    const box = tickBox(items);
    expect(box).toMatchObject({ checked: false, stays: true, separated: true });
    // A line between moving it and merging it.
    expect(items.map((item) => Boolean(item.separated))).toEqual([false, false, true, false, false, false, true]);
  });

  it("isn't there without something to remember it in", () => {
    const { ctx } = context();
    expect(labels(dropMenu(ctx, "testing", kit, true))).not.toContain("Do this every time I drop a branch");
  });

  it("remembers the item picked with it ticked, and does that item", () => {
    const { ctx, calls } = context();
    const { remember, set } = remembering("ask");
    const items = dropMenu(ctx, "testing", kit, true, remember);
    tickBox(items).onSelect();
    items[1].onSelect();
    expect(set).toEqual(["movePush"]);
    expect(calls.moved).toEqual([["testing", kit.id, true]]);
  });

  it("remembers nothing for an item picked with it unticked", () => {
    const { ctx, calls } = context();
    const { remember, set } = remembering("ask");
    dropMenu(ctx, "v0.2.0", kit, false, remember)[0].onSelect();
    expect(set).toEqual([]);
    expect(calls.ran).toEqual([{ kind: "merge", target: "v0.2.0" }]);
  });

  it("starts ticked when the menu has the remembered choice (opened with Shift), and another pick replaces it", () => {
    const { ctx } = context();
    const { remember, set } = remembering("move");
    const items = dropMenu(ctx, "testing", kit, true, remember);
    expect(tickBox(items).checked).toBe(true);
    items.find((item) => item.label === "Rebase main onto testing")!.onSelect();
    expect(set).toEqual(["rebase"]);
  });

  it("forgets the remembered choice as soon as it's unticked", () => {
    const { ctx, calls } = context();
    const { remember, set } = remembering("merge");
    const items = dropMenu(ctx, "testing", kit, true, remember);
    tickBox(items).onSelect();
    expect(set).toEqual(["ask"]);
    // Picking something then doesn't remember it.
    items[0].onSelect();
    expect(set).toEqual(["ask"]);
    expect(calls.moved).toEqual([["testing", kit.id, false]]);
  });

  it("keeps a choice this menu doesn't have, unless something else is picked with it ticked", () => {
    const { ctx } = context();
    // Moving is remembered, but a tag can't be moved: unticked, and ticking it and unticking it again forgets nothing.
    const { remember, set } = remembering("move");
    const items = dropItems(ctx, "v0.2.0", kit, false, remember);
    const box = tickBox(items);
    expect(box.checked).toBe(false);
    box.onSelect();
    box.onSelect();
    expect(set).toEqual([]);
    box.onSelect();
    items[0].onSelect();
    expect(set).toEqual(["merge"]);
  });
});
