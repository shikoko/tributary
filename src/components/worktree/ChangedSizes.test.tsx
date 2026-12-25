// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiffSource, FileChange, FileSize, RepoSnapshot, WorktreeStatus } from "../../api";
import type { Comparing } from "../../app/useComparison";
import { person, render, screen, waitFor, within } from "../../test/interface";
import { ComparePanel } from "../ComparePanel";
import { EMPTY_DRAFT, WorktreeDetailsPanel } from "../WorktreeDetails";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("../../api/invoke", async (original) => ({ ...(await original<typeof import("../../api/invoke")>()), invoke }));

const MB = 1_000_000;
const change = (path: string, status: FileChange["status"] = "modified"): FileChange => ({ path, oldPath: null, status });
const size = (before: number | null, after: number | null, lfs = false): FileSize => ({ before, after, lfs });

/** What the app reads for each kind of list. */
let sizes: Partial<Record<DiffSource["kind"], Record<string, FileSize>>>;
const asked = () => invoke.mock.calls.filter(([command]) => command === "file_sizes").map(([, args]) => args as { source: DiffSource; files: FileChange[] });

beforeEach(() => {
  localStorage.clear();
  sizes = {};
  invoke.mockReset().mockImplementation((command: string, args: { source: DiffSource }) => {
    if (command === "commit_template") return Promise.resolve({ text: null });
    if (command === "file_sizes") return Promise.resolve(sizes[args.source.kind] ?? {});
    return Promise.reject(new Error("not in this test"));
  });
});

const panel = (worktree: WorktreeStatus | null, busy = false) => (
  <WorktreeDetailsPanel
    snapshot={{ path: "/work/game", bare: false, headBranch: "main", headCommit: "a".repeat(40), operation: null, worktree, upstream: null, lastFetched: null, squashMessage: null } as unknown as RepoSnapshot}
    run={() => Promise.resolve(true)}
    busy={busy}
    draft={EMPTY_DRAFT}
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
    overlaps={[]}
    onShowCommit={() => {}}
  />
);

const heading = (name: string) => screen.getByRole("heading", { name: new RegExp(`^${name}`) });
const row = (name: string, path: string) => within(heading(name).closest("section")!).getByTitle(new RegExp(`: ${path}$`));

describe("the sizes of your changes", () => {
  const Intro = "Content/Cinematics/Intro.mp4";
  const Dock = "Content/Maps/Dock.umap";
  const worktree: WorktreeStatus = { staged: [change(Dock)], unstaged: [change(Dock), change(Intro, "untracked"), change("Content/Old.uasset", "deleted")], conflicts: [] };

  it("are each list's own, with how big its files are together after how many there are", async () => {
    sizes = {
      staged: { [Dock]: size(2 * MB, 3 * MB, true) },
      unstaged: { [Dock]: size(3 * MB, 5 * MB, true), [Intro]: size(null, 212 * MB), "Content/Old.uasset": size(8 * MB, null) },
    };
    render(panel(worktree));
    // The files are there first.
    expect(row("Staged", Dock).textContent).toContain("Dock.umap");
    await waitFor(() => expect(row("Staged", Dock).textContent).toContain("2 MB →3 MB"));
    expect(row("Unstaged", Dock).textContent).toContain("3 MB →5 MB");
    expect(heading("Staged").textContent).toContain("1 file · 3 MB");
    // A deleted one counts for nothing.
    expect(heading("Unstaged").textContent).toContain("3 files · 217 MB");
    expect(document.querySelectorAll(".file-size.heavy")).toHaveLength(1);
    expect(row("Unstaged", Intro).querySelector(".file-size.heavy")).toBeTruthy();
  });

  it("add up in the tree's folders", async () => {
    sizes = { unstaged: { [Dock]: size(3 * MB, 5 * MB), [Intro]: size(null, 212 * MB) } };
    render(panel({ ...worktree, staged: [] }));
    await person().click(screen.getByRole("button", { name: "Tree" }));
    const folders = [...document.querySelectorAll(".file-folder")].map((folder) => [folder.querySelector(".file-folder-name")!.textContent, folder.querySelector(".file-folder-counts")!.textContent]);
    expect(folders).toEqual([
      ["Content", "+1~1−1217 MB"],
      ["Cinematics", "+1"],
      ["Maps", "~1"],
    ]);
    // In its folder, a file's second line has only its size.
    expect(row("Unstaged", Dock).querySelector(".file-line.under")!.textContent).toBe("3 MB →5 MB");
  });

  it("are read again with the working tree, not each time the panel is drawn", async () => {
    // Read just now: the files are in new arrays.
    const read = { ...worktree, staged: [...worktree.staged], unstaged: [...worktree.unstaged] };
    const { rerender } = render(panel(read));
    await waitFor(() => expect(asked()).toHaveLength(2));
    expect(asked().map(({ source, files }) => [source.kind, files.length])).toEqual([["staged", 1], ["unstaged", 3]]);
    rerender(panel(read, true));
    expect(asked()).toHaveLength(2);
    rerender(panel({ ...read, unstaged: [change(Dock)] }));
    await waitFor(() => expect(asked()).toHaveLength(3));
    expect(asked()[2]).toEqual({ path: "/work/game", source: { kind: "unstaged" }, files: [change(Dock)] });
  });

  it("aren't asked for while nothing's changed", () => {
    const { rerender } = render(panel(null));
    rerender(panel({ staged: [], unstaged: [], conflicts: [] }));
    expect(asked()).toEqual([]);
  });
});

describe("the sizes in a comparison", () => {
  const comparing = (base: string | null) =>
    ({
      repoPath: "/work/game",
      key: `from ${base}`,
      request: { from: { id: "a1", label: "main" }, to: { id: "b2", label: "feature/dock" }, split: true },
      comparison: { base, files: [change("Dock.umap"), change("Quay.umap", "added")], onlyFrom: 0, onlyTo: 2, splitAt: base },
      error: null,
      close: () => {},
    }) as unknown as Comparing;
  const compare = (base: string | null) => render(<ComparePanel comparing={comparing(base)} onOpenFile={() => {}} isShown={() => false} onSelect={() => {}} hasCommit={() => false} history={{ showing: false, onShow: () => {}, onClose: () => {} }} />);

  it("are between where the two split and the second one", async () => {
    sizes = { range: { "Dock.umap": size(1 * MB, 4 * MB), "Quay.umap": size(null, 2 * MB) } };
    compare("base1");
    await waitFor(() => expect(document.querySelector(".compare-files-head")!.textContent).toContain("2 different files6 MB"));
    expect(asked()).toEqual([{ path: "/work/game", source: { kind: "range", from: "base1", to: "b2" }, files: [] }]);
    expect(screen.getByTitle("Modified: Dock.umap").textContent).toContain("1 MB →4 MB");
  });

  it("are left out for two histories with nothing in common", () => {
    compare(null);
    expect(asked()).toEqual([]);
    expect(screen.getByTitle("Modified: Dock.umap").className).not.toContain("sized");
  });
});
