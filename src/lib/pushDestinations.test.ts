import { describe, expect, it } from "vitest";
import type { CommitRow, RefLabel, RepoSnapshot } from "../api";
import { copyWords, destinationWords, pushDestinations, upstreamOf, usualRemote } from "./pushDestinations";

function row(id: string, parents: string[], refs: Partial<RefLabel>[] = []): CommitRow {
  return { id, kind: "commit", parents, refs: refs.map((ref) => ({ current: false, ...ref })) } as unknown as CommitRow;
}

/**
 * d (feature, 1 ahead of origin) ← c (origin/feature, gitlab/feature) ← b (fork/feature, behind) ← a (main).
 * `other` is a branch apart from fork's copy of it: one commit each.
 */
function snapshot(more: Partial<RepoSnapshot> = {}): RepoSnapshot {
  return {
    commits: [
      row("e", ["d"]),
      row("d", ["c"], [{ name: "feature", kind: "branch", upstream: "origin/feature", current: true }]),
      row("x", ["b"], [{ name: "fork/other", kind: "remote" }]),
      row("y", ["b"], [{ name: "other", kind: "branch", upstream: "fork/other" }]),
      row("c", ["b"], [
        { name: "origin/feature", kind: "remote" },
        { name: "gitlab/feature", kind: "remote" },
      ]),
      row("b", ["a"], [{ name: "fork/feature", kind: "remote" }]),
      row("a", [], [{ name: "main", kind: "branch" }]),
    ],
    unlisted: [],
    hiddenRefs: [],
    remotes: ["fork", "gitlab", "origin"],
    pushRemotes: {},
    ...more,
  } as unknown as RepoSnapshot;
}

const byId = (snap: RepoSnapshot) => new Map(snap.commits.map((commit) => [commit.id, commit]));

describe("usualRemote", () => {
  it("is the remote the branch pulls from", () => {
    expect(upstreamOf(snapshot(), "feature")).toBe("origin/feature");
    expect(usualRemote(snapshot(), "feature")).toBe("origin");
    expect(usualRemote(snapshot(), "other")).toBe("fork");
  });

  it("is the one set for it, when it pushes elsewhere", () => {
    expect(usualRemote(snapshot({ pushRemotes: { feature: "gitlab" } }), "feature")).toBe("gitlab");
  });

  it("is origin, or the only remote, for a branch never pushed, and unknown among several others", () => {
    expect(usualRemote(snapshot(), "main")).toBe("origin");
    expect(usualRemote(snapshot({ remotes: ["gitlab"] }), "main")).toBe("gitlab");
    expect(usualRemote(snapshot({ remotes: ["fork", "gitlab"] }), "main")).toBeNull();
  });

  it("reads a hidden branch's upstream from what's kept of it", () => {
    const hidden = snapshot({ hiddenRefs: [{ name: "old", kind: "branch", commit: "a", upstream: "gitlab/old" }] });
    expect(usualRemote(hidden, "old")).toBe("gitlab");
  });
});

describe("pushDestinations", () => {
  it("lists every remote, the usual one first, with what each has of the branch", () => {
    const snap = snapshot();
    expect(pushDestinations(snap, byId(snap), "feature", "d")).toEqual([
      { remote: "origin", usual: true, copy: { kind: "apart", ahead: 1, behind: 0 } },
      { remote: "fork", usual: false, copy: { kind: "apart", ahead: 2, behind: 0 } },
      { remote: "gitlab", usual: false, copy: { kind: "apart", ahead: 1, behind: 0 } },
    ]);
  });

  it("says when a remote doesn't have it, has it all, or has others", () => {
    const snap = snapshot();
    const [fork, gitlab, origin] = pushDestinations(snap, byId(snap), "other", "y");
    expect(fork).toEqual({ remote: "fork", usual: true, copy: { kind: "apart", ahead: 1, behind: 1 } });
    expect(gitlab.copy).toEqual({ kind: "missing" });
    expect(origin.copy).toEqual({ kind: "missing" });
    const [atOrigin] = pushDestinations(snap, byId(snap), "feature", "c");
    expect(atOrigin.copy).toEqual({ kind: "same" });
  });

  it("compares with the branch it tracks there, when that has another name", () => {
    const snap = snapshot({
      commits: [
        row("d", ["c"], [{ name: "work", kind: "branch", upstream: "origin/feature", current: true }]),
        row("c", [], [{ name: "origin/feature", kind: "remote" }]),
      ],
    });
    const [origin, fork] = pushDestinations(snap, byId(snap), "work", "d");
    expect(origin.copy).toEqual({ kind: "apart", ahead: 1, behind: 0 });
    expect(fork.copy).toEqual({ kind: "missing" });
  });

  it("can't tell what a remote has when its commit isn't loaded", () => {
    const snap = snapshot({ hiddenRefs: [{ name: "gitlab/feature", kind: "remote", commit: "zzz" }], commits: [row("d", [], [{ name: "feature", kind: "branch" }])] });
    const gitlab = pushDestinations(snap, byId(snap), "feature", "d").find((destination) => destination.remote === "gitlab");
    expect(gitlab?.copy).toEqual({ kind: "unknown" });
  });
});

describe("copyWords", () => {
  it("says it in a few words", () => {
    expect(copyWords({ kind: "missing" })).toBe("Doesn't have it yet");
    expect(copyWords({ kind: "same" })).toBe("Already has it");
    expect(copyWords({ kind: "apart", ahead: 1, behind: 0 })).toBe("1 commit to push");
    expect(copyWords({ kind: "apart", ahead: 3, behind: 0 })).toBe("3 commits to push");
    expect(copyWords({ kind: "apart", ahead: 0, behind: 2 })).toBe("Already has it, with newer commits");
    expect(copyWords({ kind: "apart", ahead: 1, behind: 2 })).toBe("Has commits you don't have yet");
    expect(copyWords({ kind: "unknown" })).toBeNull();
  });

  it("names the usual one", () => {
    expect(destinationWords({ remote: "origin", usual: true, copy: { kind: "apart", ahead: 1, behind: 0 } })).toBe("Where it usually goes · 1 commit to push");
    expect(destinationWords({ remote: "origin", usual: true, copy: { kind: "unknown" } })).toBe("Where it usually goes");
    expect(destinationWords({ remote: "fork", usual: false, copy: { kind: "missing" } })).toBe("Doesn't have it yet");
  });
});
