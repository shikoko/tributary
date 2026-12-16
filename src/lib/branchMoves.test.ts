import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BranchMove } from "../api";

const branchMove = vi.fn<(repo: string, branch: string, to: string) => Promise<BranchMove>>();
vi.mock("../api", () => ({ branchMove: (repo: string, branch: string, to: string) => branchMove(repo, branch, to) }));

const { asksFirst, checkMove, describeKeep, describeMove, describePush } = await import("./branchMoves");

const move = (change: Partial<BranchMove> = {}): BranchMove => ({ from: "5e6f7a8b9c0d", forward: 0, back: 0, left: 0, push: null, ...change });
const push = { remote: "origin", name: "origin/testing", replaced: 0 };

describe("how far a branch goes, in a menu", () => {
  it("says forward, back, or back then forward", () => {
    expect(describeMove(move({ forward: 2 }))).toEqual({ text: "Forward 2 commits", tone: "quiet" });
    expect(describeMove(move({ forward: 1 }))).toEqual({ text: "Forward 1 commit", tone: "quiet" });
    expect(describeMove(move({ back: 3 }))).toEqual({ text: "Back 3 commits", tone: "quiet" });
    expect(describeMove(move({ back: 1, forward: 2 }))).toEqual({ text: "Back 1 commit, then forward 2", tone: "quiet" });
  });

  it("puts commits that would be on no branch first, as a warning", () => {
    expect(describeMove(move({ back: 2, forward: 1, left: 1 }))).toEqual({ text: "1 commit would be left on no branch", tone: "bad" });
    expect(describeMove(move({ back: 3, left: 3 }))).toEqual({ text: "3 commits would be left on no branch", tone: "bad" });
  });

  it("says when it's there already", () => {
    expect(describeMove(move())).toEqual({ text: "Already here", tone: "quiet" });
  });
});

describe("what pushing it does to the remote branch", () => {
  it("moves it too, or takes commits off it with a force push", () => {
    expect(describePush(push)).toEqual({ text: "origin/testing moves too", tone: "quiet" });
    expect(describePush({ ...push, replaced: 2 })).toEqual({ text: "Takes 2 commits off origin/testing", tone: "bad" });
  });
});

describe("the checked-out branch moved back, keeping the files", () => {
  it("says what comes off it, and that the changes stay", () => {
    expect(describeKeep(move({ back: 1 }), "main").text).toBe("1 commit comes off main. Its changes stay in your files.");
    expect(describeKeep(move({ back: 2 }), "main").text).toBe("2 commits come off main. Their changes stay in your files.");
  });
});

describe("whether a move asks first", () => {
  it("just moves when nothing is left behind", () => {
    expect(asksFirst(move({ forward: 2 }), false, false)).toBe(false);
    expect(asksFirst(move({ back: 2 }), false, false)).toBe(false);
    expect(asksFirst(move({ forward: 2, push }), true, false)).toBe(false);
  });

  it("asks when commits would be on no branch", () => {
    expect(asksFirst(move({ back: 1, left: 1 }), false, false)).toBe(true);
  });

  it("asks when the push takes commits off the remote branch, only when pushing", () => {
    const back = move({ back: 2, push: { ...push, replaced: 2 } });
    expect(asksFirst(back, true, false)).toBe(true);
    expect(asksFirst(back, false, false)).toBe(false);
  });

  it("always asks for a protected branch", () => {
    expect(asksFirst(move({ forward: 1 }), false, true)).toBe(true);
  });
});

describe("asking git what a move does", () => {
  beforeEach(() => {
    branchMove.mockReset();
    vi.useRealTimers();
  });

  it("asks once for the same move while nothing changed", async () => {
    branchMove.mockResolvedValue(move({ forward: 1 }));
    const first = await checkMove("/work/notebook", "testing", "a1b2c3d", "x:y");
    const again = await checkMove("/work/notebook", "testing", "a1b2c3d", "x:y");
    expect(again).toBe(first);
    expect(branchMove).toHaveBeenCalledTimes(1);
    expect(branchMove).toHaveBeenCalledWith("/work/notebook", "testing", "a1b2c3d");
  });

  it("asks again once the branches moved, or for another commit", async () => {
    branchMove.mockResolvedValue(move({ forward: 1 }));
    await checkMove("/work/studio", "testing", "a1b2c3d", "x:y");
    await checkMove("/work/studio", "testing", "a1b2c3d", "z:y");
    await checkMove("/work/studio", "testing", "0a0b0c0", "z:y");
    expect(branchMove).toHaveBeenCalledTimes(3);
  });

  it("asks again after a while", async () => {
    vi.useFakeTimers();
    branchMove.mockResolvedValue(move({ forward: 1 }));
    await checkMove("/work/later", "testing", "a1b2c3d", "x:y");
    vi.advanceTimersByTime(31_000);
    await checkMove("/work/later", "testing", "a1b2c3d", "x:y");
    expect(branchMove).toHaveBeenCalledTimes(2);
  });

  it("doesn't keep a failure", async () => {
    branchMove.mockRejectedValueOnce(new Error("not a commit")).mockResolvedValue(move({ back: 1 }));
    await expect(checkMove("/work/failing", "testing", "a1b2c3d", "x:y")).rejects.toThrow("not a commit");
    await expect(checkMove("/work/failing", "testing", "a1b2c3d", "x:y")).resolves.toEqual(move({ back: 1 }));
  });
});
