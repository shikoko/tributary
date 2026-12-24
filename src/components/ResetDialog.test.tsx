// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { commitsBetween, runAction, type CommitRow, type RepoSnapshot } from "../api";
import { commitRow, later, person, render, screen } from "../test/interface";
import { ResetDialog } from "./ResetDialog";

vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), runAction: vi.fn(), commitsBetween: vi.fn() }));
const run = vi.mocked(runAction);
const between = vi.mocked(commitsBetween);
const REPO = "/home/maya/notebook";

// c (main, checked out) ← b ← a.
const at = (id: string, summary: string, parents: string[]): CommitRow => ({ ...commitRow(summary, id.repeat(40)), parents: parents.map((each) => each.repeat(40)) });
const C = at("c", "Sync notes on rename", ["b"]);
const B = at("b", "Add the welcome tour", ["a"]);
const A = at("a", "First notes", []);

type Change = { path: string; status: string };
function snapshot(changes: Change[] = [], more: Partial<RepoSnapshot> = {}): RepoSnapshot {
  return {
    path: REPO,
    headBranch: "main",
    headCommit: C.id,
    operation: null,
    commits: [C, B, A],
    unlisted: [],
    worktree: changes.length ? { staged: [], unstaged: changes } : null,
    ...more,
  } as unknown as RepoSnapshot;
}

function draw(snap: RepoSnapshot, target: CommitRow, more: Partial<Parameters<typeof ResetDialog>[0]> = {}) {
  const onDone = vi.fn();
  const onDiscardAll = vi.fn();
  render(<ResetDialog snapshot={snap} target={target} onCancel={() => {}} onDone={onDone} onDiscardAll={onDiscardAll} {...more} />);
  return { onDone, onDiscardAll, words: () => screen.getByRole("alertdialog").textContent ?? "" };
}

beforeEach(() => {
  run.mockReset();
  between.mockReset();
});

describe("a hard reset", () => {
  it("says where the branch goes, which commits leave it, and which changes are lost", () => {
    const { words } = draw(snapshot([{ path: "notes.md", status: "modified" }, { path: "draft.md", status: "untracked" }]), A);
    expect(screen.getByRole("alertdialog", { name: "Hard reset main?" })).toBeTruthy();
    expect(words()).toContain("main will point to aaaaaaa First notes instead of ccccccc Sync notes on rename, and your files will be changed to match it.");
    expect(words()).toContain("2 commits will no longer be on main. You can still get them back with git reflog for a while.");
    expect(words()).toContain("Uncommitted changes to 1 file will be discarded. This can't be undone.");
    expect(words()).toContain("New files are kept.");
  });

  it("says nothing is lost when nothing would be", () => {
    // From a's branch, pointing at c, which is ahead of it.
    const { words } = draw(snapshot([], { headCommit: A.id }), C);
    expect(words()).toContain("No commits or uncommitted changes will be lost.");
    expect(words()).not.toContain("will no longer be on");
  });

  it("resets, and hands back what git said", async () => {
    const you = person();
    const answer = later<string>();
    run.mockReturnValue(answer.promise);
    const { onDone } = draw(snapshot(), B);
    await you.click(screen.getByRole("button", { name: "Reset main" }));
    expect(run).toHaveBeenCalledWith(REPO, { kind: "resetHard", id: B.id });
    expect(screen.getByRole("button", { name: "Resetting…" }).hasAttribute("disabled")).toBe(true);
    answer.resolve("main is now at bbbbbbb");
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("main is now at bbbbbbb"));
  });

  it("has git count the commits that leave, while only some commits are shown", async () => {
    between.mockResolvedValue({ count: 7 } as Awaited<ReturnType<typeof commitsBetween>>);
    const { words } = draw(snapshot([], { paths: ["notes.md"] } as Partial<RepoSnapshot>), A);
    expect(between).toHaveBeenCalledWith(REPO, A.id, C.id);
    await vi.waitFor(() => expect(words()).toContain("7 commits will no longer be on main."));
  });

  it("asks for a protected branch's name first", async () => {
    const you = person();
    draw(snapshot(), B, { protectedName: "main" });
    const reset = screen.getByRole("button", { name: "Reset main" });
    expect(reset.hasAttribute("disabled")).toBe(true);
    await you.type(screen.getByRole("textbox", { name: "Type main to confirm" }), "main");
    expect(reset.hasAttribute("disabled")).toBe(false);
  });
});

describe("a reset to the checked-out commit", () => {
  it("discards every change, new files and folders too, to put back with Undo", async () => {
    const you = person();
    const changes = [
      { path: "notes.md", status: "modified" },
      { path: "todo.md", status: "deleted" },
      { path: "draft.md", status: "untracked" },
      { path: "exports/", status: "untracked" },
    ];
    const { words, onDiscardAll } = draw(snapshot(changes), C);
    expect(screen.getByRole("alertdialog", { name: "Discard all uncommitted changes?" })).toBeTruthy();
    expect(words()).toContain("Your files will be changed back to how they are in the last commit, and new files will be deleted.");
    expect(words()).toContain("Changes to 2 files will be discarded.");
    expect(words()).toContain("1 new file and 1 new folder will be deleted, with everything in it.");
    expect(words()).toContain("You can put them back with Undo, for 30 days.");
    await you.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(onDiscardAll).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("is a hard reset that keeps new files while a merge is under way", async () => {
    const you = person();
    run.mockResolvedValue("Merge abandoned");
    const { words, onDiscardAll } = draw(snapshot([{ path: "notes.md", status: "modified" }, { path: "draft.md", status: "untracked" }], { operation: { kind: "merge" } } as Partial<RepoSnapshot>), C);
    expect(words()).toContain("Your files will be changed back to how they are in the last commit.");
    expect(words()).toContain("New files are kept.");
    expect(words()).not.toContain("Undo");
    await you.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(run).toHaveBeenCalledWith(REPO, { kind: "resetHard", id: C.id });
    expect(onDiscardAll).not.toHaveBeenCalled();
  });
});
