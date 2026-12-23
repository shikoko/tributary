import { describe, expect, it } from "vitest";
import type { PruneInfo, PullRequest } from "../api";
import { candidate, copy, listing, request, unmerged } from "../test/prune";
import { column, deleteLabel, factsOf, isSafe, keptNames, rowsOf, ticksAfterHeading, ticksFor, tipsOf, warningsFor, type PruneRow } from "./prune";

const row = (places: Parameters<typeof candidate>[1], open?: PullRequest, name = "feature/tags"): PruneRow => ({ candidate: candidate(name, places), request: open });
const said = (some: PruneRow, info: Partial<PruneInfo> = {}) => factsOf(some, listing([], info)).map((fact) => `${fact.tone}: ${fact.text}`);

describe("the branches never listed", () => {
  it("are the protected ones, and those pinned in either place", () => {
    const pins = ["refs/heads/feature/a", "refs/remotes/origin/feature/b", "refs/remotes/team/fork/feature/c", "refs/tags/v1"];
    expect(keptNames(["main", "feature/a"], pins, ["origin", "team/fork"])).toEqual(["main", "feature/a", "feature/b", "feature/c"]);
  });

  it("are left out of the list, and those to check first come after the others", () => {
    const info = listing([
      candidate("squashed", { here: unmerged(2), gone: true }),
      candidate("kept", { here: copy() }),
      candidate("merged", { here: copy() }),
      candidate("open", { here: copy(), there: copy() }),
      candidate("only-there", { there: copy() }),
    ]);
    const rows = rowsOf(info, ["kept"], (name) => (name === "open" ? request("open") : undefined));
    expect(rows.map(({ candidate }) => candidate.name)).toEqual(["merged", "only-there", "squashed", "open"]);
    expect(rows[3].request?.number).toBe(31);
  });

  it("only go with a pull request when the remote has the branch", () => {
    const info = listing([candidate("feature/a", { here: copy() })]);
    expect(rowsOf(info, [], () => request("feature/a"))[0].request).toBeUndefined();
  });
});

describe("what's safe to delete", () => {
  it("is what's merged, here", () => {
    expect(isSafe(row({ here: copy({ mine: false, atTip: true }) }), "here")).toBe(true);
    expect(isSafe(row({ here: unmerged(1) }), "here")).toBe(false);
    expect(isSafe(row({ there: copy() }), "here")).toBe(false);
  });

  it("on the remote, is only yours, with nothing still open, and not one that may have just been made", () => {
    expect(isSafe(row({ there: copy() }), "there")).toBe(true);
    expect(isSafe(row({ here: copy() }), "there")).toBe(false);
    expect(isSafe(row({ there: unmerged(1) }), "there")).toBe(false);
    expect(isSafe(row({ there: copy({ mine: false }) }), "there")).toBe(false);
    expect(isSafe(row({ there: copy({ atTip: true }) }), "there")).toBe(false);
    expect(isSafe(row({ there: copy() }, request("feature/tags")), "there")).toBe(false);
  });
});

describe("what's said about a branch", () => {
  it("is nothing when it's merged and yours", () => {
    expect(said(row({ here: copy(), there: copy() }))).toEqual([]);
    expect(said(row({ here: copy(), gone: true }))).toEqual([]);
  });

  it("is what makes deleting it from the remote other people's business", () => {
    const open = request("feature/tags", 31);
    expect(said(row({ there: copy({ mine: false, author: "Lena Fischer" }) }, open))).toEqual(["warning: #31 is still open", "warning: last commit by Lena Fischer"]);
    expect(said(row({ there: copy() }, { ...open, forge: "gitlab" }))).toEqual(["warning: !31 is still open"]);
    // Here, it's only your copy of it.
    expect(said(row({ here: copy({ mine: false, author: "Lena Fischer" }) }))).toEqual([]);
  });

  it("is how many commits would go with it", () => {
    expect(said(row({ here: unmerged(1), gone: true }))).toEqual(["unmerged: 1 commit not in main"]);
    expect(said(row({ there: unmerged(3) }), { into: "develop" })).toEqual(["unmerged: 3 commits not in develop"]);
    // The same commits in both places are said once.
    expect(said(row({ here: unmerged(2), there: unmerged(2) }))).toEqual(["unmerged: 2 commits not in main"]);
  });

  it("is what the remote's copy has that yours doesn't", () => {
    expect(said(row({ here: copy(), there: unmerged(1, { id: "b2" }) }))).toEqual(["unmerged: 1 commit on origin not in main"]);
    expect(said(row({ here: unmerged(2), there: unmerged(4, { id: "b2" }) }))).toEqual(["unmerged: 2 commits not in main", "unmerged: 4 commits on origin not in main"]);
  });

  it("is that the merge isn't pushed yet, unless the remote can't have it", () => {
    const waiting = row({ here: copy(), there: unmerged(1) });
    expect(said(waiting)).toEqual(["warning: not in origin/main yet"]);
    expect(said(waiting, { shared: false })).toEqual([]);
  });

  it("is how long it's gone without commits, only when that's so in both places", () => {
    const old = { idle: true, time: Math.floor(Date.now() / 1000) - 250 * 86_400 };
    expect(said(row({ here: unmerged(1, old) }))).toEqual(["unmerged: 1 commit not in main", "fact: no commits for 8 months"]);
    expect(said(row({ here: copy(old), there: unmerged(1, { id: "b2" }) }))).toEqual(["unmerged: 1 commit on origin not in main"]);
  });

  it("is that it's at the same commit, on the remote", () => {
    expect(said(row({ there: copy({ atTip: true }) }))).toEqual(["fact: same commit as main"]);
    expect(said(row({ here: copy({ atTip: true }) }))).toEqual([]);
  });
});

describe("what's ticked", () => {
  const both = candidate("both", { here: copy(), there: copy() });
  const there = candidate("there", { there: copy() });
  const squashed = candidate("squashed", { here: unmerged(2), gone: true });
  const ticked = (ticks: Set<string>) => [...ticks].sort();

  it("at first is every merged branch here, and none on the remote", () => {
    expect(ticked(ticksFor([both, there, squashed], new Set(), new Set()))).toEqual(["here:both"]);
  });

  it("stays as it was for those listed already", () => {
    const listed = new Set(["both", "there", "squashed"]);
    expect(ticked(ticksFor([both, there, squashed], listed, new Set(["there:there", "here:squashed"])))).toEqual(["here:squashed", "there:there"]);
    // One that's no longer listed isn't deleted either, and a new one is ticked.
    const more = candidate("old", { here: copy() });
    expect(ticked(ticksFor([there, more], listed, new Set(["here:both", "there:there"])))).toEqual(["here:old", "there:there"]);
  });

  const rows = rowsOf(listing([both, there, squashed, candidate("sams", { there: copy({ mine: false }) })]), [], () => undefined);

  it("by a heading is all the safe ones in its column, then none of the column's", () => {
    expect(column(rows, "there")).toEqual({ all: ["there:both", "there:there", "there:sams"], safe: ["there:both", "there:there"] });
    const some = ticksAfterHeading(rows, "there", new Set(["here:both", "there:sams"]));
    expect(ticked(some)).toEqual(["here:both", "there:both", "there:sams", "there:there"]);
    expect(ticked(ticksAfterHeading(rows, "there", some))).toEqual(["here:both"]);
    expect(ticked(ticksAfterHeading(rows, "here", new Set()))).toEqual(["here:both"]);
  });

  it("by a heading with nothing safe is only taken off", () => {
    const risky = rowsOf(listing([squashed]), [], () => undefined);
    expect(ticked(ticksAfterHeading(risky, "here", new Set()))).toEqual([]);
    expect(ticked(ticksAfterHeading(risky, "here", new Set(["here:squashed"])))).toEqual([]);
  });

  it("is deleted with what it takes to put it back, and said on the button", () => {
    const tips = tipsOf(rows, new Set(["here:both", "there:both", "there:there"]), "origin");
    expect(tips).toEqual([
      { name: "both", id: "a1", remote: "origin", merge: "refs/heads/both" },
      { name: "both", id: "a1", onRemote: "origin" },
      { name: "there", id: "a1", onRemote: "origin" },
    ]);
    expect(deleteLabel(tips, "origin")).toBe("Delete 1 here and 2 from origin");
    expect(deleteLabel(tips.slice(0, 1), "origin")).toBe("Delete 1 branch");
    expect(deleteLabel(tips.slice(2), "origin")).toBe("Delete 1 branch from origin");
    expect(deleteLabel(tips.slice(1), "origin")).toBe("Delete 2 branches from origin");
    expect(deleteLabel([], "origin")).toBe("Delete 0 branches");
  });
});

describe("the warnings under the list", () => {
  const info = listing([]);
  const rows = [
    row({ here: unmerged(2), gone: true }, undefined, "squashed"),
    row({ here: copy(), there: unmerged(1) }, undefined, "not-pushed"),
    row({ here: copy(), there: unmerged(1, { id: "b2" }) }, undefined, "more-there"),
    row({ here: copy(), there: copy() }, request("open", 31), "open"),
    row({ there: copy() }, request("also-open", 40), "also-open"),
  ];
  const warned = (...ticks: string[]) => warningsFor(rows, new Set(ticks), info);

  it("are only about what's ticked, where it's ticked", () => {
    expect(warned()).toEqual([]);
    expect(warned("here:open", "here:more-there", "here:not-pushed", "there:not-pushed")).toEqual([]);
  });

  it("name the branches with commits that aren't merged", () => {
    expect(warned("here:squashed")).toEqual(["squashed has commits that aren't in main. If it was squash-merged, that's expected. Otherwise, check them before deleting it."]);
    expect(warned("here:squashed", "there:more-there")[0]).toMatch(/^squashed, more-there have commits that aren't in main\. If they were squash-merged/);
  });

  it("say what happens to open pull requests, which Undo doesn't reopen", () => {
    expect(warned("there:open")).toEqual([
      "#31 is still open, and deleting open from origin can close it. Undo brings the branch back, but you'd have to reopen #31 yourself.",
    ]);
    expect(warned("there:open", "there:also-open")).toEqual([
      "#31, #40 are still open, and deleting their branches from origin can close them. Undo brings the branches back, but you'd have to reopen #31, #40 yourself.",
    ]);
  });
});
