import { afterEach, describe, expect, it } from "vitest";
import { changeChoices, choicesFor, conflictKeys, forgetChoices, isFixed } from "./conflictChoices";
import type { Choice, Conflict } from "./conflicts";

const conflict = (mine: string, theirs: string): Conflict => ({ kind: "conflict", mine, theirs, base: null });
const MINE: Choice = { kind: "side", side: "mine" };
const keys = conflictKeys([conflict("a\n", "b\n"), conflict("c\n", "d\n"), conflict("a\n", "b\n")]);

afterEach(() => {
  for (const repo of ["/work/notebook", "/work/notebook-2"]) forgetChoices(repo);
});

describe("choices that aren't saved yet", () => {
  it("tells conflicts apart by their lines, and those just alike by their order", () => {
    expect(new Set(keys).size).toBe(3);
    // The same one is found again wherever it is in the file.
    expect(conflictKeys([conflict("c\n", "d\n")])).toEqual([keys[1]]);
    expect(conflictKeys([conflict("a\n", "b\n")])).toEqual([keys[0]]);
  });

  it("keeps them for each file, and counts what's fixed", () => {
    changeChoices("/work/notebook", "a.ts", keys, () => ({ choices: { [keys[0]]: MINE } }));
    expect(choicesFor("/work/notebook", "a.ts")).toMatchObject({ total: 3, fixed: 1 });
    expect(choicesFor("/work/notebook", "b.ts")).toMatchObject({ total: 0, fixed: 0, choices: {} });
    // One still being written isn't fixed, whatever was chosen before.
    changeChoices("/work/notebook", "a.ts", keys, () => ({ drafts: { [keys[0]]: "so far" } }));
    const file = choicesFor("/work/notebook", "a.ts");
    expect(file).toMatchObject({ total: 3, fixed: 0, choices: { [keys[0]]: MINE } });
    expect(isFixed(file, keys[0])).toBe(false);
  });

  it("lets go of a repository's when its merge is over, and not of another's", () => {
    for (const repo of ["/work/notebook", "/work/notebook-2"]) changeChoices(repo, "a.ts", keys, () => ({ choices: { [keys[0]]: MINE } }));
    forgetChoices("/work/notebook");
    expect(choicesFor("/work/notebook", "a.ts").fixed).toBe(0);
    expect(choicesFor("/work/notebook-2", "a.ts").fixed).toBe(1);
  });
});
