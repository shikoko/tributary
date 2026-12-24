import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action, FileChange, RepoSnapshot } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import type { OpenDialog } from "../menus";
import { severalFileMenuItems, type FileMenuContext } from "./fileMenus";

const copyText = vi.hoisted(() => vi.fn());
vi.mock("../lib/clipboard", () => ({ copyText }));
beforeEach(() => {
  copyText.mockReset();
});

const file = (path: string, status: FileChange["status"] = "modified", oldPath: string | null = null) => ({ path, oldPath, status }) as FileChange;

/** The menu for `files`, what's run from it, and the dialogs it opens. */
function menu(files: FileChange[], side: "staged" | "unstaged" = "unstaged", more: Partial<FileMenuContext> = {}) {
  const ran: Action[] = [];
  const opened: OpenDialog[] = [];
  const context = { snapshot: { headCommit: "a".repeat(40) } as RepoSnapshot, canChange: true, run: (action: Action) => ran.push(action), openDialog: (dialog: OpenDialog) => opened.push(dialog), ...more } as unknown as FileMenuContext;
  const items = severalFileMenuItems(context, files, { kind: side });
  const pick = (label: string) => items.find((item: MenuItem) => item.label === label)!.onSelect();
  return { items, labels: items.map((item) => item.label), ran, opened, pick };
}

const TWO = [file("src/a.ts"), file("src/new.ts", "renamed", "src/old.ts")];

describe("the menu for several selected files", () => {
  it("says how many files each does it to", () => {
    expect(menu(TWO).labels).toEqual(["Stage 2 files", "Stash 2 files…", "Shelve 2 files for the team…", "Discard changes to 2 files", "Copy paths"]);
    expect(menu(TWO, "staged").labels[0]).toBe("Unstage 2 files");
  });

  it("does it to all of them, a renamed one with its old path", () => {
    const paths = ["src/a.ts", "src/old.ts", "src/new.ts"];
    const { pick, ran, opened } = menu(TWO);
    pick("Stage 2 files");
    pick("Discard changes to 2 files");
    pick("Stash 2 files…");
    pick("Shelve 2 files for the team…");
    expect(ran).toEqual([
      { kind: "stage", paths },
      { kind: "discardFiles", paths },
    ]);
    expect(opened).toEqual([
      { kind: "stash", paths },
      { kind: "shelves", paths },
    ]);
    const staged = menu(TWO, "staged");
    staged.pick("Unstage 2 files");
    expect(staged.ran).toEqual([{ kind: "unstage", paths }]);
  });

  it("copies their paths, one on each line, new folders without the slash", () => {
    menu([file("src/a.ts"), file("build/", "untracked")]).pick("Copy paths");
    expect(copyText).toHaveBeenCalledWith("src/a.ts\nbuild");
  });

  it("calls it deleting when they're all new", () => {
    const labels = (files: FileChange[]) => menu(files).labels[3];
    expect(labels([file("a.ts", "untracked"), file("b.ts", "untracked")])).toBe("Delete 2 files");
    expect(labels([file("a.ts", "untracked"), file("b.ts")])).toBe("Discard changes to 2 files");
  });

  it("leaves only copying while something runs, and can't discard before the first commit", () => {
    const off = (items: MenuItem[]) => items.filter((item) => item.disabled).length;
    expect(off(menu(TWO).items)).toBe(0);
    expect(off(menu(TWO, "unstaged", { canChange: false }).items)).toBe(4);
    const unborn = menu(TWO, "unstaged", { snapshot: { headCommit: null } as RepoSnapshot }).items;
    expect(unborn.filter((item) => item.disabled).map((item) => item.label)).toEqual(["Discard changes to 2 files"]);
  });
});
