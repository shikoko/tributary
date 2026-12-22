import { describe, expect, it } from "vitest";
import type { FileChange } from "../api";
import { filesModeForKey, folderKey, NO_FILES, pickAll, pickFile, placesOf, stillListed, type FileSelection } from "./fileSelection";
import { fileTreeRows } from "./fileTree";

const file = (path: string) => ({ path, oldPath: null, status: "modified" }) as FileChange;
const files = ["README.md", "src/app.ts", "src/note.ts", "src/ui/filter.tsx", "src/ui/tag.tsx", "src/z.ts"].map(file);
const list = placesOf(files, null);
/** What's selected, in order. */
const paths = (selection: FileSelection) => [...(selection.paths ?? [])].sort();

/** The selection after clicks in the unstaged list, each a row and the keys held: "+" is Ctrl, "-" is Shift. */
function clicks(places = list, shown: string | null = null, start: FileSelection = NO_FILES) {
  return (...rows: string[]) =>
    rows.reduce((selection, row) => {
      const how = { toggle: /^-?\+/.test(row), extend: row.startsWith("-") };
      return pickFile(selection, "unstaged", places, row.replace(/^[-+]+/, ""), how, shown);
    }, start);
}

describe("selecting several files in a list", () => {
  it("selects none with an ordinary click", () => {
    expect(clicks()("README.md").paths).toBeNull();
    expect(clicks()("README.md", "-src/note.ts", "src/app.ts").paths).toBeNull();
  });

  it("selects from the last file clicked to this one with Shift, either way round", () => {
    expect(paths(clicks()("src/app.ts", "-src/ui/filter.tsx"))).toEqual(["src/app.ts", "src/note.ts", "src/ui/filter.tsx"]);
    expect(paths(clicks()("src/ui/filter.tsx", "-src/app.ts"))).toEqual(["src/app.ts", "src/note.ts", "src/ui/filter.tsx"]);
  });

  it("keeps where a range starts, to make it longer or shorter", () => {
    expect(paths(clicks()("src/app.ts", "-src/z.ts", "-src/note.ts"))).toEqual(["src/app.ts", "src/note.ts"]);
    expect(paths(clicks()("src/note.ts", "-src/z.ts", "-README.md"))).toEqual(["README.md", "src/app.ts", "src/note.ts"]);
  });

  it("selects the file alone with Shift when nothing was clicked before", () => {
    expect(paths(clicks()("-src/note.ts"))).toEqual(["src/note.ts"]);
    expect(paths(clicks()("-src/note.ts", "-src/ui/filter.tsx"))).toEqual(["src/note.ts", "src/ui/filter.tsx"]);
  });

  it("adds a file with Ctrl, and takes it out again", () => {
    expect(paths(clicks()("+README.md", "+src/z.ts"))).toEqual(["README.md", "src/z.ts"]);
    expect(paths(clicks()("+README.md", "+src/z.ts", "+README.md"))).toEqual(["src/z.ts"]);
    expect(paths(clicks()("+README.md", "+README.md"))).toEqual([]);
  });

  it("starts a range from the file last added, and adds one to the rest with both", () => {
    expect(paths(clicks()("+README.md", "+src/ui/tag.tsx", "-src/z.ts"))).toEqual(["src/ui/tag.tsx", "src/z.ts"]);
    expect(paths(clicks()("+README.md", "+src/ui/tag.tsx", "-+src/z.ts"))).toEqual(["README.md", "src/ui/tag.tsx", "src/z.ts"]);
  });

  it("counts the file whose changes are shown as selected, until others are", () => {
    expect(paths(clicks(list, "README.md")("+src/z.ts"))).toEqual(["README.md", "src/z.ts"]);
    // Opened from elsewhere (with [ or ]), rather than clicked: the range starts from it.
    expect(paths(clicks(list, "src/app.ts")("README.md", "-src/note.ts"))).toEqual(["src/app.ts", "src/note.ts"]);
    // Itself, first: only it.
    expect(paths(clicks(list, "README.md")("+README.md"))).toEqual(["README.md"]);
    // Taken out, it stays out.
    expect(paths(clicks(list, "README.md")("+src/z.ts", "+README.md", "+src/note.ts"))).toEqual(["src/note.ts", "src/z.ts"]);
    // Shown from the other list, or left out by a filter.
    expect(paths(clicks(list, "elsewhere.ts")("+src/z.ts"))).toEqual(["src/z.ts"]);
  });

  it("starts afresh in the other list", () => {
    const unstaged = clicks()("README.md", "-src/note.ts");
    const staged = pickFile(unstaged, "staged", list, "src/z.ts", { toggle: true }, null);
    expect([staged.side, paths(staged)]).toEqual(["staged", ["src/z.ts"]]);
    // Its range doesn't start in the first list.
    expect(paths(pickFile(unstaged, "staged", list, "src/z.ts", { extend: true }, null))).toEqual(["src/z.ts"]);
  });

  it("ignores a row that has gone", () => {
    expect(clicks()("README.md", "+gone.ts").paths).toBeNull();
  });

  it("selects every file in the list", () => {
    expect(paths(pickAll(NO_FILES, "unstaged", list))).toEqual(files.map((each) => each.path).sort());
  });
});

describe("selecting files in a tree", () => {
  const tree = (closed: string[] = []) => placesOf(files, fileTreeRows(files, new Set(closed)));

  it("goes by the tree's order, folders first", () => {
    expect(tree().map((place) => place.key)).toEqual([folderKey("src"), folderKey("src/ui"), "src/ui/filter.tsx", "src/ui/tag.tsx", "src/app.ts", "src/note.ts", "src/z.ts", "README.md"]);
    expect(paths(clicks(tree())("src/ui/tag.tsx", "-src/note.ts"))).toEqual(["src/app.ts", "src/note.ts", "src/ui/tag.tsx"]);
  });

  it("selects everything in a folder with Ctrl, open or closed, and lets it all go again", () => {
    for (const places of [tree(), tree(["src/ui"])]) {
      expect(paths(clicks(places)("+folder:src/ui"))).toEqual(["src/ui/filter.tsx", "src/ui/tag.tsx"]);
      expect(paths(clicks(places)("+folder:src/ui", "+README.md", "+folder:src/ui"))).toEqual(["README.md"]);
    }
    // One of them out: the folder's back in whole.
    expect(paths(clicks(tree())("+folder:src/ui", "+src/ui/tag.tsx", "+folder:src/ui"))).toEqual(["src/ui/filter.tsx", "src/ui/tag.tsx"]);
  });

  it("takes in a closed folder on the way, but not what's past the end in an open one", () => {
    expect(paths(clicks(tree(["src/ui"]))("+folder:src/ui", "-src/app.ts"))).toEqual(["src/app.ts", "src/ui/filter.tsx", "src/ui/tag.tsx"]);
    const more = ["a/one.ts", "b/c/two.ts", "b/three.ts", "b/zed.ts"].map(file);
    const places = placesOf(more, fileTreeRows(more, new Set()));
    expect(paths(clicks(places)("a/one.ts", "-b/three.ts"))).toEqual(["a/one.ts", "b/c/two.ts", "b/three.ts"]);
  });

  it("doesn't mix up a new folder listed whole with a folder in the tree", () => {
    const mixed = [file("build/"), file("src/app.ts")];
    const places = placesOf(mixed, fileTreeRows(mixed, new Set()));
    expect(paths(clicks(places)("+build/", "+src/app.ts"))).toEqual(["build/", "src/app.ts"]);
  });
});

describe("the selection when the files change", () => {
  const picked = clicks()("README.md", "-src/note.ts");

  it("stays while its files are listed", () => {
    expect(stillListed(picked, files)).toBe(picked);
    expect(stillListed(NO_FILES, [])).toBe(NO_FILES);
  });

  it("lets go of the files that left, also once they're back", () => {
    const fewer = stillListed(picked, files.slice(1));
    expect(paths(fewer)).toEqual(["src/app.ts", "src/note.ts"]);
    expect(paths(stillListed(fewer, files))).toEqual(["src/app.ts", "src/note.ts"]);
    expect(stillListed(picked, []).paths).toBeNull();
  });
});

describe("the keys for several files", () => {
  const key = (key: string, code = `Key${key.toUpperCase()}`) => ({ key, code });

  it("stages with S or unstages with U, and discards with R", () => {
    expect(["s", "u", "r", "x"].map((each) => filesModeForKey(key(each), "unstaged"))).toEqual(["move", null, "discard", null]);
    expect(["s", "u", "r", "x"].map((each) => filesModeForKey(key(each), "staged"))).toEqual([null, "move", "discard", null]);
  });

  it("goes by the key's place on a keyboard with other letters", () => {
    expect(filesModeForKey(key("ы", "KeyS"), "unstaged")).toBe("move");
    expect(filesModeForKey(key("Escape", "Escape"), "unstaged")).toBeNull();
  });
});
