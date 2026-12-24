import { describe, expect, it } from "vitest";
import { differingWords, markDifferences, sharedIndent } from "./conflictWords";
import type { Segment } from "./wordDiff";

/** A line with its marked words in brackets. */
const shown = (segments: Segment[] | null) => segments && segments.map(({ text, changed }) => (changed ? `[${text}]` : text)).join("");
const words = (mine: string, theirs: string) => {
  const marked = differingWords(mine, theirs);
  return marked && [shown(marked.mine), shown(marked.theirs)];
};

describe("the words that differ between two sides", () => {
  it("marks each one, not everything between them", () => {
    expect(words(`if (old < 3) db.create("drafts", { key: "id" });`, `if (old < 4) db.create("trash", { key: "id" });`)).toEqual([
      `if (old < [3]) db.create("[drafts]", { key: "id" });`,
      `if (old < [4]) db.create("[trash]", { key: "id" });`,
    ]);
  });

  it("marks words next to each other as one", () => {
    expect(words("Notes are kept here", "Notes were not kept here")).toEqual(["Notes [are] kept here", "Notes [were not] kept here"]);
  });

  it("marks words in any language whole", () => {
    expect(words("le café est fermé", "le café est ouvert")).toEqual(["le café est [fermé]", "le café est [ouvert]"]);
  });

  it("marks spaces only when nothing else is different", () => {
    expect(words("a  = 1;", "a = 1;")).toEqual(["a[  ]= 1;", "a[ ]= 1;"]);
    expect(words("\treturn note;", "  return note;")).toEqual(["[\t]return note;", "[  ]return note;"]);
    expect(words("a  = 1;", "a = 2;")).toEqual(["a  = [1];", "a = [2];"]);
  });

  it("marks nothing in lines that have little in common", () => {
    expect(words("await db.delete(id);", "// Notes wait in the trash for a month.")).toBeNull();
    expect(words("", "something")).toBeNull();
  });
});

describe("pairing up the lines", () => {
  it("compares the lines between the ones both sides have", () => {
    const { mine, theirs } = markDifferences(["const a = 1;", "same line", "const b = 2;"], ["const a = 9;", "a line only they have here", "same line", "const b = 3;"]);
    expect(mine.map(shown)).toEqual(["const a = [1];", null, "const b = [2];"]);
    expect(theirs.map(shown)).toEqual(["const a = [9];", null, null, "const b = [3];"]);
  });

  it("copes with a side that has no lines, and with very long ones", () => {
    expect(markDifferences([], ["a"])).toEqual({ mine: [], theirs: [null] });
    const long = "word ".repeat(2000);
    expect(markDifferences([long], [`${long}more`])).toEqual({ mine: [null], theirs: [null] });
  });
});

describe("the spaces lines start with", () => {
  it("finds the ones they share", () => {
    expect(sharedIndent(["    a", "      b", "", "    c"])).toBe("    ");
    expect(sharedIndent(["\t\ta", "\tb"])).toBe("\t");
    expect(sharedIndent(["\ta", "  b"])).toBe("");
    expect(sharedIndent(["", "  "])).toBe("");
  });
});
