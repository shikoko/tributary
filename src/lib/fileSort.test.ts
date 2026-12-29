import { describe, expect, it } from "vitest";
import type { FileChange, FileSize } from "../api";
import { FILTER_FROM } from "./fileFilter";
import { BY_PATH, FILE_ORDERS, isFileSort, sortFiles, sortFor, type FileOrder } from "./fileSort";
import { fileTreeRows } from "./fileTree";
import { listedFiles } from "./listedFiles";

const file = (path: string, status: FileChange["status"] = "modified"): FileChange => ({ path, oldPath: null, status });
const size = (after: number | null, changedAt?: number, before: number | null = null): FileSize => ({ before, after, lfs: false, changedAt });
const sizes = (of: Record<string, FileSize>) => new Map(Object.entries(of));

/** As git lists them: by path, capitals first. */
const FILES = [file("Art/tree.png", "untracked"), file("Art/Rock10.png"), file("Art/rock2.png", "deleted"), file("Maps/Dock.umap"), file("Makefile", "added"), file("readme.md")];
const SIZES = sizes({
  "Art/tree.png": size(300, 50),
  "Art/Rock10.png": size(2000, 90),
  "Art/rock2.png": size(null, undefined, 900),
  "Maps/Dock.umap": size(300, 20),
  "readme.md": size(0, 70),
});
const sorted = (by: FileOrder, reversed = false, of: ReadonlyMap<string, FileSize> | undefined = SIZES) => sortFiles(FILES, { by, reversed }, of).map((file) => file.path);

describe("putting files in order", () => {
  it("leaves them by path as git lists them, or the other way round", () => {
    expect(sortFiles(FILES, BY_PATH, SIZES)).toBe(FILES);
    expect(sorted("path", true)).toEqual(FILES.map((file) => file.path).reverse());
  });

  it("goes by name whatever the folder and the case, with 2 before 10", () => {
    const names = ["Maps/Dock.umap", "Makefile", "readme.md", "Art/rock2.png", "Art/Rock10.png", "Art/tree.png"];
    expect(sorted("name")).toEqual(names);
    expect(sorted("name", true)).toEqual([...names].reverse());
  });

  it("puts files with the same name in the order of their folders", () => {
    const twins = [file("b/index.ts"), file("a/index.ts"), file("c/index.ts")];
    expect(sortFiles(twins, { by: "name", reversed: false }).map((file) => file.path)).toEqual(["a/index.ts", "b/index.ts", "c/index.ts"]);
  });

  it("puts the biggest first, a deleted one by what it was, and those of one size by name", () => {
    expect(sorted("size")).toEqual(["Art/Rock10.png", "Art/rock2.png", "Maps/Dock.umap", "Art/tree.png", "readme.md", "Makefile"]);
  });

  it("puts a file whose size isn't known last, whichever way round", () => {
    expect(sorted("size", true)).toEqual(["readme.md", "Maps/Dock.umap", "Art/tree.png", "Art/rock2.png", "Art/Rock10.png", "Makefile"]);
  });

  it("puts the one that changed last first, and one that isn't there any more last", () => {
    expect(sorted("time").slice(0, 4)).toEqual(["Art/Rock10.png", "readme.md", "Art/tree.png", "Maps/Dock.umap"]);
    expect(sorted("time", true).slice(0, 4)).toEqual(["Maps/Dock.umap", "Art/tree.png", "readme.md", "Art/Rock10.png"]);
    for (const reversed of [false, true]) expect(sorted("time", reversed).slice(4)).toEqual(["Makefile", "Art/rock2.png"]);
  });

  it("leaves them as they are until their sizes are read", () => {
    for (const by of ["size", "time"] as const) {
      expect(sortFiles(FILES, { by, reversed: true }, new Map())).toBe(FILES);
      expect(sortFiles(FILES, { by, reversed: false })).toBe(FILES);
    }
  });

  it("puts files of one type together, starting with those that have none", () => {
    expect(sorted("type")).toEqual(["Makefile", "readme.md", "Art/rock2.png", "Art/Rock10.png", "Art/tree.png", "Maps/Dock.umap"]);
    expect(sorted("type", true)).toEqual(["Maps/Dock.umap", "Art/rock2.png", "Art/Rock10.png", "Art/tree.png", "readme.md", "Makefile"]);
    // The dot a name starts with isn't one.
    const dots = [file("b.md"), file(".gitignore"), file("a.MD"), file("Renders.old/")];
    expect(sortFiles(dots, { by: "type", reversed: false }).map((file) => file.path)).toEqual([".gitignore", "a.MD", "b.md", "Renders.old/"]);
  });

  it("goes from changed, through new, to deleted by status", () => {
    expect(sorted("status")).toEqual(["Maps/Dock.umap", "readme.md", "Art/Rock10.png", "Makefile", "Art/tree.png", "Art/rock2.png"]);
  });

  it("never changes the list it's given, nor leaves a file out", () => {
    const before = [...FILES];
    for (const by of FILE_ORDERS) for (const reversed of [false, true]) expect(sorted(by, reversed).sort()).toEqual(before.map((file) => file.path).sort());
    expect(FILES).toEqual(before);
  });
});

describe("the order a list has", () => {
  const bySize = { by: "size", reversed: false } as const;
  const byTime = { by: "time", reversed: true } as const;

  it("is the one chosen, where there's a filter box to choose it in", () => {
    expect(sortFor(bySize, FILTER_FROM + 1)).toBe(bySize);
    expect(sortFor(bySize, FILTER_FROM)).toBe(BY_PATH);
  });

  it("is by path where nobody knows when the files last changed", () => {
    expect(sortFor(byTime, 100)).toBe(BY_PATH);
    expect(sortFor(byTime, 100, true)).toBe(byTime);
    expect(sortFor(byTime, 3, true)).toBe(BY_PATH);
  });

  it("is only read from a file when it's one there is", () => {
    for (const by of FILE_ORDERS) expect(isFileSort({ by, reversed: true })).toBe(true);
    for (const wrong of [null, "size", {}, { by: "colour", reversed: false }, { by: "size" }, { by: "size", reversed: "yes" }]) expect(isFileSort(wrong)).toBe(false);
  });
});

/** A tree's rows as text: folders with a slash after them. */
const tree = (by: FileOrder, reversed = false, of: ReadonlyMap<string, FileSize> | undefined = SIZES) =>
  fileTreeRows(FILES, new Set(), of, { by, reversed }).map((row) => (row.kind === "folder" ? `${row.path}/` : row.file.path));

describe("a tree in order", () => {
  const usual = ["Art/", "Art/rock2.png", "Art/Rock10.png", "Art/tree.png", "Maps/", "Maps/Dock.umap", "Makefile", "readme.md"];

  it("is by name at first, folders before files", () => {
    expect(tree("path")).toEqual(usual);
    expect(tree("name")).toEqual(usual);
    expect(fileTreeRows(FILES, new Set(), SIZES)).toEqual(fileTreeRows(FILES, new Set(), SIZES, { by: "name", reversed: false }));
  });

  it("turns both round, and still has folders first", () => {
    const reversed = ["Maps/", "Maps/Dock.umap", "Art/", "Art/tree.png", "Art/Rock10.png", "Art/rock2.png", "readme.md", "Makefile"];
    expect(tree("path", true)).toEqual(reversed);
    expect(tree("name", true)).toEqual(reversed);
  });

  it("has the biggest folder first, then the biggest file in it", () => {
    expect(tree("size")).toEqual(["Art/", "Art/Rock10.png", "Art/rock2.png", "Art/tree.png", "Maps/", "Maps/Dock.umap", "readme.md", "Makefile"]);
    expect(tree("size", true).filter((row) => row.endsWith("/"))).toEqual(["Maps/", "Art/"]);
  });

  it("has the folder with the newest file first, or the one with the oldest", () => {
    const of = sizes({ "Art/tree.png": size(1, 10), "Art/Rock10.png": size(1, 40), "Maps/Dock.umap": size(1, 30) });
    expect(tree("time", false, of).filter((row) => row.endsWith("/"))).toEqual(["Art/", "Maps/"]);
    expect(tree("time", true, of).filter((row) => row.endsWith("/"))).toEqual(["Art/", "Maps/"]);
    const maps = sizes({ "Art/tree.png": size(1, 10), "Maps/Dock.umap": size(1, 30) });
    expect(tree("time", false, maps).filter((row) => row.endsWith("/"))).toEqual(["Maps/", "Art/"]);
  });

  it("keeps folders by name when their files are by type or status", () => {
    for (const by of ["type", "status"] as const) for (const reversed of [false, true]) expect(tree(by, reversed).filter((row) => row.endsWith("/"))).toEqual(["Art/", "Maps/"]);
    expect(tree("status").slice(0, 4)).toEqual(["Art/", "Art/Rock10.png", "Art/tree.png", "Art/rock2.png"]);
  });

  it("is by name until the sizes are read", () => {
    expect(tree("size", true, new Map())).toEqual(usual);
    expect(fileTreeRows(FILES, new Set(), undefined, { by: "time", reversed: true })).toEqual(fileTreeRows(FILES));
  });
});

describe("the files in the order their list shows them", () => {
  const bySize = { by: "size", reversed: false } as const;

  it("are sorted in a long list, and by path in a short one", () => {
    expect(listedFiles(FILES, { sort: bySize, tree: false }, SIZES)).toBe(FILES);
    // Staged files are one list with the unstaged ones: few of them are sorted too.
    expect(listedFiles(FILES, { sort: bySize, tree: false }, SIZES, 40)[0].path).toBe("Art/Rock10.png");
  });

  it("go folder by folder in Tree, as its rows do", () => {
    for (const sort of [BY_PATH, bySize]) {
      const rows = fileTreeRows(FILES, new Set(), SIZES, sort).flatMap((row) => (row.kind === "file" ? [row.file.path] : []));
      expect(listedFiles(FILES, { sort, tree: true }, SIZES, 40).map((file) => file.path)).toEqual(rows);
    }
  });
});
