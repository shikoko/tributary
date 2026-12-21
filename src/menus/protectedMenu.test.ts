import { describe, expect, it } from "vitest";
import type { MenuNote } from "../components/ContextMenu";
import type { RefPill } from "../lib/refs";
import { branch, commit, context, expectTidy, exported, find, HEAD, inside, item, labels, linesAbove } from "../test/menus";
import { noted } from "./groups";
import { pillForEntry, pillMenu } from "./labelMenus";

const NOTE: MenuNote = { label: "main is protected", detail: "Can't be deleted.", icon: "shield" };
const head = commit(HEAD);
const main = (more: Partial<RefPill> = {}) => branch("main", true, more);

describe("noted", () => {
  it("puts the note above the first item, and changes nothing else", () => {
    const items = [item("Check out"), item("Merge", { separated: true })];
    const with_ = noted(NOTE, items);
    expect(with_.map((entry) => entry.note)).toEqual([NOTE, undefined]);
    expect(labels(with_)).toEqual(["Check out", "Merge"]);
    expect(linesAbove(with_)).toEqual(["Merge"]);
    // The items it's given are left as they were: a menu can be made again from them.
    expect(items[0].note).toBeUndefined();
  });

  it("is nothing on an empty menu", () => {
    expect(noted(NOTE, [])).toEqual([]);
  });
});

describe("a protected branch's menu", () => {
  it("says first that it's protected, and what that means", () => {
    const { ctx } = context({ head: "feature/export" });
    const items = pillMenu(ctx, main(), head);
    expect(items[0].note).toMatchObject({ label: "main is protected", detail: "Can't be deleted. Rebase, hard reset and force push ask first." });
    expect(items.slice(1).every((entry) => entry.note === undefined)).toBe(true);
    expectTidy(items);
  });

  it("says so on the checked-out branch, and on a remote's copy by the branch's own name", () => {
    const { ctx } = context();
    expect(pillMenu(ctx, main({ current: true }), head)[0].note?.label).toBe("main is protected");
    expect(pillMenu(ctx, branch("origin/main", false), head)[0].note?.label).toBe("main is protected");
    // From the sidebar's rows, local and under Only on origin.
    const entry = { commitId: HEAD, current: false, summary: "" };
    expect(pillMenu(ctx, pillForEntry({ ...entry, kind: "branch", name: "main" }), head)[0].note?.label).toBe("main is protected");
    expect(pillMenu(ctx, pillForEntry({ ...entry, kind: "remote", name: "origin/main" }), head)[0].note?.label).toBe("main is protected");
  });

  it("offers what it did before, under the note", () => {
    const { ctx, calls } = context({ head: "feature/export" });
    const guarded = pillMenu(ctx, main(), head);
    const open = pillMenu({ ...ctx, protectedBranches: [] }, main(), head);
    expect(labels(guarded)).toEqual(labels(open));
    expect(linesAbove(guarded)).toEqual(linesAbove(open));
    const manage = inside(guarded, "Rename, protect or delete");
    expect(find(manage, "Delete main (protected)").disabled).toBe(true);
    expect(find(manage, "Delete main from origin (protected)").disabled).toBe(true);
    find(manage, "Unprotect main").onSelect();
    expect(calls).toEqual(["protect main"]);
  });
});

describe("the other labels' menus", () => {
  it("have no note: a branch that isn't protected, a tag called main, HEAD", () => {
    const { ctx } = context();
    const tag: RefPill = { key: "t:main", name: "main", kind: "tag", local: false, remotes: [], current: false };
    const detached: RefPill = { key: "HEAD", name: "HEAD", kind: "head", local: true, remotes: [], current: true };
    for (const pill of [branch("feature/export", true), branch("origin/feature/export", false), tag, detached]) {
      const items = pillMenu(ctx, pill, exported);
      expect(items.some((entry) => entry.note), pill.name).toBe(false);
    }
  });

  it("have none once the branch is unprotected", () => {
    const { ctx } = context();
    expect(pillMenu({ ...ctx, protectedBranches: [] }, main(), head)[0].note).toBeUndefined();
  });
});
