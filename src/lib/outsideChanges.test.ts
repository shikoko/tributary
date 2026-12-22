import { describe, expect, it } from "vitest";
import { isNews, together } from "./outsideChanges";

describe("telling an outside change from what's been read", () => {
  // The whole repository was read at 100, and the uncommitted changes again at 200.
  const read = { files: 200, history: 100 };

  it("isn't news when it was read since", () => {
    expect(isNews({ files: 199, history: null }, read)).toBe(false);
    expect(isNews({ files: null, history: 99 }, read)).toBe(false);
    expect(isNews({ files: 150, history: 50 }, read)).toBe(false);
  });

  it("is news when it came after, or as reading began", () => {
    expect(isNews({ files: 200, history: null }, read)).toBe(true);
    expect(isNews({ files: null, history: 100 }, read)).toBe(true);
  });

  it("is news in the history even if the uncommitted changes were read since", () => {
    expect(isNews({ files: 150, history: 150 }, read)).toBe(true);
  });

  it("is nothing without a change", () => {
    expect(isNews({ files: null, history: null }, read)).toBe(false);
  });

  it("puts two reports together, with the last time of each", () => {
    expect(together(null, { files: 1, history: null })).toEqual({ files: 1, history: null });
    expect(together({ files: 5, history: null }, { files: 3, history: 4 })).toEqual({ files: 5, history: 4 });
    expect(together({ files: null, history: 2 }, { files: null, history: 7 })).toEqual({ files: null, history: 7 });
  });
});
