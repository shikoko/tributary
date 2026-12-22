import { describe, expect, it } from "vitest";
import {
  chosenLines,
  conflictsIn,
  hasBothSides,
  isBoth,
  parseConflicts,
  resolveConflict,
  resolvedText,
  swapOrder,
  takeBoth,
  toggleLine,
  type Choice,
  type Conflict,
} from "./conflicts";

const MERGED = `top
<<<<<<< HEAD
mine
=======
theirs
>>>>>>> feature
middle
<<<<<<< HEAD
a
||||||| base
original
=======
b
>>>>>>> feature
bottom
`;

const MINE: Choice = { kind: "side", side: "mine" };
const THEIRS: Choice = { kind: "side", side: "theirs" };
const conflict = (mine: string, theirs: string): Conflict => ({ kind: "conflict", mine, theirs, base: null });

describe("reading a file's conflicts", () => {
  it("finds the conflicts and what's around them", () => {
    const segments = parseConflicts(MERGED)!;
    expect(segments.map((segment) => segment.kind)).toEqual(["text", "conflict", "text", "conflict", "text"]);
    expect(conflictsIn(segments)).toEqual([conflict("mine\n", "theirs\n"), { ...conflict("a\n", "b\n"), base: "original\n" }]);
  });

  it("knows which side is yours while rebasing, when git writes theirs first", () => {
    const text = "<<<<<<< 1a2b3c4 (Version 3)\non main\n=======\non your branch\n>>>>>>> 5d6e7f8 (Version 4)\n";
    const segments = parseConflicts(text, true)!;
    expect(conflictsIn(segments)).toEqual([conflict("on your branch\n", "on main\n")]);
    expect(resolvedText(segments, [MINE])).toBe("on your branch\n");
  });

  it("gives up on markers that don't add up", () => {
    expect(parseConflicts("<<<<<<< HEAD\nmine\n")).toBeNull();
    expect(parseConflicts("=======\n")).toBeNull();
    expect(parseConflicts("<<<<<<< HEAD\n<<<<<<< HEAD\n")).toBeNull();
    // Seven equals signs inside a line aren't a marker.
    expect(parseConflicts("a ======= b\n")).toEqual([{ kind: "text", text: "a ======= b\n" }]);
  });
});

describe("putting the file back together", () => {
  it("does it from the choices, once every conflict has one", () => {
    const segments = parseConflicts(MERGED)!;
    const both = takeBoth(conflictsIn(segments)[1]);
    expect(resolvedText(segments, [MINE])).toBeNull();
    expect(resolvedText(segments, [THEIRS, both])).toBe("top\ntheirs\nmiddle\na\nb\nbottom\n");
    expect(resolvedText(segments, [{ kind: "text", text: "written\n" }, swapOrder(both)])).toBe("top\nwritten\nmiddle\nb\na\nbottom\n");
  });

  it("keeps Windows line endings", () => {
    const segments = parseConflicts("x\r\n<<<<<<< HEAD\r\nmine\r\n=======\r\ntheirs\r\n>>>>>>> other\r\ny\r\n")!;
    expect(resolvedText(segments, [takeBoth(conflictsIn(segments)[0])])).toBe("x\r\nmine\r\ntheirs\r\ny\r\n");
  });

  it("puts the two sides on lines of their own when the file has no line ending at its end", () => {
    const end = conflict("mine", "theirs");
    expect(resolveConflict(end, takeBoth(end))).toBe("mine\ntheirs");
    const windows = conflict("a\r\nmine", "b\r\ntheirs");
    expect(resolveConflict(windows, takeBoth(windows))).toBe("a\r\nmine\r\nb\r\ntheirs");
  });
});

describe("ticking lines", () => {
  const several = conflict("one\ntwo\nthree\n", "uno\ndos\n");
  const tick = (choice: Choice | undefined, ...lines: ["mine" | "theirs", number][]) =>
    lines.reduce((so, [side, line]) => toggleLine(several, so, side, line), choice);

  it("takes the lines in the order they're in the file, whatever order they were ticked in", () => {
    const choice = tick(undefined, ["theirs", 1], ["mine", 2], ["mine", 0])!;
    expect(choice).toEqual({ kind: "lines", mine: [0, 2], theirs: [1], first: "mine" });
    expect(resolveConflict(several, choice)).toBe("one\nthree\ndos\n");
    expect(resolveConflict(several, swapOrder(choice))).toBe("dos\none\nthree\n");
  });

  it("chooses nothing once the last one is taken out", () => {
    expect(tick(undefined, ["mine", 1], ["mine", 1])).toBeUndefined();
  });

  it("is the same as taking a side when all its lines are ticked", () => {
    expect(tick(undefined, ["theirs", 0], ["theirs", 1])).toEqual(THEIRS);
    expect(chosenLines(several, THEIRS, "theirs")).toEqual([0, 1]);
    expect(chosenLines(several, THEIRS, "mine")).toEqual([]);
    // Taking a line out of a whole side, or adding one of the other.
    expect(tick(MINE, ["mine", 1])).toEqual({ kind: "lines", mine: [0, 2], theirs: [], first: "mine" });
    expect(tick(MINE, ["theirs", 0])).toEqual({ kind: "lines", mine: [0, 1, 2], theirs: [0], first: "mine" });
  });

  it("keeps which side comes first while more are ticked", () => {
    const swapped = swapOrder(tick(undefined, ["mine", 0], ["theirs", 0])!);
    expect(tick(swapped, ["mine", 1])).toMatchObject({ first: "theirs" });
  });

  it("knows when both sides are in it, whole or in part", () => {
    const some = tick(undefined, ["mine", 0], ["theirs", 0]);
    expect([hasBothSides(some), isBoth(several, some)]).toEqual([true, false]);
    const both = takeBoth(several);
    expect([hasBothSides(both), isBoth(several, both), isBoth(several, swapOrder(both))]).toEqual([true, true, true]);
    expect([hasBothSides(MINE), isBoth(several, MINE), hasBothSides(undefined)]).toEqual([false, false, false]);
    // Text written by hand has no lines of either, and starting to tick lets go of it.
    const written: Choice = { kind: "text", text: "tres\n" };
    expect(chosenLines(several, written, "mine")).toEqual([]);
    expect(tick(written, ["mine", 0])).toMatchObject({ mine: [0], theirs: [] });
  });

  it("can take a side that has no lines", () => {
    const removed = conflict("kept\n", "");
    expect(resolveConflict(removed, THEIRS)).toBe("");
    expect(takeBoth(removed)).toEqual(MINE);
  });
});
