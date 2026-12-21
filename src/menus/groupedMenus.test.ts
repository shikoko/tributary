import { describe, expect, it } from "vitest";
import type { Action, CommitRow, RepoSnapshot, WebHost } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import type { CommandTarget, CustomCommand } from "../lib/customCommands";
import type { RefPill } from "../lib/refs";
import { commitMenu } from "./commitMenus";
import type { MenuContext, OpenDialog } from "./context";
import { flatItems, group, sections } from "./groups";
import { pillMenu } from "./labelMenus";

const item = (label: string, more: Partial<MenuItem> = {}): MenuItem => ({ label, onSelect: () => {}, ...more });
const labels = (items: MenuItem[]) => items.map((entry) => entry.label);
const find = (items: MenuItem[], label: string) => {
  const found = items.find((entry) => entry.label === label);
  if (!found) throw new Error(`no "${label}" in ${JSON.stringify(labels(items))}`);
  return found;
};
/** The items a row opens beside it. */
const inside = (items: MenuItem[], label: string) => {
  const submenu = find(items, label).submenu;
  if (!submenu) throw new Error(`"${label}" doesn't open a submenu`);
  return submenu;
};
/** Where the lines are: the labels of the items with a line above them. */
const linesAbove = (items: MenuItem[]) => items.filter((entry) => entry.separated).map((entry) => entry.label);

/** Every menu and submenu in `items`, the top one first. */
function everyMenu(items: MenuItem[]): MenuItem[][] {
  return [items, ...items.flatMap((entry) => (entry.submenu ? everyMenu(entry.submenu) : []))];
}

/** What every grouped menu keeps to: no line at a menu's top, no submenu of one item. */
function expectTidy(items: MenuItem[]) {
  for (const menu of everyMenu(items)) {
    expect(menu[0]?.separated ?? false, `a line above "${menu[0]?.label}", at the top`).toBeFalsy();
    const names = labels(menu);
    expect(new Set(names).size, `the same item twice in ${JSON.stringify(names)}`).toBe(names.length);
  }
  for (const entry of items) {
    if (entry.submenu && !entry.label.startsWith("Push ") && entry.label !== "Move a branch here") {
      expect(entry.submenu.length, `"${entry.label}" opens a submenu of one`).toBeGreaterThan(1);
    }
  }
}

describe("group", () => {
  it("puts several items under one row that opens them", () => {
    const [row] = group("Merge into main", "icon", [item("Merge", { separated: true }), item("Squash"), item("Hard reset", { separated: true })]);
    expect(row.label).toBe("Merge into main");
    expect(row.icon).toBe("icon");
    expect(row.disabled).toBe(false);
    expect(labels(row.submenu!)).toEqual(["Merge", "Squash", "Hard reset"]);
    // No line at the top of the submenu; the lines inside it stay.
    expect(linesAbove(row.submenu!)).toEqual(["Hard reset"]);
  });

  it("is the item itself when there's only one, and nothing when there are none", () => {
    const pick = () => {};
    const [only] = group("Rename, protect or delete", null, [item("Delete from origin…", { separated: true, danger: true, onSelect: pick })]);
    expect(only.label).toBe("Delete from origin…");
    expect(only.submenu).toBeUndefined();
    expect(only.danger).toBe(true);
    expect(only.onSelect).toBe(pick);
    expect(only.separated).toBe(false);
    expect(group("Lone", null, [item("Lone item")], { separated: true })[0].separated).toBe(true);
    expect(group("Empty", null, [])).toEqual([]);
  });

  it("can't be picked when none of its items can, unless they say why", () => {
    const blocked = [item("Soft reset", { disabled: true }), item("Hard reset", { disabled: true })];
    expect(group("Reset main to here", null, blocked)[0].disabled).toBe(true);
    expect(group("Change this commit", null, blocked, { showsWhy: true })[0].disabled).toBe(false);
    expect(group("Reset main to here", null, [blocked[0], item("Hard reset")])[0].disabled).toBe(false);
  });

  it("can have a line above it", () => {
    expect(group("Show and hide", null, [item("Hide"), item("Pin")], { separated: true })[0].separated).toBe(true);
    expect(group("Show and hide", null, [item("Hide"), item("Pin")])[0].separated).toBeFalsy();
  });
});

describe("sections", () => {
  it("draws a line between parts, none at the top, and skips empty parts", () => {
    const items = sections([item("Copy SHA", { separated: true })], [], [item("Cherry-pick"), item("Revert")], [item("Change", { separated: false }), item("Patch", { separated: true })]);
    expect(labels(items)).toEqual(["Copy SHA", "Cherry-pick", "Revert", "Change", "Patch"]);
    expect(linesAbove(items)).toEqual(["Cherry-pick", "Change", "Patch"]);
  });

  it("is empty with nothing in it", () => {
    expect(sections([], [])).toEqual([]);
  });
});

describe("flatItems", () => {
  it("lists the items inside submenus in place of their rows", () => {
    const items = [item("Copy"), ...group("Show and hide", null, [item("Hide"), item("Pin")]), item("Delete")];
    expect(labels(flatItems(items))).toEqual(["Copy", "Hide", "Pin", "Delete"]);
  });
});

// ---------- the menus themselves ----------

const commit = (id: string, more: Partial<CommitRow> = {}) =>
  ({ id, kind: "commit", summary: "Export a whole notebook as a zip", authorName: "Sam Okafor", authorEmail: "sam@example.com", parents: ["p"], refs: [], ...more }) as unknown as CommitRow;

const HEAD = "8257b84aaaaaaa";
const exported = commit("e1e1e1e1e1e1", { refs: [{ kind: "branch", name: "feature/export", current: false }] as CommitRow["refs"] });
const older = commit("c0ffee00c0ffee", { summary: "Use the editor kit's faster rendering", authorName: "Priya Nair", authorEmail: "priya@example.com" });

/** Where `origin` is, on each kind of site. */
const ORIGINS: Record<WebHost, string> = {
  github: "https://github.com/acme-studio/notebook",
  gitlab: "https://gitlab.com/acme-studio/notebook",
  bitbucket: "https://bitbucket.org/acme-studio/notebook",
  gitea: "https://codeberg.org/acme-studio/notebook",
  other: "https://git.acme.example/acme-studio/notebook",
};

function context(options: { canChange?: boolean; head?: string | null; bisect?: boolean; staged?: number; hasChecks?: boolean; webRemote?: boolean | WebHost; rewritable?: CommitRow[] | string } = {}) {
  const ran: Action[] = [];
  const opened: OpenDialog[] = [];
  const calls: string[] = [];
  const headBranch = options.head === undefined ? "main" : options.head;
  const webHost = options.webRemote === true || !options.webRemote ? "github" : options.webRemote;
  const snapshot = {
    path: "/work/notebook",
    bare: false,
    headBranch,
    headCommit: HEAD,
    operation: null,
    worktree: options.staged ? { staged: Array.from({ length: options.staged }, (_, i) => ({ path: `f${i}` })), unstaged: [] } : null,
    remotes: ["origin"],
    webRemotes: options.webRemote ? [{ name: "origin", host: webHost, url: ORIGINS[webHost] }] : [],
    upstream: null,
    commits: [commit(HEAD, { refs: [{ kind: "branch", name: "main", current: true }] as CommitRow["refs"] }), exported],
    unlisted: [],
    paths: [],
    bisect: options.bisect ? { good: [], bad: [], skipped: [] } : null,
  } as unknown as RepoSnapshot;
  const ctx = {
    snapshot,
    canChange: options.canChange ?? true,
    localBranches: new Set(["main", "feature/export", "feature/sync"]),
    branchSyncs: new Map(),
    pushDestinations: () => [],
    run: (action: Action) => ran.push(action),
    open: (dialog: OpenDialog) => opened.push(dialog),
    requests: null,
    showRequest: () => {},
    showRewrite: () => calls.push("showRewrite"),
    hasChecks: () => options.hasChecks ?? false,
    showChecks: () => calls.push("showChecks"),
    editMessage: () => calls.push("editMessage"),
    stackOf: () => undefined,
    focus: () => calls.push("focus"),
    focusAuthor: () => calls.push("focusAuthor"),
    visibility: { solo: [], hidden: [] },
    setHidden: (_names: string[], hidden: boolean) => calls.push(hidden ? "hide" : "show"),
    solo: () => calls.push("solo"),
    pins: [],
    togglePin: () => calls.push("pin"),
    protectedBranches: ["main"],
    toggleProtected: (name: string) => calls.push(`protect ${name}`),
    rewritable: () => options.rewritable ?? [],
    squashable: () => "not here",
    squash: () => {},
    beforeHead: () => true,
    reaches: () => undefined,
    moveBranch: () => {},
    openUrl: () => calls.push("openUrl"),
    worktrees: [],
    openWorktree: () => {},
    compare: () => calls.push("compare"),
    notify: () => {},
  } as unknown as MenuContext;
  return { ctx, ran, opened, calls };
}

const branch = (name: string, local: boolean, more: Partial<RefPill> = {}): RefPill => ({ key: `branch:${name}`, name, kind: "branch", local, remotes: local ? ["origin"] : [], current: false, ...more });

describe("a branch's menu, grouped", () => {
  it("keeps what's used most at the top, and folds the rest into a few rows", () => {
    const { ctx } = context();
    const items = pillMenu(ctx, branch("feature/export", true), exported);
    expect(labels(items)).toEqual([
      "Check out feature/export",
      "Open in a new worktree…",
      "New branch from feature/export…",
      "Merge into main",
      "Compare with main",
      "Show and hide",
      "Rename, protect or delete",
      "Copy branch name",
    ]);
    expect(linesAbove(items)).toEqual(["Merge into main", "Show and hide", "Copy branch name"]);
    expectTidy(items);
  });

  it("has every merge, and moving main to it, under Merge into main", () => {
    const { ctx } = context();
    const merge = inside(pillMenu(ctx, branch("feature/export", true), exported), "Merge into main");
    expect(labels(merge)).toEqual([
      "Merge feature/export into main",
      "Merge feature/export with a merge commit",
      "Squash feature/export into main",
      "Rebase main onto feature/export",
      "Hard reset main to feature/export…",
    ]);
    expect(linesAbove(merge)).toEqual(["Hard reset main to feature/export…"]);
    expect(find(merge, "Hard reset main to feature/export…").danger).toBe(true);
  });

  it("does what it did before from inside the submenus", () => {
    const { ctx, ran, opened, calls } = context();
    const items = pillMenu(ctx, branch("feature/export", true), exported);
    find(inside(items, "Merge into main"), "Merge feature/export into main").onSelect();
    find(inside(items, "Merge into main"), "Squash feature/export into main").onSelect();
    find(inside(items, "Merge into main"), "Rebase main onto feature/export").onSelect();
    expect(ran).toEqual([
      { kind: "merge", target: "feature/export" },
      { kind: "merge", target: "feature/export", mode: "squash" },
      { kind: "rebase", onto: "feature/export" },
    ]);
    find(inside(items, "Merge into main"), "Hard reset main to feature/export…").onSelect();
    find(inside(items, "Rename, protect or delete"), "Rename feature/export…").onSelect();
    find(inside(items, "Rename, protect or delete"), "Delete feature/export…").onSelect();
    find(inside(items, "Rename, protect or delete"), "Delete feature/export from origin…").onSelect();
    expect(opened).toEqual([
      { kind: "reset", target: exported },
      { kind: "rename", branch: "feature/export" },
      { kind: "deleteBranch", branch: "feature/export", commitId: exported.id },
      { kind: "deleteRemoteBranch", name: "origin/feature/export" },
    ]);
    find(inside(items, "Rename, protect or delete"), "Protect feature/export").onSelect();
    for (const label of ["Highlight feature/export's history", "What changed when feature/export was rewritten…", "Show only feature/export", "Hide feature/export", "Pin feature/export in the sidebar"]) {
      find(inside(items, "Show and hide"), label).onSelect();
    }
    expect(calls).toEqual(["protect feature/export", "focus", "showRewrite", "solo", "hide", "pin"]);
  });

  it("shows, hides and pins it under Show and hide, with a line before showing only it", () => {
    const { ctx } = context();
    const show = inside(pillMenu(ctx, branch("feature/export", true), exported), "Show and hide");
    expect(labels(show)).toEqual([
      "Highlight feature/export's history",
      "What changed when feature/export was rewritten…",
      "Show only feature/export",
      "Hide feature/export",
      "Pin feature/export in the sidebar",
    ]);
    expect(linesAbove(show)).toEqual(["Show only feature/export"]);
  });

  it("puts deleting it here and on its remote after a line, under Rename, protect or delete", () => {
    const { ctx } = context();
    const manage = inside(pillMenu(ctx, branch("feature/export", true), exported), "Rename, protect or delete");
    expect(labels(manage)).toEqual(["Rename feature/export…", "Protect feature/export", "Delete feature/export…", "Delete feature/export from origin…"]);
    expect(linesAbove(manage)).toEqual(["Delete feature/export…"]);
    expect(manage.slice(2).every((entry) => entry.danger)).toBe(true);
  });

  it("loses nothing: every item of the long menu is still in it", () => {
    const { ctx } = context();
    const all = labels(flatItems(pillMenu(ctx, branch("feature/export", true), exported)));
    expect([...all].sort()).toEqual(
      [
        "Check out feature/export",
        "Open in a new worktree…",
        "New branch from feature/export…",
        "Rename feature/export…",
        "Protect feature/export",
        "Delete feature/export…",
        "Merge feature/export into main",
        "Merge feature/export with a merge commit",
        "Squash feature/export into main",
        "Rebase main onto feature/export",
        "Highlight feature/export's history",
        "Compare with main",
        "What changed when feature/export was rewritten…",
        "Show only feature/export",
        "Hide feature/export",
        "Pin feature/export in the sidebar",
        "Delete feature/export from origin…",
        "Hard reset main to feature/export…",
        "Copy branch name",
      ].sort(),
    );
  });

  it("has no merging on the checked-out branch, and can't delete it", () => {
    const { ctx } = context();
    const main = commit(HEAD, { refs: [{ kind: "branch", name: "main", current: true }] as CommitRow["refs"] });
    const items = pillMenu(ctx, branch("main", true, { current: true }), main);
    expect(labels(items)).toEqual(["main is checked out", "New branch from main…", "Show and hide", "Rename, protect or delete", "Copy branch name"]);
    const manage = inside(items, "Rename, protect or delete");
    expect(labels(manage)).toEqual(["Rename main…", "Unprotect main", "Delete main (protected)", "Delete main from origin (protected)"]);
    expect(manage.slice(2).every((entry) => entry.disabled)).toBe(true);
    expect(find(inside(items, "Show and hide"), "Hide main").disabled).toBe(true);
    expectTidy(items);
  });

  it("names the branch it merges into, or HEAD when none is checked out", () => {
    expect(labels(pillMenu(context({ head: "develop" }).ctx, branch("feature/export", true), exported))).toContain("Merge into develop");
    expect(labels(pillMenu(context({ head: null }).ctx, branch("feature/export", true), exported))).toContain("Merge into HEAD");
  });

  it("can't merge while something runs, but can still show and hide", () => {
    const items = pillMenu(context({ canChange: false }).ctx, branch("feature/export", true), exported);
    expect(find(items, "Merge into main").disabled).toBe(true);
    expect(find(items, "Show and hide").disabled).toBe(false);
    expect(find(items, "Rename, protect or delete").disabled).toBe(false);
  });

  it("puts a remote branch's only delete at the top level, not in a submenu of one", () => {
    const { ctx, opened } = context();
    const remote = commit("f0f0f0f0", { refs: [{ kind: "remote", name: "origin/feature/sync" }] as CommitRow["refs"] });
    const items = pillMenu(ctx, branch("origin/feature/sync", false), remote);
    expect(labels(items)).toEqual([
      "Check out feature/sync",
      "New branch from origin/feature/sync…",
      "Merge into main",
      "Compare with main",
      "Show and hide",
      "Delete feature/sync from origin…",
      "Copy branch name",
    ]);
    expect(find(items, "Delete feature/sync from origin…").submenu).toBeUndefined();
    expect(find(items, "Delete feature/sync from origin…").separated).toBe(false);
    find(items, "Delete feature/sync from origin…").onSelect();
    expect(opened).toEqual([{ kind: "deleteRemoteBranch", name: "origin/feature/sync" }]);
    expect(labels(inside(items, "Show and hide"))[1]).toBe("What changed when origin/feature/sync was force-pushed…");
    expectTidy(items);
  });

  it("keeps Open on GitHub and pull requests at the top level, after a line", () => {
    const { ctx } = context({ webRemote: true });
    const items = pillMenu(ctx, branch("feature/export", true), exported);
    const at = labels(items).indexOf("Open feature/export on GitHub");
    expect(at).toBeGreaterThan(labels(items).indexOf("Rename, protect or delete"));
    expect(items[at].separated).toBe(true);
    expect(labels(items)[at + 1]).toBe("Create pull request…");
    expectTidy(items);
  });

  it("offers a new pull or merge request on every site with a page for one", () => {
    const offered = (host: WebHost) => {
      const { ctx, opened } = context({ webRemote: host });
      const items = pillMenu(ctx, branch("feature/export", true), exported);
      const create = items.find((entry) => /^Create (pull|merge) request…$/.test(entry.label));
      create?.onSelect();
      return { label: create?.label ?? null, opened };
    };
    expect(offered("github")).toEqual({ label: "Create pull request…", opened: [{ kind: "createPullRequest", branch: "feature/export", local: "feature/export", url: "https://github.com/acme-studio/notebook/compare/feature/export?expand=1" }] });
    expect(offered("gitlab").label).toBe("Create merge request…");
    expect(offered("bitbucket")).toEqual({ label: "Create pull request…", opened: [{ kind: "createPullRequest", branch: "feature/export", local: "feature/export", url: "https://bitbucket.org/acme-studio/notebook/pull-requests/new?source=feature%2Fexport" }] });
    expect(offered("gitea").label).toBe("Create pull request…");
    // A server Tributary doesn't know has no page to fall back on.
    expect(offered("other").label).toBeNull();
  });
});

describe("a tag's menu, grouped", () => {
  const tag: RefPill = { key: "tag:v0.2.0", name: "v0.2.0", kind: "tag", local: false, remotes: [], current: false };
  const tagged = commit("abcabcabc", { refs: [{ kind: "tag", name: "v0.2.0", target: "abcabcabc" }] as CommitRow["refs"] });

  it("folds merging and showing into rows, and keeps deleting at the top level", () => {
    const { ctx } = context();
    const items = pillMenu(ctx, tag, tagged);
    expect(labels(items)).toEqual([
      "Check out v0.2.0 (detached)",
      "New branch from v0.2.0…",
      "Merge into main",
      "What's changed in main since v0.2.0",
      "Release notes for v0.2.0…",
      "Show and hide",
      "Push v0.2.0 to origin",
      "Delete tag v0.2.0…",
      "Delete v0.2.0 from origin…",
      "Copy tag name",
    ]);
    expect(labels(inside(items, "Merge into main"))).toEqual([
      "Merge v0.2.0 into main",
      "Merge v0.2.0 with a merge commit",
      "Squash v0.2.0 into main",
      "Rebase main onto v0.2.0",
      "Hard reset main to v0.2.0…",
    ]);
    expect(labels(inside(items, "Show and hide"))).toEqual(["Highlight v0.2.0's history", "Show only v0.2.0", "Hide v0.2.0", "Pin v0.2.0 in the sidebar"]);
    expectTidy(items);
  });
});

describe("a commit's menu, grouped", () => {
  it("keeps what's used most at the top, and folds the rest into a few rows", () => {
    const { ctx } = context({ staged: 1 });
    const items = commitMenu(ctx, older);
    expect(labels(items)).toEqual([
      "Copy SHA",
      "Check out this commit (detached)",
      "New branch, tag or worktree",
      "Move a branch here",
      "Cherry-pick onto main",
      "Revert this commit",
      "Compare with main",
      "Find what broke since this commit (bisect)…",
      "Change this commit",
      "Highlight",
      "Save or copy as a patch",
      "Reset main to here",
    ]);
    expect(linesAbove(items)).toEqual(["Check out this commit (detached)", "Cherry-pick onto main", "Change this commit"]);
    expectTidy(items);
  });

  it("puts each run of items in its row, in order", () => {
    const items = commitMenu(context({ staged: 1 }).ctx, older);
    expect(labels(inside(items, "New branch, tag or worktree"))).toEqual(["New branch here…", "New tag here…", "New worktree here…"]);
    const change = inside(items, "Change this commit");
    expect(labels(change)).toEqual([
      "Edit this commit's message…",
      "Edit this commit's contents…",
      "Fix up this commit with the staged changes (1 file)",
      "Split this commit in two…",
      "Interactive rebase of the 0 commits after this…",
    ]);
    expect(linesAbove(change)).toEqual(["Interactive rebase of the 0 commits after this…"]);
    expect(labels(inside(items, "Highlight"))).toEqual(["Highlight history up to here", "Highlight Priya Nair's commits"]);
    expect(labels(inside(items, "Save or copy as a patch"))).toEqual(["Save as a patch…", "Copy as a patch"]);
    const reset = inside(items, "Reset main to here");
    expect(labels(reset)).toEqual(["Soft reset main to this commit", "Hard reset main to this commit…"]);
    expect(reset[1].danger).toBe(true);
  });

  it("does what it did before from inside the submenus", () => {
    const { ctx, ran, opened, calls } = context({ staged: 1 });
    const items = commitMenu(ctx, older);
    find(inside(items, "New branch, tag or worktree"), "New branch here…").onSelect();
    find(inside(items, "New branch, tag or worktree"), "New tag here…").onSelect();
    find(inside(items, "New branch, tag or worktree"), "New worktree here…").onSelect();
    find(inside(items, "Reset main to here"), "Hard reset main to this commit…").onSelect();
    expect(opened).toEqual([
      { kind: "newBranch", target: older },
      { kind: "tag", target: older },
      { kind: "newWorktree", start: older },
      { kind: "reset", target: older },
    ]);
    find(inside(items, "Change this commit"), "Edit this commit's contents…").onSelect();
    find(inside(items, "Change this commit"), "Fix up this commit with the staged changes (1 file)").onSelect();
    find(inside(items, "Reset main to here"), "Soft reset main to this commit").onSelect();
    expect(ran).toEqual([
      { kind: "editContents", id: older.id },
      { kind: "fixupInto", id: older.id },
      { kind: "resetSoft", id: older.id },
    ]);
    find(inside(items, "Change this commit"), "Edit this commit's message…").onSelect();
    find(inside(items, "Highlight"), "Highlight history up to here").onSelect();
    find(inside(items, "Highlight"), "Highlight Priya Nair's commits").onSelect();
    expect(calls).toEqual(["editMessage", "focus", "focusAuthor"]);
  });

  it("loses nothing: every item of the long menu is still in it", () => {
    const all = labels(flatItems(commitMenu(context({ staged: 1 }).ctx, older))).filter((label) => !["feature/export", "feature/sync"].includes(label));
    expect([...all].sort()).toEqual(
      [
        "Copy SHA",
        "Check out this commit (detached)",
        "New worktree here…",
        "Cherry-pick onto main",
        "Revert this commit",
        "Highlight history up to here",
        "Compare with main",
        "Highlight Priya Nair's commits",
        "Edit this commit's message…",
        "Edit this commit's contents…",
        "Interactive rebase of the 0 commits after this…",
        "Find what broke since this commit (bisect)…",
        "Fix up this commit with the staged changes (1 file)",
        "Split this commit in two…",
        "New branch here…",
        "New tag here…",
        "Save as a patch…",
        "Copy as a patch",
        "Soft reset main to this commit",
        "Hard reset main to this commit…",
      ].sort(),
    );
  });

  it("opens Change this commit even when nothing in it can be done, so it says why", () => {
    const items = commitMenu(context({ head: null, rewritable: "check out a branch first" }).ctx, older);
    const change = find(items, "Change this commit");
    expect(change.disabled).toBe(false);
    expect(change.submenu!.every((entry) => entry.disabled)).toBe(true);
    expect(change.submenu!.every((entry) => entry.label.endsWith(": check out a branch first"))).toBe(true);
    expect(labels(items)).toContain("Reset HEAD to here");
  });

  it("opens the patch row for a merge commit too, where saving says why it can't", () => {
    const merge = commit("dddd1111", { parents: ["a", "b"] });
    const patch = find(commitMenu(context().ctx, merge), "Save or copy as a patch");
    expect(patch.disabled).toBe(false);
    expect(patch.submenu!.every((entry) => entry.disabled)).toBe(true);
  });

  it("can't open Reset when neither reset can be done", () => {
    const items = commitMenu(context({ canChange: false }).ctx, older);
    expect(find(items, "Reset main to here").disabled).toBe(true);
    expect(find(items, "New branch, tag or worktree").disabled).toBe(true);
    expect(find(items, "Highlight").disabled).toBe(false);
  });

  it("keeps the bisect answers at the top level while bisecting, after a line", () => {
    const items = commitMenu(context({ bisect: true }).ctx, older);
    const at = labels(items).indexOf("Bisect: this one is good");
    expect(at).toBeGreaterThan(labels(items).indexOf("Compare with main"));
    expect(items[at].separated).toBe(true);
    expect(labels(items).slice(at, at + 3)).toEqual(["Bisect: this one is good", "Bisect: this one is bad", "Bisect: skip this one"]);
    expect(labels(items)).not.toContain("Find what broke since this commit (bisect)…");
    expectTidy(items);
  });

  it("keeps Open on GitHub, Show checks and checking out its branches at the top level", () => {
    const { ctx, calls } = context({ webRemote: true, hasChecks: true });
    const items = commitMenu(ctx, exported);
    expect(labels(items).slice(0, 5)).toEqual(["Copy SHA", "Open on GitHub", "Show checks", "Check out feature/export", "New branch, tag or worktree"]);
    expect(linesAbove(items)[0]).toBe("Check out feature/export");
    find(items, "Show checks").onSelect();
    expect(calls).toEqual(["showChecks"]);
    expectTidy(items);
  });
});

// ---------- custom commands in them ----------

const deploy: CustomCommand = {
  id: "deploy",
  name: "Deploy to staging",
  kind: "run",
  program: "./tools/deploy.sh",
  args: ["staging", "{branch}"],
  places: ["branch", "palette"],
  repositories: [],
  quiet: false,
  direct: false,
  confirm: true,
};
const check: CustomCommand = { ...deploy, id: "check", name: "Check this commit", program: "npm", args: ["run", "check", "--", "{sha}"], places: ["commit"] };
const release: CustomCommand = { ...deploy, id: "release", name: "Start a release", args: ["{ask:Version}", "{remote}"], places: ["commit", "branch"] };
const elsewhere: CustomCommand = { ...deploy, id: "website", name: "Publish the website", places: ["commit", "branch"], repositories: ["/work/website"] };

/** A menu's context with custom commands, and what was asked of them. */
function withCommands(list: CustomCommand[], options: Parameters<typeof context>[0] = {}) {
  const made = context(options);
  const picked: { command: string; target: CommandTarget }[] = [];
  const asked: string[] = [];
  made.ctx.customCommands = {
    list,
    addresses: { origin: "git@github.com:acme-studio/notebook.git" },
    pick: (command, target) => picked.push({ command: command.id, target }),
    add: (place) => asked.push(`add ${place}`),
    manage: () => asked.push("manage"),
  };
  return { ...made, picked, asked };
}

describe("custom commands in the menus", () => {
  it("aren't there without them, so other menus stay as they were", () => {
    const { ctx } = context();
    expect(labels(commitMenu(ctx, exported))).not.toContain("Custom commands");
    expect(labels(pillMenu(ctx, branch("feature/export", true), exported))).not.toContain("Custom commands");
  });

  it("offer to set one up when there are none for the menu, after a line at the end", () => {
    const { ctx, asked } = withCommands([deploy]);
    const items = commitMenu(ctx, exported);
    const last = items[items.length - 1];
    expect(last.label).toBe("Set up a custom command…");
    expect(last.separated).toBe(true);
    last.onSelect();
    expect(asked).toEqual(["add commit"]);
    expectTidy(items);
  });

  it("put a commit's commands in a submenu, each showing what it would run, with Edit after a line", () => {
    const { ctx, picked, asked } = withCommands([check, release, deploy, elsewhere]);
    const items = commitMenu(ctx, older);
    expect(items[items.length - 1].label).toBe("Custom commands");
    expect(items[items.length - 1].separated).toBe(true);
    const custom = inside(items, "Custom commands");
    // Only those for the commit menu in this repository, and "…" on one that asks first.
    expect(labels(custom)).toEqual(["Check this commit", "Start a release…", "Edit custom commands…"]);
    expect(linesAbove(custom)).toEqual(["Edit custom commands…"]);
    // The SHA short under its name, as everywhere else, and all of it when the pointer rests on it.
    expect(find(custom, "Check this commit").detail).toBe(`npm run check -- ${older.id.slice(0, 7)}`);
    expect(find(custom, "Check this commit").title).toBe(`npm run check -- ${older.id}`);
    // Longer than fits: cut in the middle.
    expect(find(custom, "Start a release…").detail).toBe("./tools/deploy.sh … git@github.com:acme-studio/notebook.git");
    expect(find(custom, "Start a release…").title).toBe("./tools/deploy.sh <Version> git@github.com:acme-studio/notebook.git");
    find(custom, "Check this commit").onSelect();
    expect(picked).toEqual([{ command: "check", target: { kind: "commit", sha: older.id } }]);
    find(custom, "Edit custom commands…").onSelect();
    expect(asked).toEqual(["manage"]);
    expectTidy(items);
  });

  it("put a branch's commands in a submenu at the end, as in a commit's menu, filled in with that branch", () => {
    const { ctx, picked } = withCommands([deploy, release]);
    const items = pillMenu(ctx, branch("feature/export", true), exported);
    expect(items[items.length - 1].label).toBe("Custom commands");
    expect(items[items.length - 1].separated).toBe(true);
    expect(items[items.length - 2].label).toBe("Copy branch name");
    const custom = inside(items, "Custom commands");
    expect(find(custom, "Deploy to staging").detail).toBe("./tools/deploy.sh staging feature/export");
    find(custom, "Deploy to staging").onSelect();
    expect(picked[0]).toEqual({ command: "deploy", target: { kind: "branch", branch: "feature/export", sha: exported.id, remote: "origin" } });
    expectTidy(items);
  });

  it("give a remote branch's name without its remote, and that remote", () => {
    const { ctx, picked } = withCommands([deploy]);
    const remoteOnly = commit("f2f2f2f2", { refs: [{ kind: "remote", name: "origin/feature/sync-later", current: false }] as CommitRow["refs"] });
    const custom = inside(pillMenu(ctx, { ...branch("origin/feature/sync-later", false), remotes: ["origin"] }, remoteOnly), "Custom commands");
    expect(find(custom, "Deploy to staging").detail).toBe("./tools/deploy.sh staging feature/sync-later");
    find(custom, "Deploy to staging").onSelect();
    expect(picked[0].target).toEqual({ kind: "branch", branch: "feature/sync-later", sha: remoteOnly.id, remote: "origin" });
  });

  it("use the remote a branch tracks", () => {
    const { ctx, picked } = withCommands([deploy]);
    const tracking = commit("abab1212", { refs: [{ kind: "branch", name: "feature/fork-work", current: false, upstream: "fork/feature/fork-work" }] as CommitRow["refs"] });
    ctx.snapshot = { ...ctx.snapshot, remotes: ["origin", "fork"], commits: [...ctx.snapshot.commits, tracking] };
    find(inside(pillMenu(ctx, branch("feature/fork-work", true), tracking), "Custom commands"), "Deploy to staging").onSelect();
    expect(picked[0].target).toMatchObject({ branch: "feature/fork-work", remote: "fork" });
  });

  it("are last in every menu they're in: a commit's, a branch's, a remote branch's, and with none set up", () => {
    const { ctx } = withCommands([deploy, check]);
    const remoteOnly = commit("f2f2f2f2", { refs: [{ kind: "remote", name: "origin/feature/sync-later", current: false }] as CommitRow["refs"] });
    for (const items of [
      commitMenu(ctx, older),
      pillMenu(ctx, branch("feature/export", true), exported),
      pillMenu(ctx, { ...branch("origin/feature/sync-later", false), remotes: ["origin"] }, remoteOnly),
    ]) {
      expect(items[items.length - 1].label).toBe("Custom commands");
      expect(items[items.length - 1].separated).toBe(true);
    }
    const none = withCommands([check]).ctx;
    const items = pillMenu(none, branch("feature/export", true), exported);
    expect(items[items.length - 1].label).toBe("Set up a custom command…");
    expect(items[items.length - 1].separated).toBe(true);
  });

  it("cut a long command line in the middle, with all of it when the pointer rests on it", () => {
    const long: CustomCommand = {
      ...check,
      program: "wsl.exe",
      args: ["-d", "Ubuntu-24.04", "--cd", "C:\\sources\\release-buddy", "--exec", "bash", "/home/fabio/sources/git-tools/Taggle/taggle.sh", ".", "{sha}", "--dry-run"],
    };
    const { ctx } = withCommands([long]);
    const item = find(inside(commitMenu(ctx, older), "Custom commands"), "Check this commit");
    expect(item.detail).toBe(`wsl.exe -d Ubuntu-24.04 … Taggle/taggle.sh . ${older.id.slice(0, 7)} --dry-run`);
    expect(String(item.detail).length).toBeLessThanOrEqual(64);
    expect(item.title).toBe(`wsl.exe -d Ubuntu-24.04 --cd C:\\sources\\release-buddy --exec bash /home/fabio/sources/git-tools/Taggle/taggle.sh . ${older.id} --dry-run`);
  });

  it("put one set to be in the menu itself before the submenu, by its name only, with what it runs on hover", () => {
    const { ctx, picked } = withCommands([{ ...deploy, direct: true }, release]);
    const items = pillMenu(ctx, branch("feature/export", true), exported);
    const at = labels(items).indexOf("Deploy to staging");
    expect(at).toBe(items.length - 2);
    expect(items[at].separated).toBe(true);
    expect(items[at].detail).toBeUndefined();
    expect(items[at].title).toBe("./tools/deploy.sh staging feature/export");
    items[at].onSelect();
    expect(picked[0]).toEqual({ command: "deploy", target: { kind: "branch", branch: "feature/export", sha: exported.id, remote: "origin" } });
    // The others stay under Custom commands.
    expect(items[items.length - 1].separated).toBeFalsy();
    expect(labels(inside(items, "Custom commands"))).toEqual(["Start a release…", "Edit custom commands…"]);
    // Only in the menus it's offered in.
    expect(labels(commitMenu(ctx, older))).not.toContain("Deploy to staging");
    expectTidy(items);
  });

  it("keep Edit custom commands… in the submenu when every command is in the menu itself", () => {
    const { ctx } = withCommands([{ ...check, direct: true }]);
    const items = commitMenu(ctx, older);
    expect(labels(items).slice(-2)).toEqual(["Check this commit", "Custom commands"]);
    const custom = inside(items, "Custom commands");
    expect(labels(custom)).toEqual(["Edit custom commands…"]);
    expect(linesAbove(custom)).toEqual([]);
  });

  it("say why one in the menu itself can't run", () => {
    const { ctx } = withCommands([{ ...check, args: ["{branch}"], direct: true }], { head: null });
    const item = find(commitMenu(ctx, older), "Check this commit");
    expect(item.disabled).toBe(true);
    expect(item.detail).toBe("Needs a branch checked out");
  });

  it("can't run one that needs a value that isn't there, and say why", () => {
    const { ctx } = withCommands([{ ...check, args: ["{branch}"] }], { head: null });
    const custom = inside(commitMenu(ctx, older), "Custom commands");
    const item = find(custom, "Check this commit");
    expect(item.disabled).toBe(true);
    expect(item.detail).toBe("Needs a branch checked out");
  });

  it("stay there when nothing can be changed: they're the person's own", () => {
    const { ctx } = withCommands([check]);
    const items = commitMenu(ctx, older);
    expect(find(inside(items, "Custom commands"), "Check this commit").disabled).toBe(false);
    const locked = commitMenu(withCommands([check], { canChange: false }).ctx, older);
    expect(find(locked, "Custom commands").disabled).toBeFalsy();
    expect(find(inside(locked, "Custom commands"), "Check this commit").disabled).toBe(false);
  });
});
