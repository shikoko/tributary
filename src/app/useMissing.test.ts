import { describe, expect, it } from "vitest";
import type { RepoSnapshot } from "../api";
import { branchTips } from "./useMissing";

const row = (id: string, refs: [string, string][]) => ({ kind: "commit", id, refs: refs.map(([name, kind]) => ({ name, kind, current: false })) });

const snapshot = (commits: ReturnType<typeof row>[], unlisted: ReturnType<typeof row>[] = [], headCommit = "c3") => ({ commits, unlisted, headCommit }) as unknown as RepoSnapshot;

describe("branchTips", () => {
  const listed = [row("c3", [["stable", "branch"]]), row("c2", [["v1.0", "tag"], ["origin/stable", "remote"]]), row("c1", [["master", "branch"]])];

  it("changes when a branch or remote branch moves, or HEAD does", () => {
    const before = branchTips(snapshot(listed));
    expect(branchTips(snapshot([row("c4", [["stable", "branch"]]), ...listed.slice(1)]))).not.toBe(before);
    expect(branchTips(snapshot([listed[0], row("c2", [["v1.0", "tag"]]), row("c1", [["master", "branch"], ["origin/stable", "remote"]])]))).not.toBe(before);
    expect(branchTips(snapshot(listed, [], "c2"))).not.toBe(before);
  });

  it("counts the tips of branches that aren't listed (only some commits shown)", () => {
    const shown = [row("m2", []), row("m1", [])];
    const before = branchTips(snapshot(shown, [row("c3", [["stable", "branch"]]), row("c9", [["master", "branch"]])]));
    expect(branchTips(snapshot(shown, [row("c4", [["stable", "branch"]]), row("c9", [["master", "branch"]])]))).not.toBe(before);
  });

  it("stays the same when only the commits listed or tags change", () => {
    const before = branchTips(snapshot(listed));
    expect(branchTips(snapshot([listed[2], listed[0], row("c2", [["origin/stable", "remote"]])]))).toBe(before);
    expect(branchTips(snapshot([row("new", []), ...listed]))).toBe(before);
  });

  it("is empty without a repository", () => {
    expect(branchTips(null)).toBe("");
  });
});
