import { describe, expect, it } from "vitest";
import type { DiffLine, Hunk } from "../api";
import { hunksWith, keysAt, modeForKey } from "./lineSelection";

const line = (kind: DiffLine["kind"], old: number | null, after: number | null) => ({ kind, old, new: after, text: "" }) as DiffLine;
const hunks = [
  { section: "", lines: [line("context", 1, 1), line("removed", 2, null), line("added", null, 2)] },
  { section: "", lines: [line("context", 20, 20), line("added", null, 21)] },
] as unknown as Hunk[];

describe("the keys for chosen lines", () => {
  const press = (key: string, code: string, side: "staged" | "unstaged") => modeForKey({ key, code }, side);

  it("stage and discard your changes, and unstage staged ones", () => {
    expect(press("s", "KeyS", "unstaged")).toBe("stage");
    expect(press("r", "KeyR", "unstaged")).toBe("discard");
    expect(press("u", "KeyU", "unstaged")).toBeNull();
    expect(press("u", "KeyU", "staged")).toBe("unstage");
    expect(press("s", "KeyS", "staged")).toBeNull();
    // Nothing discards what's staged.
    expect(press("r", "KeyR", "staged")).toBeNull();
    expect(press("x", "KeyX", "unstaged")).toBeNull();
    expect(press("Shift", "ShiftLeft", "unstaged")).toBeNull();
  });

  it("are the same with Shift or Caps Lock", () => {
    expect(press("S", "KeyS", "unstaged")).toBe("stage");
    expect(press("U", "KeyU", "staged")).toBe("unstage");
  });

  it("are the letters typed on any Latin keyboard, and the same keys on others", () => {
    // Dvorak: the letter, not where it is on QWERTY.
    expect(press("s", "Semicolon", "unstaged")).toBe("stage");
    expect(press("o", "KeyS", "unstaged")).toBeNull();
    // Cyrillic: the key with S on it.
    expect(press("ы", "KeyS", "unstaged")).toBe("stage");
    expect(press("К", "KeyR", "unstaged")).toBe("discard");
  });
});

describe("lines and hunks by where they are", () => {
  it("leaves unchanged lines out", () => {
    expect(keysAt(hunks, [{ hunk: 0, line: 0 }, { hunk: 0, line: 1 }, { hunk: 0, line: 2 }, { hunk: 1, line: 0 }])).toEqual(["-2", "+2"]);
  });

  it("finds the hunks with any of the chosen lines", () => {
    expect(hunksWith(hunks, new Set(["+21"]))).toEqual([hunks[1]]);
    expect(hunksWith(hunks, new Set(["-2", "+21"]))).toEqual(hunks);
    expect(hunksWith(hunks, new Set())).toEqual([]);
  });
});
