import { describe, expect, it } from "vitest";
import type { FileChange } from "../api";
import { conflict, mergeStatus } from "../test/conflicts";
import { afterConflict, commitTargets, findTarget, highlightedFirst, isShown, nextConflict, worktreeTargets } from "./diffTargets";

const file = (path: string, status: FileChange["status"] = "modified"): FileChange => ({ path, status, oldPath: null }) as FileChange;

describe("worktreeTargets", () => {
  it("lists conflicts, then staged, then the other changes, without whole folders", () => {
    const targets = worktreeTargets({
      staged: [file("a.txt")],
      unstaged: [file("b.txt"), file("c.txt", "conflicted"), file("new/", "untracked"), file("d.png", "untracked")],
      conflicts: [conflict("c.txt", { conflicts: 2 })],
    });
    expect(targets.map((target) => [target.file.path, target.source.kind, target.label])).toEqual([
      ["c.txt", "unstaged", "Conflicted"],
      ["a.txt", "staged", "Staged"],
      ["b.txt", "unstaged", "Not staged"],
      ["d.png", "unstaged", "New, not staged"],
    ]);
    // What's wrong in a conflicted file comes with it.
    expect(targets.map((target) => target.conflict?.conflicts)).toEqual([2, undefined, undefined, undefined]);
  });
});

describe("findTarget", () => {
  const targets = worktreeTargets({ staged: [file("a.txt")], unstaged: [file("b.txt")], conflicts: [] });

  it("finds the file shown from the same side", () => {
    expect(findTarget(targets, { kind: "unstaged" }, "b.txt")).toBe(1);
  });

  it("follows a file that was just staged or unstaged", () => {
    expect(findTarget(targets, { kind: "unstaged" }, "a.txt")).toBe(0);
  });

  it("gives -1 once the file isn't changed", () => {
    expect(findTarget(targets, { kind: "staged" }, "gone.txt")).toBe(-1);
  });
});

describe("the next file to fix", () => {
  const left = ["a.ts", "c.ts", "e.ts"].map((path) => conflict(path, { conflicts: 1 }));
  const fixed = conflict("b.ts", { fixed: "theirs" });
  const path = (next: ReturnType<typeof afterConflict>) => (typeof next === "string" ? next : (next?.file.path ?? null));

  it("is the one after it in the list, and then from the top", () => {
    const targets = worktreeTargets(mergeStatus([...left, fixed], ["d.ts"]));
    expect(["a.ts", "b.ts", "c.ts", "e.ts"].map((from) => path(nextConflict(targets, from)))).toEqual(["c.ts", "c.ts", "e.ts", "a.ts"]);
    expect(nextConflict(worktreeTargets(mergeStatus([left[0], fixed])), "a.ts")).toBeNull();
  });

  it("is shown once the file is fixed, and not before", () => {
    expect(afterConflict(mergeStatus([...left, fixed]), true, "a.ts")).toBeNull();
    expect(path(afterConflict(mergeStatus([...left, fixed]), true, "b.ts"))).toBe("c.ts");
    // Even when fixing it left nothing changed in it.
    expect(path(afterConflict(mergeStatus([...left, conflict("b.ts", { fixed: "mine" })]), true, "b.ts"))).toBe("c.ts");
  });

  it("says when that was the last one, while the merge is still going on", () => {
    expect(afterConflict(mergeStatus([fixed]), true, "b.ts")).toBe("allFixed");
    expect(afterConflict(mergeStatus([fixed]), false, "b.ts")).toBeNull();
    // Aborted: there's nothing left of it.
    expect(afterConflict(mergeStatus([]), true, "b.ts")).toBeNull();
    expect(afterConflict(null, true, "b.ts")).toBeNull();
  });
});

describe("isShown", () => {
  it("tells two versions of a conflicted file apart", () => {
    const shown = { source: { kind: "conflict", from: "mine", to: "theirs" } as const, path: "a.png" };
    expect(isShown(shown, { kind: "conflict", from: "mine", to: "theirs" }, "a.png")).toBe(true);
    expect(isShown(shown, { kind: "conflict", from: "base", to: "theirs" }, "a.png")).toBe(false);
    expect(isShown(shown, { kind: "unstaged" }, "a.png")).toBe(false);
  });
});

describe("commitTargets", () => {
  it("labels files by their commit", () => {
    const [target] = commitTargets("1a2b3c4d5e6f", [file("x.ts")]);
    expect(target.label).toBe("In 1a2b3c4");
    expect(isShown({ source: { kind: "commit", id: "1a2b3c4d5e6f" }, path: "x.ts" }, target.source, "x.ts")).toBe(true);
    expect(isShown({ source: { kind: "commit", id: "other" }, path: "x.ts" }, target.source, "x.ts")).toBe(false);
  });

  it("puts highlighted files first", () => {
    const files = [file("a"), file("b"), file("c")];
    expect(highlightedFirst(files, (path) => path === "c").map((f) => f.path)).toEqual(["c", "a", "b"]);
  });
});
