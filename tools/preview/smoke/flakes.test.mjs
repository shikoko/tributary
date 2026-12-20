import { describe, expect, it } from "vitest";
import { tally } from "./flakes.mjs";

describe("counting smoke steps across runs", () => {
  it("puts the steps that failed most first, then the flakiest", () => {
    const rows = tally([
      { title: "Flaky smoke step (webkit)", message: "changes: follows a file you stage" },
      { title: "Flaky smoke step (chromium)", message: "changes: follows a file you stage" },
      { title: "Smoke step failed (webkit)", message: "custom: opens a running command's box" },
      { title: "Flaky smoke step (webkit)", message: "graph: lights up a mark" },
      { title: "Flaky smoke step (webkit)", message: "changes: follows a file you stage" },
      { title: "Every workflow script reads as bash.", message: "something else" },
    ]);
    expect(rows).toEqual([
      { step: "custom: opens a running command's box", failed: 1, flaky: 0, browsers: ["webkit"] },
      { step: "changes: follows a file you stage", failed: 0, flaky: 3, browsers: ["chromium", "webkit"] },
      { step: "graph: lights up a mark", failed: 0, flaky: 1, browsers: ["webkit"] },
    ]);
  });

  it("finds nothing in runs without smoke annotations", () => {
    expect(tally([])).toEqual([]);
  });
});
