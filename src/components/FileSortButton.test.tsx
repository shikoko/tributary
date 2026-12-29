// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiffSource, FileChange, FileSize, RepoSnapshot } from "../api";
import { ActorNames } from "../lib/actorNames";
import { FileSizesShown, type FileSizes } from "../lib/fileSizes";
import type { FileSort } from "../lib/fileSort";
import { person, render, screen, waitFor, within } from "../test/interface";
import { ComparedFiles } from "./ComparedFiles";
import { EMPTY_DRAFT, WorktreeDetailsPanel } from "./WorktreeDetails";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("../api/invoke", async (original) => ({ ...(await original<typeof import("../api/invoke")>()), invoke }));

const NOW = Math.floor(Date.now() / 1000);
const change = (path: string, status: FileChange["status"] = "modified"): FileChange => ({ path, oldPath: null, status });
const size = (after: number, changedAt?: number): FileSize => ({ before: null, after, lfs: true, changedAt });

/** Twelve files: 1.txt is the smallest and changed last, 12.txt the biggest and changed first. */
const many = () => Array.from({ length: 12 }, (_, n) => change(`Files/${n + 1}.txt`)).sort((a, b) => (a.path < b.path ? -1 : 1));
const SIZES: Record<string, FileSize> = Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`Files/${n + 1}.txt`, size((n + 1) * 1000, NOW - (n + 1) * 60)]));
const BY_NAME = Array.from({ length: 12 }, (_, n) => `${n + 1}.txt`);

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
  invoke.mockReset().mockImplementation((command: string, args: { source: DiffSource }) => {
    if (command === "commit_template") return Promise.resolve({ text: null });
    if (command === "file_sizes") return Promise.resolve(args.source.kind === "unstaged" ? SIZES : {});
    return Promise.reject(new Error("not in this test"));
  });
});

const names = (of: ParentNode = document) => [...of.querySelectorAll(".file:not(.file-folder) .file-name")].map((name) => name.textContent);
const chosen = () => JSON.parse(localStorage.getItem("tributary.files.sort") ?? "null") as FileSort | null;
const choose = (sort: FileSort) => localStorage.setItem("tributary.files.sort", JSON.stringify(sort));
const button = () => screen.getByRole("button", { name: /^Sort the files/ });
const items = () => within(screen.getByRole("menu")).getAllByRole("menuitemcheckbox");
const ticked = () => items().filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent);
async function pick(name: string) {
  await person().click(button());
  await person().click(within(screen.getByRole("menu")).getByRole("menuitemcheckbox", { name }));
}

function worktree(unstaged: FileChange[], staged: FileChange[] = []) {
  const onOpenFile = vi.fn();
  render(
    <WorktreeDetailsPanel
      snapshot={{ path: "/work/game", bare: false, headBranch: "main", headCommit: "a".repeat(40), operation: null, worktree: { staged, unstaged, conflicts: [] }, upstream: null, lastFetched: null, squashMessage: null } as unknown as RepoSnapshot}
      run={() => Promise.resolve(true)}
      busy={false}
      draft={EMPTY_DRAFT}
      onDraft={() => {}}
      onStash={() => {}}
      onShelve={() => {}}
      onDiscard={() => {}}
      onClose={() => {}}
      lockOf={() => undefined}
      onFileMenu={() => {}}
      onOpenFile={onOpenFile}
      isShown={() => false}
      checks={null}
      canLock={false}
      overlaps={[]}
      onShowCommit={() => {}}
    />,
  );
  return { onOpenFile };
}

function compared(files: FileChange[], sizes: Record<string, FileSize> = {}) {
  const shown: FileSizes = { of: new Map(Object.entries(sizes)), reading: false, large: 1e9 };
  render(
    <ActorNames.Provider value={new Map()}>
      <FileSizesShown.Provider value={shown}>
        <ComparedFiles files={files} actors={new Map()} query="" onQuery={() => {}} onOpenFile={() => {}} isShown={() => false} />
      </FileSizesShown.Provider>
    </ActorNames.Provider>,
  );
}

describe("sorting your changes", () => {
  it("starts by path, and puts the biggest first when that's picked", async () => {
    worktree(many());
    expect(names()).toEqual(many().map((file) => file.path.slice(6)));
    expect(button().textContent).toBe("Path");
    await pick("Size");
    await waitFor(() => expect(names()).toEqual([...BY_NAME].reverse()));
    expect(button().textContent).toBe("Size");
    expect(button().getAttribute("aria-label")).toBe("Sort the files: Size");
    expect(chosen()).toEqual({ by: "size", reversed: false });
    await pick("Smallest first");
    expect(names()).toEqual(BY_NAME);
    expect(chosen()).toEqual({ by: "size", reversed: true });
  });

  it("says in its menu what they can go by, which it is, and which way round", async () => {
    worktree(many());
    await person().click(button());
    expect(items().map((item) => item.textContent)).toEqual(["Path", "Name", "Size", "Type", "Status", "Last changed", "A to Z", "Z to A"]);
    expect(ticked()).toEqual(["Path", "A to Z"]);
    await person().keyboard("{Escape}");
    await pick("Last changed");
    await person().click(button());
    expect(items().slice(6).map((item) => item.textContent)).toEqual(["Newest first", "Oldest first"]);
    expect(ticked()).toEqual(["Last changed", "Newest first"]);
    await person().keyboard("{Escape}");
    // Statuses have an order of their own.
    await pick("Status");
    await person().click(button());
    expect(ticked()).toEqual(["Status"]);
    expect(items()).toHaveLength(6);
  });

  it("starts another order from its usual start, and keeps the way round when the same one's picked", async () => {
    choose({ by: "name", reversed: true });
    worktree(many());
    expect(names()).toEqual([...BY_NAME].reverse());
    await pick("Name");
    expect(chosen()).toEqual({ by: "name", reversed: true });
    await pick("Type");
    expect(chosen()).toEqual({ by: "type", reversed: false });
  });

  it("goes by when they last changed, and says when that was", async () => {
    choose({ by: "time", reversed: false });
    worktree(many());
    await waitFor(() => expect(names()).toEqual(BY_NAME));
    const first = document.querySelector(".file .file-when") as HTMLElement;
    expect(first.textContent).toBe("1 min. ago");
    expect(first.title).toMatch(/\d/);
    await pick("Size");
    expect(document.querySelector(".file-when")).toBeNull();
  });

  it("is one choice for what's staged and what isn't", () => {
    choose({ by: "name", reversed: true });
    worktree(many().slice(0, 8), many().slice(8));
    const [staged, unstaged] = [...document.querySelectorAll("section.files")].map((section) => names(section));
    expect(staged).toEqual(["9.txt", "8.txt", "7.txt", "6.txt"]);
    expect(unstaged[0]).toBe("12.txt");
  });

  it("isn't there for a few files, which stay by path", () => {
    choose({ by: "name", reversed: true });
    const few = many().slice(0, 10);
    worktree(few);
    expect(screen.queryByRole("button", { name: /^Sort the files/ })).toBeNull();
    expect(screen.queryByLabelText("Filter files by name or folder")).toBeNull();
    expect(names()).toEqual(few.map((file) => file.path.slice(6)));
  });

  it("sorts what the filter leaves", async () => {
    choose({ by: "size", reversed: false });
    worktree(many());
    await waitFor(() => expect(names()[0]).toBe("12.txt"));
    await person().type(screen.getByLabelText("Filter files by name or folder"), "1");
    expect(names()).toEqual(["12.txt", "11.txt", "10.txt", "1.txt"]);
  });

  it("selects the files between two as they're shown", async () => {
    choose({ by: "name", reversed: false });
    worktree(many());
    const rows = () => [...document.querySelectorAll<HTMLElement>(".file")];
    await person().click(rows()[0]);
    const holding = person();
    await holding.keyboard("{Shift>}");
    await holding.click(rows()[2]);
    await holding.keyboard("{/Shift}");
    expect(names([...document.querySelectorAll(".file.chosen")].reduce((all, row) => (all.append(row.cloneNode(true)), all), document.createElement("div")))).toEqual(["1.txt", "2.txt", "3.txt"]);
  });
});

describe("sorting a tree", () => {
  beforeEach(() => localStorage.setItem("tributary.files.layout", JSON.stringify("tree")));

  it("is by name instead of by path, which would be the same", async () => {
    worktree(many());
    expect(button().textContent).toBe("Name");
    await person().click(button());
    expect(items()[0].textContent).toBe("Name");
    expect(ticked()).toEqual(["Name", "A to Z"]);
  });

  it("turns round when Z to A is picked", async () => {
    worktree(many());
    expect(names()).toEqual(BY_NAME);
    await pick("Z to A");
    expect(names()).toEqual([...BY_NAME].reverse());
  });
});

describe("sorting the files between two commits", () => {
  it("can't go by when they last changed: git doesn't keep it", async () => {
    choose({ by: "time", reversed: true });
    compared(many(), SIZES);
    expect(names()).toEqual(many().map((file) => file.path.slice(6)));
    expect(button().textContent).toBe("Path");
    await person().click(button());
    expect(items().map((item) => item.textContent)).not.toContain("Last changed");
    // Your own changes still go by it.
    expect(chosen()).toEqual({ by: "time", reversed: true });
  });

  it("follows the order chosen for your changes", () => {
    choose({ by: "size", reversed: false });
    compared(many(), SIZES);
    expect(names()).toEqual([...BY_NAME].reverse());
  });
});
