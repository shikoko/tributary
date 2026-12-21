import { describe, expect, it } from "vitest";
import type { ConflictedFile } from "../api";
import { conflict, mergeStatus } from "../test/conflicts";
import { conflictRows, countConflicts, describeConflict, isKeptOrDeleted, sharedNames, sideHasIt } from "./conflictedFiles";

describe("conflictRows", () => {
  it("lists the files to fix first, then the fixed ones, each with its change", () => {
    const rows = conflictRows(mergeStatus([conflict("a.png", { fixed: "theirs" }), conflict("b.ts"), conflict("c.ts", { fixed: "mine" }), conflict("d.ts")], ["new.ts"]));
    expect(rows.map((row) => [row.file.path, row.file.status, row.changed])).toEqual([
      ["b.ts", "conflicted", true],
      ["d.ts", "conflicted", true],
      ["a.png", "modified", true],
      // Fixed by keeping mine: as it was, so there's nothing to show.
      ["c.ts", "modified", false],
    ]);
  });

  it("is empty without a merge", () => {
    expect(conflictRows(null)).toEqual([]);
    expect(conflictRows(mergeStatus([], ["new.ts"]))).toEqual([]);
  });
});

describe("countConflicts", () => {
  it("counts the files, and the ones still to fix", () => {
    expect(countConflicts(mergeStatus([conflict("a"), conflict("b", { fixed: "edited" }), conflict("c")]))).toEqual({ total: 3, left: 2 });
    expect(countConflicts(null)).toEqual({ total: 0, left: 0 });
  });
});

describe("describeConflict", () => {
  const cases: [Partial<ConflictedFile>, string][] = [
    [{ conflicts: 1 }, "1 conflict"],
    [{ conflicts: 3 }, "3 conflicts"],
    [{ conflicts: 0 }, "No conflicts left"],
    [{ conflicts: null }, "Both changed it"],
    [{ kind: "mineDeleted" }, "You deleted it"],
    [{ kind: "theirsDeleted" }, "They deleted it"],
    [{ kind: "bothDeleted" }, "Both deleted it"],
    [{ kind: "onlyMine" }, "Only you have it"],
    [{ kind: "onlyTheirs" }, "Only they have it"],
    [{ fixed: "mine" }, "Kept mine"],
    [{ fixed: "theirs" }, "Took theirs"],
    [{ fixed: "edited" }, "Fixed"],
    [{ kind: "theirsDeleted", fixed: "mine" }, "Kept the file"],
    [{ kind: "mineDeleted", fixed: "theirs" }, "Kept the file"],
    [{ kind: "theirsDeleted", fixed: "edited" }, "Kept the file"],
    [{ kind: "theirsDeleted", fixed: "deleted" }, "Deleted it"],
  ];
  it.each(cases)("%o is “%s”", (more, words) => {
    expect(describeConflict(conflict("a.ts", more))).toBe(words);
  });
});

describe("a file a side deleted", () => {
  it("is kept or deleted, not merged", () => {
    expect(isKeptOrDeleted(conflict("a"))).toBe(false);
    for (const kind of ["mineDeleted", "theirsDeleted", "bothDeleted", "onlyMine", "onlyTheirs"] as const) expect(isKeptOrDeleted(conflict("a", { kind })), kind).toBe(true);
  });

  it("is still there on the side that changed it", () => {
    const has = (kind: ConflictedFile["kind"]) => [sideHasIt(conflict("a", { kind }), "mine"), sideHasIt(conflict("a", { kind }), "theirs")];
    expect(has("theirsDeleted")).toEqual([true, false]);
    expect(has("mineDeleted")).toEqual([false, true]);
    expect(has("onlyMine")).toEqual([true, false]);
    expect(has("onlyTheirs")).toEqual([false, true]);
    expect(has("bothDeleted")).toEqual([false, false]);
    expect(has("bothChanged")).toEqual([true, true]);
  });
});

describe("sharedNames", () => {
  it("finds the names that need their folders", () => {
    expect([...sharedNames(["a/index.ts", "b/index.ts", "b/store.ts", "readme.md"])]).toEqual(["index.ts"]);
  });
});
