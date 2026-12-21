// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { Action, ConflictedFile, DiffSource } from "../../api";
import { changeChoices, forgetChoices } from "../../lib/conflictChoices";
import { conflictRows } from "../../lib/conflictedFiles";
import { conflict, mergeStatus } from "../../test/conflicts";
import { act, person, render, screen, within } from "../../test/interface";
import { ConflictList } from "./ConflictList";

function show(conflicts: ConflictedFile[], more: { smartMerge?: string; busy?: boolean; shown?: string } = {}) {
  const ran: Action[] = [];
  const opened: [string, DiffSource["kind"]][] = [];
  const menu = vi.fn();
  const status = mergeStatus(conflicts);
  render(
    <ConflictList
      repoPath="/work/notebook"
      rows={conflictRows(status)}
      status={status}
      mine="main"
      theirs="feature/sync"
      busy={more.busy ?? false}
      lockOf={() => undefined}
      onFileMenu={menu}
      onOpen={(file, source) => opened.push([file.path, source.kind])}
      isShown={(path) => path === more.shown}
      run={(action) => ran.push(action)}
      smartMerge={more.smartMerge}
    />,
  );
  /** The row of the file named `name`. */
  const row = (name: string) => screen.getAllByRole("listitem").find((item) => item.textContent?.includes(name))!;
  return { ran, opened, menu, row, user: person() };
}

describe("the list of conflicted files", () => {
  it("says how far a file is that isn't saved yet", () => {
    const { row } = show([conflict("src/store.ts", { conflicts: 2 }), conflict("src/search.ts", { conflicts: 1 })]);
    const pick = (...keys: string[]) =>
      act(() => changeChoices("/work/notebook", "src/store.ts", ["a", "b"], () => ({ choices: Object.fromEntries(keys.map((key) => [key, { kind: "side", side: "mine" } as const])) })));
    pick("a");
    expect(row("store.ts").textContent).toContain("1 of 2 fixed");
    expect(row("search.ts").textContent).toContain("1 conflict");
    pick("a", "b");
    expect(row("store.ts").textContent).toContain("Not saved yet");
    pick();
    expect(row("store.ts").textContent).toContain("2 conflicts");
    act(() => forgetChoices("/work/notebook"));
  });

  it("says how many are fixed, and what's wrong in each", () => {
    const { row } = show([conflict("src/store.ts", { conflicts: 3 }), conflict("docs/storage.md", { kind: "theirsDeleted" }), conflict("coin.png", { fixed: "theirs" })]);
    expect(screen.getByRole("heading").textContent).toContain("1 of 3 fixed");
    expect(row("store.ts").textContent).toContain("3 conflicts");
    expect(row("storage.md").textContent).toContain("They deleted it");
    expect(row("coin.png").textContent).toContain("Took theirs");
    // The fixed one is last, and has no sides to take any more.
    expect(screen.getAllByRole("listitem").pop()).toBe(row("coin.png"));
    expect(within(row("coin.png")).queryByRole("button", { name: "Mine" })).toBeNull();
    expect(row("coin.png").title).toBe("Fixed: coin.png");
  });

  it("takes a side of one file, or of all those still to fix", async () => {
    const { ran, row, user } = show([conflict("a.ts"), conflict("b.ts"), conflict("c.ts", { fixed: "mine" })]);
    await user.click(within(row("a.ts")).getByRole("button", { name: "Theirs" }));
    await user.click(screen.getByRole("button", { name: "All mine" }));
    await user.click(screen.getByRole("button", { name: "All theirs" }));
    expect(ran).toEqual([
      { kind: "resolveConflicts", paths: ["a.ts"], keep: "theirs" },
      { kind: "resolveConflicts", paths: ["a.ts", "b.ts"], keep: "mine" },
      { kind: "resolveConflicts", paths: ["a.ts", "b.ts"], keep: "theirs" },
    ]);
  });

  it("puts a fixed file's conflict back", async () => {
    const { ran, row, user } = show([conflict("a.ts"), conflict("b.ts", { fixed: "edited" })]);
    await user.click(within(row("b.ts")).getByRole("button", { name: "Put the conflict back b.ts" }));
    expect(ran).toEqual([{ kind: "recreateConflicts", paths: ["b.ts"] }]);
  });

  it("opens a file to fix it, and a fixed one's changes when it has any", async () => {
    const { opened, menu, row, user } = show([conflict("a.ts"), conflict("b.ts", { fixed: "theirs" }), conflict("c.ts", { fixed: "mine" })]);
    await user.click(row("a.ts"));
    await user.click(row("b.ts"));
    await user.click(row("c.ts"));
    expect(opened).toEqual([
      ["a.ts", "unstaged"],
      ["b.ts", "staged"],
    ]);
    expect(row("c.ts").tabIndex).toBe(-1);
    await user.pointer({ keys: "[MouseRight]", target: row("a.ts") });
    expect(menu).toHaveBeenCalledTimes(1);
  });

  it("says what taking a side does to a file one side deleted, and never just stages it", () => {
    const { row } = show([conflict("gone.md", { kind: "theirsDeleted" }), conflict("back.md", { kind: "mineDeleted" })]);
    const says = (name: string) => within(row(name)).getAllByRole("button").map((button) => `${button.textContent}: ${button.title}`);
    expect(says("gone.md")).toEqual(["Mine: Keep the file", "Theirs: Delete it"]);
    expect(says("back.md")).toEqual(["Mine: Delete it", "Theirs: Keep the file"]);
  });

  it("stages a file fixed somewhere else", async () => {
    const { ran, row, user } = show([conflict("a.ts", { conflicts: 0 })]);
    expect(row("a.ts").textContent).toContain("No conflicts left");
    await user.click(within(row("a.ts")).getByRole("button", { name: "Stage (mark as resolved) a.ts" }));
    expect(ran).toEqual([{ kind: "stage", paths: ["a.ts"] }]);
  });

  it("offers Unity's Smart Merge for scenes both sides changed", () => {
    const { row } = show([conflict("Main.unity"), conflict("Old.unity", { kind: "mineDeleted" }), conflict("a.ts")], { smartMerge: "/unity/UnityYAMLMerge" });
    const offered = (name: string) => within(row(name)).queryByRole("button", { name: "Smart Merge" }) !== null;
    expect([offered("Main.unity"), offered("Old.unity"), offered("a.ts")]).toEqual([true, false, false]);
  });

  it("names the folder of files with the same name", () => {
    const { row } = show([conflict("app/index.ts"), conflict("lib/index.ts"), conflict("lib/store.ts")]);
    expect(row("app").textContent).toContain("app");
    expect(row("store.ts").textContent).not.toContain("lib");
  });

  it("has nothing left to take once every file is fixed", () => {
    show([conflict("a.ts", { fixed: "mine" })]);
    expect(screen.getByRole("heading").textContent).toContain("1 of 1 fixed");
    expect(screen.queryByRole("button", { name: "All mine" })).toBeNull();
  });

  it("waits while something is running", () => {
    show([conflict("a.ts"), conflict("b.ts", { fixed: "mine" })], { busy: true });
    expect(screen.getAllByRole("button").every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
  });
});
