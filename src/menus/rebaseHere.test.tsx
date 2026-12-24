// "Rebase feature/sync onto this commit" in a commit's menu: where it is, what it runs, what it
// says about conflicts, and when it can't be picked.
import { isValidElement, type ReactElement } from "react";
import { describe, expect, it } from "vitest";
import type { CommitRow, Operation } from "../api";
import { branch, commit, context, exported, expectTidy, find, HEAD, inside, labels, older } from "../test/menus";
import { commitMenu, selectionMenu } from "./commitMenus";
import { pillMenu } from "./labelMenus";

const HERE = "Rebase main onto this commit";
/** What the item asks git before it's picked. */
const asked = (detail: unknown) => (isValidElement(detail) ? (detail as ReactElement<Record<string, unknown>>).props : null);

describe("rebasing onto a commit, from its menu", () => {
  it("comes right after cherry-picking it, at the top level", () => {
    const items = commitMenu(context({ beforeHead: false }).ctx, exported);
    expect(labels(items).indexOf(HERE)).toBe(labels(items).indexOf("Cherry-pick onto main") + 1);
    expect(find(items, HERE).separated).toBeFalsy();
    expect(find(items, HERE).submenu).toBeUndefined();
    expectTidy(items);
  });

  it("rebases the checked-out branch onto that very commit, not a branch on it", () => {
    const { ctx, ran, opened } = context({ beforeHead: false });
    for (const target of [exported, older]) find(commitMenu(ctx, target), HERE).onSelect();
    expect(ran).toEqual([
      { kind: "rebase", onto: exported.id },
      { kind: "rebase", onto: older.id },
    ]);
    expect(opened).toEqual([]);
  });

  it("names the branch that's checked out", () => {
    const items = commitMenu(context({ beforeHead: false, head: "feature/sync" }).ctx, older);
    expect(labels(items)).toContain("Rebase feature/sync onto this commit");
  });

  it("says whether it would conflict, checked against that commit and the checked-out one", () => {
    const item = find(commitMenu(context({ beforeHead: false }).ctx, older), HERE);
    expect(item.disabled).toBe(false);
    expect(asked(item.detail)).toEqual({ repo: "/work/notebook", from: older.id, at: `${HEAD}:${older.id}`, kind: "rebase" });
  });

  it("can be picked for a merge commit too", () => {
    const merge = commit("dddd1111", { parents: ["a", "b"] });
    expect(find(commitMenu(context({ beforeHead: false }).ctx, merge), HERE).disabled).toBe(false);
  });

  it("says there's nothing to do for a commit the branch already has, without asking git", () => {
    const item = find(commitMenu(context({ beforeHead: true }).ctx, older), HERE);
    expect(item.disabled).toBe(true);
    expect(item.detail).toBe("Already on top of it: nothing to rebase");
  });

  it("can't be picked for the checked-out commit itself", () => {
    const item = find(commitMenu(context({ beforeHead: false }).ctx, commit(HEAD)), HERE);
    expect(item.disabled).toBe(true);
    expect(item.detail).toBeUndefined();
  });

  it("can't be picked, or checked, while something runs or a merge is under way", () => {
    const merging = context({ beforeHead: false });
    merging.ctx.snapshot.operation = { kind: "merge" } as Operation;
    for (const { ctx } of [context({ beforeHead: false, canChange: false }), merging]) {
      const item = find(commitMenu(ctx, older), HERE);
      expect(item.disabled).toBe(true);
      expect(item.detail).toBeUndefined();
    }
  });

  it("can't be picked with no branch checked out", () => {
    for (const beforeHead of [true, false]) {
      const item = find(commitMenu(context({ beforeHead, head: null }).ctx, older), "Rebase HEAD onto this commit");
      expect(item.disabled).toBe(true);
      expect(item.detail).toBeUndefined();
    }
  });

  it("isn't in the menu of a stash, of the uncommitted changes or of several commits", () => {
    const { ctx } = context({ beforeHead: false });
    const menus = [
      commitMenu(ctx, commit("5a5a5a", { kind: "stash" } as Partial<CommitRow>)),
      commitMenu(ctx, commit("worktree", { kind: "worktree" } as Partial<CommitRow>)),
      selectionMenu(ctx, [exported, older]),
    ];
    for (const items of menus) expect(labels(items).filter((label) => label.startsWith("Rebase"))).toEqual([]);
  });
});

describe("rebasing onto a branch, from its label's menu", () => {
  it("is found under a row that names it", () => {
    const { ctx, ran } = context();
    const items = pillMenu(ctx, branch("feature/export", true), exported);
    expect(labels(items)).toContain("Merge or rebase");
    const rebase = find(inside(items, "Merge or rebase"), "Rebase main onto feature/export");
    expect(asked(rebase.detail)).toEqual({ repo: "/work/notebook", from: "feature/export", at: `${HEAD}:${exported.id}`, kind: "rebase" });
    rebase.onSelect();
    expect(ran).toEqual([{ kind: "rebase", onto: "feature/export" }]);
  });

  it("asks git once for merging and once for rebasing", () => {
    const merges = inside(pillMenu(context().ctx, branch("feature/export", true), exported), "Merge or rebase");
    expect(merges.map((entry) => asked(entry.detail)?.kind ?? null)).toEqual(["merge", null, null, "rebase", null]);
  });
});
