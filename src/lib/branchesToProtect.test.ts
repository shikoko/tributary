import { describe, expect, it } from "vitest";
import type { CommitRow, HiddenRef, RefLabel } from "../api";
import { branchesToProtect, protectedRows, repositoryBranches, type RepositoryBranches } from "./branchesToProtect";

const label = (kind: RefLabel["kind"], name: string, current = false): RefLabel => ({ kind, name, current });
const commit = (id: string, refs: RefLabel[]) => ({ id, summary: id, refs }) as unknown as CommitRow;
const hidden = (kind: HiddenRef["kind"], name: string): HiddenRef => ({ kind, name, commit: "9" });

/** A repository on main, with what a test changes. */
const snapshot = (more: Partial<Parameters<typeof repositoryBranches>[0]> = {}) => ({
  commits: [commit("1", [label("branch", "main", true), label("remote", "origin/main")]), commit("2", [label("branch", "feature/tour"), label("tag", "v1.0")])],
  unlisted: [],
  hiddenRefs: [],
  truncated: false,
  firstParent: false,
  headBranch: "main",
  ...more,
});
const branches = (names: string[], more: Partial<RepositoryBranches> = {}): RepositoryBranches => ({ names, current: "main", complete: true, ...more });

describe("the branches a repository has", () => {
  it("are its local branches, the checked-out one first, and not its tags", () => {
    expect(repositoryBranches(snapshot())).toEqual({ names: ["main", "feature/tour"], current: "main", complete: true });
  });

  it("count a branch and its copies on remotes once, and end with the ones only on a remote", () => {
    const commits = [commit("1", [label("remote", "origin/updates"), label("remote", "fork/updates"), label("remote", "origin/HEAD"), label("branch", "main", true), label("remote", "origin/main")])];
    expect(repositoryBranches(snapshot({ commits })).names).toEqual(["main", "updates"]);
  });

  it("have the hidden ones, and those a filtered list leaves out", () => {
    const found = repositoryBranches(snapshot({ hiddenRefs: [hidden("branch", "old"), hidden("remote", "origin/release/1.0"), hidden("tag", "v0.1")], unlisted: [commit("3", [label("branch", "elsewhere")])] }));
    expect(found.names).toEqual(["main", "elsewhere", "feature/tour", "old", "release/1.0"]);
    expect(found.complete).toBe(true);
  });

  it("aren't all known when some of the history isn't loaded", () => {
    expect(repositoryBranches(snapshot({ truncated: true })).complete).toBe(false);
    expect(repositoryBranches(snapshot({ firstParent: true })).complete).toBe(false);
  });

  it("have no checked-out one on a detached HEAD", () => {
    expect(repositoryBranches(snapshot({ headBranch: null })).current).toBeNull();
  });
});

describe("the protected branches", () => {
  it("start with the checked-out one, go by name, and end with the ones that aren't there", () => {
    const rows = protectedRows(["master", "updates", "develop", "main", "release/10", "release/9"], branches(["main", "develop", "updates", "release/9", "release/10"]));
    expect(rows.map((row) => row.name)).toEqual(["main", "develop", "release/9", "release/10", "updates", "master"]);
    expect(rows.filter((row) => row.current).map((row) => row.name)).toEqual(["main"]);
    expect(rows.filter((row) => row.missing).map((row) => row.name)).toEqual(["master"]);
  });

  it("aren't said to be missing when not every branch was read", () => {
    expect(protectedRows(["release/1.0"], branches(["main"], { complete: false }))).toEqual([{ name: "release/1.0", current: false, missing: false }]);
  });

  it("have the checked-out branch before its first commit, when nothing has a label yet", () => {
    expect(protectedRows(["main"], branches([]))).toEqual([{ name: "main", current: true, missing: false }]);
  });

  it("are listed once each, whatever was saved", () => {
    expect(protectedRows(["main", "main"], branches(["main"]))).toHaveLength(1);
    expect(protectedRows([], branches(["main"]))).toEqual([]);
  });

  it("leave what was saved in its order", () => {
    const names = ["updates", "develop"];
    protectedRows(names, branches(["develop", "updates"]));
    expect(names).toEqual(["updates", "develop"]);
  });
});

describe("the branches to protect", () => {
  const all = branches(["main", "feature/Tour", "feature/export"]);

  it("are the ones that aren't yet, all of them until something is typed", () => {
    expect(branchesToProtect("", ["main"], all)).toEqual({ found: ["feature/Tour", "feature/export"], typed: null });
    expect(branchesToProtect("  ", ["main"], all)).toEqual({ found: ["feature/Tour", "feature/export"], typed: null });
  });

  it("are found by any part of their name, in capitals or not, with what was typed as a name of its own", () => {
    expect(branchesToProtect("tour", ["main"], all)).toEqual({ found: ["feature/Tour"], typed: "tour" });
    expect(branchesToProtect(" release/2.0 ", ["main"], all)).toEqual({ found: [], typed: "release/2.0" });
  });

  it("don't offer a name twice, nor one that's protected", () => {
    expect(branchesToProtect("feature/export", ["main"], all)).toEqual({ found: ["feature/export"], typed: null });
    expect(branchesToProtect("main", ["main"], all)).toEqual({ found: [], typed: null });
  });
});
