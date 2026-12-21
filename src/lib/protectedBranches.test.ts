import { describe, expect, it } from "vitest";
import { describeProtected, protectedName } from "./protectedBranches";
import { refPills } from "./refs";
import type { RefLabel } from "../api";

const NAMES = ["main", "release/0.3"];
const REMOTES = ["origin", "team", "team/fork"];
const of = (kind: string, name: string, local?: boolean) => protectedName({ kind, name, local }, NAMES, REMOTES);

describe("the protected branch a label stands for", () => {
  it("is a local branch on the list, whole names only", () => {
    expect(of("branch", "main", true)).toBe("main");
    expect(of("branch", "release/0.3", true)).toBe("release/0.3");
    expect(of("branch", "0.3", true)).toBeNull();
    expect(of("branch", "main-2", true)).toBeNull();
    expect(of("branch", "Main", true)).toBeNull();
    expect(of("branch", "feature/main", true)).toBeNull();
  });

  it("is a remote's copy too, by the name it has there: in the sidebar (remote) and in the history (not local)", () => {
    expect(of("remote", "origin/main")).toBe("main");
    expect(of("remote", "origin/release/0.3")).toBe("release/0.3");
    expect(of("branch", "origin/main", false)).toBe("main");
    expect(of("remote", "origin/feature/export")).toBeNull();
    // Not its short name: that's another branch.
    expect(of("remote", "origin/0.3")).toBeNull();
  });

  it("goes by the longest remote that fits, when one's name starts another's", () => {
    expect(of("remote", "team/fork/main")).toBe("main");
    expect(of("remote", "team/main")).toBe("main");
    // On `team`, a branch called fork/main isn't there: it's main on `team/fork`.
    expect(protectedName({ kind: "remote", name: "team/fork/main" }, ["fork/main"], REMOTES)).toBeNull();
  });

  it("isn't a branch of a remote that's gone, or a local branch named like a remote's", () => {
    expect(of("remote", "old/main")).toBeNull();
    expect(protectedName({ kind: "remote", name: "origin/main" }, NAMES, [])).toBeNull();
    // `git branch origin/main` makes a local branch of that name, which isn't main.
    expect(of("branch", "origin/main", true)).toBeNull();
  });

  it("is never a tag, a stash or a detached HEAD, whatever it's called", () => {
    for (const kind of ["tag", "stash", "head"]) {
      expect(of(kind, "main", true), kind).toBeNull();
      expect(of(kind, "main", false), kind).toBeNull();
    }
  });

  it("is nothing when no branch is protected", () => {
    expect(protectedName({ kind: "branch", name: "main", local: true }, [], REMOTES)).toBeNull();
  });

  it("works on the history's labels as they're made from a commit's refs", () => {
    const refs = [
      { kind: "branch", name: "main", current: true },
      { kind: "remote", name: "origin/main", current: false },
      { kind: "remote", name: "origin/release/0.3", current: false },
      { kind: "branch", name: "feature/export", current: false },
      { kind: "tag", name: "main", current: false },
    ] as RefLabel[];
    expect(refPills(refs).map((pill) => [pill.kind, pill.name, protectedName(pill, NAMES, REMOTES)])).toEqual([
      ["branch", "main", "main"],
      ["branch", "feature/export", null],
      ["branch", "origin/release/0.3", "release/0.3"],
      ["tag", "main", null],
    ]);
  });
});

describe("what the shield says", () => {
  it("names the branch, and what protection does", () => {
    expect(describeProtected("main")).toBe("main is protected: it can't be deleted, and rewriting it needs its name typed");
  });
});
