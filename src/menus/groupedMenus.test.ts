import { describe, expect, it } from "vitest";
import type { CommitRow, WebHost } from "../api";
import type { RefPill } from "../lib/refs";
import { flatItems, group, sections } from "./groups";
import { pillMenu } from "./labelMenus";
import { HEAD, branch, commit, context, expectTidy, exported, find, inside, item, labels, linesAbove } from "../test/menus";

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

describe("a branch's menu, grouped", () => {
  it("keeps what's used most at the top, and folds the rest into a few rows", () => {
    const { ctx } = context();
    const items = pillMenu(ctx, branch("feature/export", true), exported);
    expect(labels(items)).toEqual([
      "Check out feature/export",
      "Open in a new worktree…",
      "New branch from feature/export…",
      "Merge or rebase",
      "Compare with main",
      "Show and hide",
      "Rename, protect or delete",
      "Copy branch name",
    ]);
    expect(linesAbove(items)).toEqual(["Merge or rebase", "Show and hide", "Copy branch name"]);
    expectTidy(items);
  });

  it("has every merge, and moving main to it, under Merge or rebase", () => {
    const { ctx } = context();
    const merge = inside(pillMenu(ctx, branch("feature/export", true), exported), "Merge or rebase");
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
    find(inside(items, "Merge or rebase"), "Merge feature/export into main").onSelect();
    find(inside(items, "Merge or rebase"), "Squash feature/export into main").onSelect();
    find(inside(items, "Merge or rebase"), "Rebase main onto feature/export").onSelect();
    expect(ran).toEqual([
      { kind: "merge", target: "feature/export" },
      { kind: "merge", target: "feature/export", mode: "squash" },
      { kind: "rebase", onto: "feature/export" },
    ]);
    find(inside(items, "Merge or rebase"), "Hard reset main to feature/export…").onSelect();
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

  it("puts deleting it, or the branches merged into it, after a line, under Rename, protect or delete", () => {
    const { ctx } = context();
    const manage = inside(pillMenu(ctx, branch("feature/export", true), exported), "Rename, protect or delete");
    expect(labels(manage)).toEqual(["Rename feature/export…", "Protect feature/export", "Delete branches merged into feature/export…", "Delete feature/export…", "Delete feature/export from origin…"]);
    expect(linesAbove(manage)).toEqual(["Delete branches merged into feature/export…"]);
    // The first opens a window to choose them in; the others delete it.
    expect(manage.slice(2).map((entry) => entry.danger ?? false)).toEqual([false, true, true]);
  });

  it("opens Prune branches with that branch chosen, also for one that's checked out or protected", () => {
    const { ctx, opened } = context();
    const main = commit(HEAD, { refs: [{ kind: "branch", name: "main", current: true }] as CommitRow["refs"] });
    find(inside(pillMenu(ctx, branch("feature/export", true), exported), "Rename, protect or delete"), "Delete branches merged into feature/export…").onSelect();
    find(inside(pillMenu(ctx, branch("main", true, { current: true }), main), "Rename, protect or delete"), "Delete branches merged into main…").onSelect();
    expect(opened).toEqual([
      { kind: "prune", into: "feature/export" },
      { kind: "prune", into: "main" },
    ]);
    const busy = inside(pillMenu(context({ canChange: false }).ctx, branch("main", true, { current: true }), main), "Rename, protect or delete");
    expect(find(busy, "Delete branches merged into main…").disabled).toBe(true);
    // A branch that's only on the remote keeps its one item, Delete, without a submenu.
    expect(labels(flatItems(pillMenu(ctx, branch("origin/feature/export", false), exported))).some((label) => label.startsWith("Delete branches merged"))).toBe(false);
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
        "Delete branches merged into feature/export…",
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
    expect(labels(manage)).toEqual(["Rename main…", "Unprotect main", "Delete branches merged into main…", "Delete main (protected)", "Delete main from origin (protected)"]);
    expect(manage.slice(3).every((entry) => entry.disabled)).toBe(true);
    expect(manage[2].disabled).toBeFalsy();
    expect(find(inside(items, "Show and hide"), "Hide main").disabled).toBe(true);
    expectTidy(items);
  });

  it("names the branch it merges into and rebases, and can't open when none is checked out", () => {
    const onDevelop = inside(pillMenu(context({ head: "develop" }).ctx, branch("feature/export", true), exported), "Merge or rebase");
    expect(labels(onDevelop)).toEqual(expect.arrayContaining(["Merge feature/export into develop", "Rebase develop onto feature/export"]));
    expect(find(pillMenu(context({ head: null }).ctx, branch("feature/export", true), exported), "Merge or rebase").disabled).toBe(true);
  });

  it("can't merge while something runs, but can still show and hide", () => {
    const items = pillMenu(context({ canChange: false }).ctx, branch("feature/export", true), exported);
    expect(find(items, "Merge or rebase").disabled).toBe(true);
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
      "Merge or rebase",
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
      "Merge or rebase",
      "What's changed in main since v0.2.0",
      "Release notes for v0.2.0…",
      "Show and hide",
      "Push v0.2.0 to origin",
      "Delete tag v0.2.0…",
      "Delete v0.2.0 from origin…",
      "Copy tag name",
    ]);
    expect(labels(inside(items, "Merge or rebase"))).toEqual([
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
