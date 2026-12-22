// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action, DiffSource, FileChange, RepoSnapshot } from "../../api";
import { person, render, screen, within } from "../../test/interface";
import { EMPTY_DRAFT, WorktreeDetailsPanel } from "../WorktreeDetails";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("../../api/invoke", async (original) => ({ ...(await original<typeof import("../../api/invoke")>()), invoke }));

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
  invoke.mockReset().mockImplementation((command: string) => (command === "commit_template" ? Promise.resolve({ text: null }) : Promise.reject(new Error("not in this test"))));
});

const change = (path: string, status: FileChange["status"] = "modified", oldPath: string | null = null) => ({ path, oldPath, status }) as FileChange;
const UNSTAGED = [change("a.ts"), change("b.ts"), change("src/c.ts"), change("src/d.ts"), change("e.ts", "renamed", "old-e.ts")];
const STAGED = [change("one.ts"), change("two.ts")];

interface More {
  staged?: FileChange[];
  unstaged?: FileChange[];
  shown?: { path: string; kind: DiffSource["kind"] };
  busy?: boolean;
  headCommit?: string | null;
}

function show(more: More = {}) {
  const ran: Action[] = [];
  const onStash = vi.fn();
  const onOpenFile = vi.fn();
  const onFileMenu = vi.fn();
  const panel = (now: More) => (
    <WorktreeDetailsPanel
      snapshot={
        {
          path: "/work/notebook",
          bare: false,
          headBranch: "main",
          headCommit: now.headCommit === undefined ? "a".repeat(40) : now.headCommit,
          operation: null,
          worktree: { staged: now.staged ?? STAGED, unstaged: now.unstaged ?? UNSTAGED, conflicts: [] },
          upstream: null,
          lastFetched: null,
          squashMessage: null,
        } as unknown as RepoSnapshot
      }
      run={(action) => (ran.push(action), Promise.resolve(true))}
      busy={now.busy ?? false}
      draft={EMPTY_DRAFT}
      onDraft={() => {}}
      onStash={onStash}
      onShelve={() => {}}
      onDiscard={() => {}}
      onClose={() => {}}
      lockOf={() => undefined}
      onFileMenu={onFileMenu}
      onOpenFile={onOpenFile}
      isShown={(path, source) => now.shown?.path === path && now.shown.kind === source.kind}
      checks={null}
      canLock={false}
      overlaps={[]}
      onShowCommit={() => {}}
    />
  );
  const { rerender } = render(panel(more));
  const user = person();
  const section = (name: string) => screen.getByRole("heading", { name: new RegExp(`^${name}`) }).closest("section")!;
  const row = (path: string, name = "Unstaged") => within(section(name)).getByTitle(new RegExp(`(: |→ )${path}$`));
  const click = async (path: string, held = "", name?: string) => {
    if (held) await user.keyboard(`{${held}>}`);
    await user.click(row(path, name));
    if (held) await user.keyboard(`{/${held}}`);
  };
  const chosen = () => [...document.querySelectorAll<HTMLElement>(".file.chosen")].map((each) => each.title.replace(/^.*(: |→ )/, ""));
  const bar = () => screen.queryByRole("toolbar", { name: "Selected files" });
  const button = (name: string) => within(bar()!).getByRole<HTMLButtonElement>("button", { name });
  return { ran, onStash, onOpenFile, onFileMenu, user, row, click, chosen, bar, button, now: (next: More) => rerender(panel(next)) };
}

describe("selecting several of your changes", () => {
  it("opens a file with a click, and brings up no bar for it", async () => {
    const { click, onOpenFile, bar, chosen } = show();
    await click("a.ts");
    expect(onOpenFile).toHaveBeenCalledTimes(1);
    expect(chosen()).toEqual([]);
    expect(bar()).toBeNull();
  });

  it("selects a range with Shift, without opening another file, and says how many", async () => {
    const { click, onOpenFile, bar, chosen, row } = show();
    await click("a.ts");
    await click("src/c.ts", "Shift");
    expect(onOpenFile).toHaveBeenCalledTimes(1);
    expect(chosen()).toEqual(["a.ts", "b.ts", "src/c.ts"]);
    expect(bar()!.textContent).toContain("3 files");
    expect(row("b.ts").getAttribute("aria-description")).toBe("Selected");
  });

  it.each(["Control", "Meta"])("adds and takes out files with %s, with a bar from the second on", async (key) => {
    const { click, bar, chosen } = show();
    await click("a.ts", key);
    expect(chosen()).toEqual(["a.ts"]);
    expect(bar()).toBeNull();
    await click("src/d.ts", key);
    expect(chosen()).toEqual(["a.ts", "src/d.ts"]);
    expect(bar()!.textContent).toContain("2 files");
    await click("a.ts", key);
    expect(chosen()).toEqual(["src/d.ts"]);
    expect(bar()).toBeNull();
  });

  it("counts the file whose changes are shown as the first", async () => {
    const { click, chosen } = show({ shown: { path: "a.ts", kind: "unstaged" } });
    await click("src/d.ts", "Control");
    expect(chosen()).toEqual(["a.ts", "src/d.ts"]);
  });

  it("selects in one list at a time", async () => {
    const { click, chosen } = show();
    await click("a.ts", "Control");
    await click("b.ts", "Control");
    await click("one.ts", "Control", "Staged");
    expect(chosen()).toEqual(["one.ts"]);
  });

  it("stages them, a renamed one with its old path", async () => {
    const { click, button, ran } = show();
    await click("a.ts", "Control");
    await click("e.ts", "Control");
    await userClick(button("Stage"));
    expect(ran).toEqual([{ kind: "stage", paths: ["a.ts", "old-e.ts", "e.ts"] }]);
  });

  it("discards them", async () => {
    const { click, button, ran } = show();
    await click("a.ts");
    await click("src/d.ts", "Shift");
    expect(button("Discard").title).toBe("Discard changes to 4 files (R)");
    await userClick(button("Discard"));
    expect(ran).toEqual([{ kind: "discardFiles", paths: ["a.ts", "b.ts", "src/c.ts", "src/d.ts"] }]);
  });

  it("opens the stash window with them", async () => {
    const { click, button, onStash } = show();
    await click("a.ts", "Control");
    await click("b.ts", "Control");
    await userClick(button("Stash…"));
    expect(onStash).toHaveBeenCalledWith(["a.ts", "b.ts"]);
  });

  it("opens the stash window for everything from the panel's header, as before", async () => {
    const { onStash } = show();
    await userClick(screen.getByRole("button", { name: "Stash changes" }));
    expect(onStash).toHaveBeenCalledWith();
  });

  it("unstages them in Staged", async () => {
    const { click, button, ran, bar } = show();
    await click("one.ts", "Control", "Staged");
    await click("two.ts", "Control", "Staged");
    expect(within(bar()!).queryByRole("button", { name: "Stage" })).toBeNull();
    await userClick(button("Unstage"));
    expect(ran).toEqual([{ kind: "unstage", paths: ["one.ts", "two.ts"] }]);
  });

  it("stages all of them from the button on any of their rows, and one alone from another", async () => {
    const { click, ran, user, row } = show();
    await click("a.ts", "Control");
    await click("b.ts", "Control");
    await user.click(within(row("a.ts")).getByRole("button", { name: "Stage 2 files a.ts" }));
    await user.click(within(row("src/c.ts")).getByRole("button", { name: "Stage src/c.ts" }));
    expect(ran).toEqual([
      { kind: "stage", paths: ["a.ts", "b.ts"] },
      { kind: "stage", paths: ["src/c.ts"] },
    ]);
  });

  it("puts the buttons under the count where they don't all fit", async () => {
    const wide = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(400);
    const room = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    const { click, bar } = show();
    await click("a.ts", "Control");
    await click("b.ts", "Control");
    expect(bar()!.classList.contains("in-rows")).toBe(true);
    room.mockReturnValue(400);
    await click("src/c.ts", "Control");
    expect(bar()!.classList.contains("in-rows")).toBe(false);
    wide.mockRestore();
    room.mockRestore();
  });

  it("lets them go with the cross, or by opening a file", async () => {
    const { click, button, chosen } = show();
    await click("a.ts", "Control");
    await click("b.ts", "Control");
    await userClick(button("Clear the selection"));
    expect(chosen()).toEqual([]);
    await click("a.ts", "Control");
    await click("b.ts", "Control");
    await click("src/c.ts");
    expect(chosen()).toEqual([]);
  });

  it("lets go of files that left the list, also when they come back", async () => {
    const { click, chosen, bar, now } = show();
    await click("a.ts");
    await click("src/c.ts", "Shift");
    now({ unstaged: UNSTAGED.slice(2) });
    expect(chosen()).toEqual(["src/c.ts"]);
    now({ unstaged: [] });
    now({});
    expect(chosen()).toEqual([]);
    expect(bar()).toBeNull();
  });

  it("does nothing while something runs, and can't discard before the first commit", async () => {
    const { click, button, now, user, ran } = show();
    await click("a.ts");
    await click("b.ts", "Shift");
    now({ busy: true });
    expect([button("Stage"), button("Stash…"), button("Discard")].map((each) => each.disabled)).toEqual([true, true, true]);
    await user.keyboard("sr");
    now({ headCommit: null });
    expect([button("Stage"), button("Discard")].map((each) => each.disabled)).toEqual([false, true]);
    await user.keyboard("r");
    expect(ran).toEqual([]);
  });
});

describe("the menu for several files", () => {
  it("is for all of them on one of them, and lets them go on another", async () => {
    const { click, chosen, onFileMenu, user, row } = show();
    await click("a.ts", "Control");
    await click("b.ts", "Control");
    await user.pointer({ keys: "[MouseRight]", target: row("b.ts") });
    expect(onFileMenu.mock.lastCall![4]).toEqual([UNSTAGED[0], UNSTAGED[1]]);
    expect(chosen()).toEqual(["a.ts", "b.ts"]);
    await user.pointer({ keys: "[MouseRight]", target: row("src/c.ts") });
    expect(onFileMenu.mock.lastCall![0]).toBe(UNSTAGED[2]);
    expect(onFileMenu.mock.lastCall![4]).toBeUndefined();
    expect(chosen()).toEqual([]);
  });

  it("is the file's own when only one is selected", async () => {
    const { click, onFileMenu, user, row } = show();
    await click("a.ts", "Control");
    await user.pointer({ keys: "[MouseRight]", target: row("a.ts") });
    expect(onFileMenu.mock.lastCall![4]).toBeUndefined();
  });
});

describe("selecting several files with the keyboard", () => {
  it("stages with S, unstages with U and discards with R", async () => {
    const { click, user, ran } = show();
    await click("a.ts", "Control");
    await click("b.ts", "Control");
    await user.keyboard("us");
    await user.keyboard("r");
    await click("one.ts", "Control", "Staged");
    await click("two.ts", "Control", "Staged");
    await user.keyboard("su");
    expect(ran.map((action) => action.kind)).toEqual(["stage", "discardFiles", "unstage"]);
  });

  it("leaves the keys alone with one file selected, while typing, with a menu open, or with other keys held", async () => {
    const { click, user, ran, chosen } = show();
    await click("a.ts", "Control");
    await user.keyboard("r");
    await click("b.ts", "Control");
    await user.type(screen.getByRole("textbox", { name: "Commit summary" }), "rs{Escape}");
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{Control>}r{/Control}{Shift>}R{/Shift}{Alt>}r{/Alt}");
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    await user.keyboard("r{Escape}");
    menu.remove();
    expect(ran).toEqual([]);
    expect(chosen()).toEqual(["a.ts", "b.ts"]);
  });

  it("leaves them to lines chosen in a file's changes", async () => {
    const { click, user, ran, chosen } = show();
    await click("a.ts", "Control");
    await click("b.ts", "Control");
    const view = document.body.appendChild(document.createElement("div"));
    view.className = "diff-view";
    view.innerHTML = '<div class="line-bar"></div>';
    await user.keyboard("r{Escape}");
    expect(ran).toEqual([]);
    expect(chosen()).toEqual(["a.ts", "b.ts"]);
    view.innerHTML = "";
    await user.keyboard("r");
    expect(ran).toHaveLength(1);
  });

  it("lets go with Esc, before anything else closes", async () => {
    const { click, user, chosen } = show();
    // As the view of a file's changes listens, opened after the list.
    const closed = vi.fn();
    window.addEventListener("keydown", closed, true);
    await click("a.ts");
    await click("b.ts", "Shift");
    closed.mockClear();
    await user.keyboard("{Escape}");
    expect(chosen()).toEqual([]);
    expect(closed).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(closed).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", closed, true);
  });

  it("selects every file in the list with Ctrl+A", async () => {
    const { click, user, chosen } = show();
    await click("b.ts");
    await user.keyboard("{Control>}a{/Control}");
    expect(chosen()).toEqual(["a.ts", "b.ts", "src/c.ts", "src/d.ts", "e.ts"]);
  });

  it("selects the file it's on with Ctrl or Shift, and Space or Enter", async () => {
    const { user, row, chosen, onOpenFile } = show();
    row("a.ts").focus();
    await user.keyboard("{Control>} {/Control}");
    row("src/c.ts").focus();
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(chosen()).toEqual(["a.ts", "b.ts", "src/c.ts"]);
    expect(onOpenFile).not.toHaveBeenCalled();
  });
});

describe("selecting files in the tree and the filter", () => {
  it("selects a folder's files with Ctrl, and opens the menu for them on it", async () => {
    localStorage.setItem("tributary.files.layout", JSON.stringify("tree"));
    const { user, chosen, bar, onFileMenu } = show();
    const folder = screen.getByRole("button", { name: /^src/ });
    await user.keyboard("{Control>}");
    await user.click(folder);
    await user.keyboard("{/Control}");
    expect(folder.getAttribute("aria-expanded")).toBe("true");
    expect(folder.closest("li")!.className).toContain("chosen");
    expect(bar()!.textContent).toContain("2 files");
    expect(chosen().filter(Boolean)).toEqual(["src/c.ts", "src/d.ts"]);
    await user.pointer({ keys: "[MouseRight]", target: folder });
    expect(onFileMenu.mock.lastCall![4]).toEqual([UNSTAGED[2], UNSTAGED[3]]);
    await user.click(folder);
    expect(folder.getAttribute("aria-expanded")).toBe("false");
  });

  it("does something only to the selected files a filter leaves", async () => {
    const many = Array.from({ length: 40 }, (_, n) => change(`${n % 2 ? "art" : "code"}/file${n}.ts`));
    const { click, user, bar, button, ran } = show({ unstaged: many });
    await click("code/file0.ts");
    await user.keyboard("{Control>}a{/Control}");
    expect(bar()!.textContent).toContain("40 files");
    await user.type(screen.getByRole("textbox", { name: "Filter files by name or folder" }), "art/file1");
    expect(bar()!.textContent).toContain("6 files");
    await userClick(button("Discard"));
    expect((ran[0] as { paths: string[] }).paths).toEqual(["art/file1.ts", "art/file11.ts", "art/file13.ts", "art/file15.ts", "art/file17.ts", "art/file19.ts"]);
  });
});

/** A press on a button, by someone else than the one holding keys in the list. */
const userClick = (button: HTMLElement) => person().click(button);
