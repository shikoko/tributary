// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action, ConflictedFile, Operation, Overlap, RepoSnapshot } from "../api";
import { conflict, mergeStatus } from "../test/conflicts";
import { person, render, screen, waitFor, within } from "../test/interface";
import { EMPTY_DRAFT, WorktreeDetailsPanel } from "./WorktreeDetails";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("../api/invoke", async (original) => ({ ...(await original<typeof import("../api/invoke")>()), invoke }));

beforeEach(() => {
  invoke.mockReset().mockImplementation((command: string) => (command === "commit_template" ? Promise.resolve({ text: null }) : Promise.reject(new Error("not in this test"))));
});

const MERGE: Operation = { kind: "merge", message: "Merge branch 'feature/sync'", branch: null, mine: "main", theirs: "feature/sync", editing: null, progress: null };

function show(conflicts: ConflictedFile[], more: { operation?: Operation | null; staged?: string[]; overlaps?: string[]; summary?: string } = {}) {
  const ran: Action[] = [];
  const snapshot = {
    path: "/work/notebook",
    bare: false,
    headBranch: "main",
    headCommit: "a".repeat(40),
    operation: more.operation === undefined ? MERGE : more.operation,
    worktree: mergeStatus(conflicts, more.staged),
    upstream: null,
    lastFetched: null,
    squashMessage: null,
  } as unknown as RepoSnapshot;
  render(
    <WorktreeDetailsPanel
      snapshot={snapshot}
      run={(action) => (ran.push(action), Promise.resolve(true))}
      busy={false}
      draft={{ ...EMPTY_DRAFT, summary: more.summary ?? "Merge branch 'feature/sync'" }}
      onDraft={() => {}}
      onStash={() => {}}
      onShelve={() => {}}
      onDiscard={() => {}}
      onClose={() => {}}
      lockOf={() => undefined}
      onFileMenu={() => {}}
      onOpenFile={() => {}}
      isShown={() => false}
      checks={null}
      canLock={false}
      overlaps={(more.overlaps ?? []).map((path) => ({ path, unmergeable: false, elsewhere: [{ branch: "feature/sync", commit: "b", author: "Priya Nair", time: 0, summary: "Sync notes" }] }) as unknown as Overlap)}
      onShowCommit={() => {}}
    />,
  );
  const section = (name: string) => within(screen.getByRole("heading", { name: new RegExp(`^${name}`) }).closest("section")!);
  const commit = () => document.querySelector<HTMLButtonElement>(".commit-button")!;
  return { ran, section, commit, user: person() };
}

describe("your changes while a merge is stopped", () => {
  it("lists conflicted files apart, fixed or not, and what merged cleanly as staged", () => {
    const { section } = show([conflict("a.ts"), conflict("b.ts", { fixed: "theirs" })], { staged: ["new.ts"] });
    expect(section("Conflicts").getAllByRole("listitem")).toHaveLength(2);
    expect(section("Staged").getAllByRole("listitem").map((item) => item.title)).toEqual(["Added: new.ts"]);
    expect(section("Staged").getByRole("heading").textContent).toContain("1 file");
    expect(section("Unstaged").queryAllByRole("listitem")).toHaveLength(0);
  });

  it("can't commit until every conflict is fixed", async () => {
    const { commit, ran, user } = show([conflict("a.ts"), conflict("b.ts", { fixed: "theirs" })], { staged: ["new.ts"] });
    expect(commit().textContent).toBe("Fix the conflicts first");
    expect(commit().title).toBe("1 file still has conflicts");
    expect(commit().disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Where to commit" }).disabled).toBe(true);
    // Nor with the keyboard, from the message.
    await user.click(screen.getByRole("textbox", { name: "Commit summary" }));
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(ran).toEqual([]);
  });

  it("commits the merge once they are, also when nothing changed", async () => {
    const { commit, ran, user } = show([conflict("a.ts", { fixed: "mine" })]);
    expect(commit().textContent).toBe("Commit merge");
    await user.click(commit());
    await waitFor(() => expect(ran).toEqual([{ kind: "commit", message: "Merge branch 'feature/sync'", amend: false }]));
  });

  it("holds the commit for conflicts a stash left too, and commits as usual after", () => {
    const { commit } = show([conflict("a.ts")], { operation: null, summary: "Try it" });
    expect(commit().disabled).toBe(true);
    expect(commit().textContent).toBe("Fix the conflicts first");
  });

  it("names the files and the branch when there's no merge", () => {
    const { commit } = show([], { operation: null, staged: ["a.ts", "b.ts"], summary: "Add two" });
    expect(commit().textContent).toBe("Commit 2 files to main");
    expect(commit().disabled).toBe(false);
  });

  it("unstages only the files listed while merging, which keeps the merge going", async () => {
    const { section, ran, user } = show([conflict("a.ts", { fixed: "theirs" })], { staged: ["new.ts"] });
    await user.click(section("Staged").getByRole("button", { name: "Unstage all" }));
    expect(ran).toEqual([{ kind: "unstage", paths: ["new.ts"] }]);
  });

  it("unstages everything when there's no merge", async () => {
    const { section, ran, user } = show([], { operation: null, staged: ["new.ts"] });
    await user.click(section("Staged").getByRole("button", { name: "Unstage all" }));
    expect(ran).toEqual([{ kind: "unstageAll" }]);
  });

  it("says other branches changed your files only when you're not merging them", () => {
    show([conflict("a.ts")], { overlaps: ["a.ts"] });
    expect(document.querySelector(".file-warning.elsewhere")).toBeNull();
  });

  it("still says it without conflicts", () => {
    show([], { operation: null, staged: ["a.ts"], overlaps: ["a.ts"] });
    expect(document.querySelector(".file-warning.elsewhere")).not.toBeNull();
  });
});
