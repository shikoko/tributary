// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { Operation } from "../api";
import { person, render, screen } from "../test/interface";
import { OperationBar } from "./OperationBar";

const operation = (more: Partial<Operation> = {}): Operation => ({ kind: "merge", message: null, branch: null, mine: "main", theirs: "feature/sync", editing: null, progress: null, ...more });

function show(what: Partial<Operation>, conflicts = { total: 4, left: 2 }, more: { fixing?: boolean; busy?: boolean } = {}) {
  const on = { onContinue: vi.fn(), onSkip: vi.fn(), onAbort: vi.fn(), onFix: vi.fn() };
  const shown = operation(what);
  render(<OperationBar operation={shown} branch={shown.branch ?? "main"} conflicts={conflicts} sides={{ mine: shown.mine ?? "", theirs: shown.theirs ?? "" }} busy={more.busy ?? false} {...on} onFix={more.fixing ? null : on.onFix} />);
  return { ...on, user: person(), text: () => screen.getByRole("status").querySelector(".operation-text")!.textContent!.replace(/\s+/g, " ").trim() };
}
const buttons = () => screen.getAllByRole("button").map((button) => button.textContent);

describe("the bar while something waits for its conflicts", () => {
  it("says what's being merged, and how many files are fixed", async () => {
    const { text, onFix, onAbort, user } = show({});
    expect(text()).toBe("Merging feature/sync into main. 2 of 4 files fixed.");
    expect(buttons()).toEqual(["Fix conflicts", "Abort merge"]);
    await user.click(screen.getByRole("button", { name: "Fix conflicts" }));
    expect(onFix).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Abort merge" }));
    expect(onAbort).toHaveBeenCalledOnce();
  });

  it("offers no fixing while a conflict is open already", () => {
    show({}, undefined, { fixing: true });
    expect(buttons()).toEqual(["Abort merge"]);
  });

  it("commits the merge once they're all fixed", async () => {
    const { text, onContinue, user } = show({}, { total: 4, left: 0 });
    expect(text()).toBe("Merging feature/sync into main. All 4 files are fixed.");
    expect(buttons()).toEqual(["Commit merge", "Abort merge"]);
    await user.click(screen.getByRole("button", { name: "Commit merge" }));
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("says a single file is fixed", () => {
    expect(show({}, { total: 1, left: 0 }).text()).toBe("Merging feature/sync into main. The file is fixed.");
  });

  it("says when there was nothing to fix", () => {
    expect(show({}, { total: 0, left: 0 }).text()).toBe("Merging feature/sync into main. No conflicts left: commit when you're ready.");
  });

  it("says which commit a rebase stopped at", async () => {
    const { text, onSkip, user } = show({ kind: "rebase", branch: "feature/sync", mine: "feature/sync", theirs: "main", progress: { step: 2, total: 3, summary: "Keep deleted notes in a trash" } });
    expect(text()).toBe("Rebasing feature/sync onto main. Commit 2 of 3: Keep deleted notes in a trash");
    expect([...document.querySelectorAll(".operation-steps i")].map((step) => step.className)).toEqual(["done", "now", ""]);
    expect(buttons()).toEqual(["Fix conflicts", "Skip commit", "Abort rebase"]);
    await user.click(screen.getByRole("button", { name: "Skip commit" }));
    expect(onSkip).toHaveBeenCalledOnce();
  });

  it("continues a rebase once its commit is fixed", () => {
    const { text } = show({ kind: "rebase", branch: "feature/sync", theirs: "main", progress: { step: 1, total: 3, summary: null } }, { total: 2, left: 0 });
    expect(text()).toBe("Rebasing feature/sync onto main. Commit 1 of 3 · Both files are fixed.");
    expect(buttons()).toEqual(["Continue", "Skip commit", "Abort rebase"]);
  });

  it("draws no steps for a single commit, or for too many", () => {
    show({ kind: "rebase", branch: "a", theirs: "main", progress: { step: 1, total: 1, summary: "One" } });
    show({ kind: "rebase", branch: "b", theirs: "main", progress: { step: 5, total: 40, summary: "Many" } });
    expect(document.querySelector(".operation-steps")).toBeNull();
  });

  it("says which patch it stopped at", () => {
    const { text } = show({ kind: "applyPatches", theirs: "the patch", progress: { step: 2, total: 5, summary: "Add tags" } });
    expect(text()).toBe("Applying patches on main. Patch 2 of 5: Add tags");
    expect(buttons()).toEqual(["Fix conflicts", "Skip patch", "Stop applying"]);
  });

  it.each([
    ["cherryPick", "Cherry-pick in progress on main. 0 of 1 file fixed."],
    ["revert", "Revert in progress on main. 0 of 1 file fixed."],
  ] as const)("names a %s", (kind, words) => {
    expect(show({ kind }, { total: 1, left: 1 }).text()).toBe(words);
  });

  it("still shows a commit being edited, and something it can't name", () => {
    const { text } = show({ kind: "rebase", branch: "feature/sync", editing: { id: "1" } as Operation["editing"] });
    expect(text()).toContain("Editing a commit of feature/sync.");
    expect(buttons()).toEqual(["Stop editing"]);
  });
});
