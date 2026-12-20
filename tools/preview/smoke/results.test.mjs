import { describe, expect, it } from "vitest";
import { annotations, combine, failureLines } from "./results.mjs";

const failedText = [
  "  ✓ opens a repository",
  "  ✗ shows your changes, and follows a file you stage",
  "      locator.hover: Timeout 5000ms exceeded.",
  "      waiting for getByRole('button', { name: 'Unstage README.md' })",
  "  ✓ undoes it",
  "  ✗ amends the last commit",
  "      expected 2 commits, saw 3",
  "  ✓ had no errors on the page",
].join("\n");
const passedText = ["  ✓ opens a repository", "  ✓ shows your changes, and follows a file you stage", "  ✓ undoes it", "  ✓ amends the last commit"].join("\n");
const failed = { name: "changes", text: failedText, failed: ["shows your changes, and follows a file you stage", "amends the last commit"], offCentre: [] };
const passed = { name: "changes", text: passedText, failed: [], offCentre: [] };

describe("the steps that failed", () => {
  it("are each ✗ line with the reason under it", () => {
    expect(failureLines(failedText)).toEqual([
      "  ✗ shows your changes, and follows a file you stage",
      "      locator.hover: Timeout 5000ms exceeded.",
      "      waiting for getByRole('button', { name: 'Unstage README.md' })",
      "  ✗ amends the last commit",
      "      expected 2 commits, saw 3",
    ]);
  });

  it("are none in a run that passed", () => {
    expect(failureLines(passedText)).toEqual([]);
  });
});

describe("a file's result", () => {
  it("is its run, when that passed", () => {
    expect(combine(passed, null)).toEqual({ ...passed, flaky: [], otherTry: [] });
  });

  it("is the second run when that passed, with the first try's reasons kept", () => {
    const result = combine(failed, passed);
    expect(result.text).toBe(passedText);
    expect(result.failed).toEqual([]);
    expect(result.flaky).toEqual(failed.failed);
    expect(result.otherTry).toEqual([
      "  First try:",
      "    ✗ shows your changes, and follows a file you stage",
      "        locator.hover: Timeout 5000ms exceeded.",
      "        waiting for getByRole('button', { name: 'Unstage README.md' })",
      "    ✗ amends the last commit",
      "        expected 2 commits, saw 3",
    ]);
  });

  it("is the first run when both failed, with the second try's reasons kept", () => {
    const again = { ...failed, text: "  ✗ amends the last commit\n      expected 2 commits, saw 4", failed: ["amends the last commit"] };
    const result = combine(failed, again);
    expect(result.text).toBe(failedText);
    expect(result.failed).toEqual(failed.failed);
    expect(result.flaky).toEqual([]);
    expect(result.otherTry).toEqual(["  Second try:", "    ✗ amends the last commit", "        expected 2 commits, saw 4"]);
  });
});

describe("on GitHub", () => {
  it("a failed step is an error and a flaky one a warning, each on one line", () => {
    expect(annotations("changes", { failed: ["amends the last commit"], flaky: ["shows your changes,\nand follows a file"] }, "webkit")).toEqual([
      "::error title=Smoke step failed (webkit)::changes: amends the last commit",
      "::warning title=Flaky smoke step (webkit)::changes: shows your changes, and follows a file",
    ]);
  });

  it("a file that passed first time has none", () => {
    expect(annotations("changes", combine(passed, null), "chromium")).toEqual([]);
  });
});
