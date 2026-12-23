// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileChange, FileSize, Lock } from "../api";
import { ActorNames } from "../lib/actorNames";
import { FileSizesShown, type FileSizes } from "../lib/fileSizes";
import type { FolderRow } from "../lib/fileTree";
import { render, screen } from "../test/interface";
import { FileLine, FolderLine } from "./FileLine";
import { FileList, rowAt, rowTops } from "./FileList";

const MB = 1_000_000;
const size = (before: number | null, after: number | null, lfs = false): FileSize => ({ before, after, lfs });
const sizes = (of: Record<string, FileSize>, more: Partial<FileSizes> = {}): FileSizes => ({ of: new Map(Object.entries(of)), reading: false, large: 10 * MB, ...more });
const change = (path: string, status: FileChange["status"] = "modified"): FileChange => ({ path, oldPath: null, status });

const row = () => document.querySelector<HTMLElement>(".file")!;
const line = (which: "" | ".under") => row().querySelector(`.file-line${which}`)?.textContent;

beforeEach(() => localStorage.clear());

/** One file, in a list that shows sizes. */
function show(file: FileChange, shown: FileSizes | null, props: Partial<Parameters<typeof FileLine>[0]> = {}) {
  return render(
    <FileSizesShown.Provider value={shown}>
      <FileLine file={file} {...props} />
    </FileSizesShown.Provider>,
  );
}

describe("a file's size", () => {
  const Harbour = change("Content/Maps/Harbour.umap");
  const at = (each: FileSize, more?: Partial<FileSizes>) => sizes({ [Harbour.path]: each }, more);

  it("goes from the old one to the new one below the name, before its folder", () => {
    show(Harbour, at(size(1.2 * MB, 1.3 * MB)));
    expect(line("")).toBe("Harbour.umap");
    expect(line(".under")).toBe("1.2 MB →1.3 MBContent/Maps");
    expect(row().className).toContain("sized");
  });

  it("is said once when the change is too small to see", () => {
    show(Harbour, at(size(1_200_001, 1_200_002)), { depth: 1 });
    expect(line(".under")).toBe("1.2 MB");
  });

  it("is the new one alone for a new file, and the old one struck through for a deleted one", () => {
    const { unmount } = show({ ...Harbour, status: "added" }, at(size(null, 0)), { depth: 1 });
    expect(line(".under")).toBe("0 bytes");
    unmount();
    show({ ...Harbour, status: "deleted" }, at(size(8.2 * MB, null)), { depth: 1 });
    expect(row().querySelector("s")!.textContent).toBe("8.2 MB");
  });

  it("stands out when it's big and Git LFS doesn't store it", () => {
    const heavy = () => row().querySelector(".file-size.heavy");
    const first = show(Harbour, at(size(null, 212 * MB)));
    expect(heavy()?.querySelector("svg")).toBeTruthy();
    expect((heavy() as HTMLElement).title).toBe("Harbour.umap (212 MB) isn't stored with Git LFS.");
    first.unmount();
    const second = show(Harbour, at(size(null, 212 * MB, true)));
    expect(heavy()).toBeNull();
    second.unmount();
    show(Harbour, at(size(null, 212 * MB), { large: 500 * MB }));
    expect(heavy()).toBeNull();
  });

  it("has an actor's class and level after it, and its lock beside the name", () => {
    const lock: Lock = { id: "1", path: Harbour.path, owner: "rosa", lockedAt: null, mine: false };
    render(
      <ActorNames.Provider value={new Map([[Harbour.path, { label: "Harbour lantern 5", class: "PointLight", level: "Maps/Harbour" }]])}>
        <FileSizesShown.Provider value={at(size(null, 82_000))}>
          <FileLine file={Harbour} depth={2} lock={lock} />
        </FileSizesShown.Provider>
      </ActorNames.Provider>,
    );
    expect(line("")).toBe("Harbour lantern 5rosa");
    expect(line(".under")).toBe("82 KBPointLight · Maps/Harbour");
  });

  it("has its line kept for it while it's read, and only then", () => {
    const { unmount } = show(Harbour, sizes({}, { reading: true }), { depth: 1 });
    expect(line(".under")).toBe("");
    unmount();
    // A submodule has none: its name's in the middle.
    const submodule = show(change("vendor"), sizes({}), { depth: 1 });
    expect(line(".under")).toBeUndefined();
    submodule.unmount();
    // In a list without sizes, a file is one line, its folder beside its name.
    show(Harbour, null);
    expect(row().className).not.toContain("sized");
    expect(row().querySelector(".file-line")).toBeNull();
    expect(row().textContent).toMatch(/Harbour\.umapContent\/Maps$/);
  });
});

describe("a folder", () => {
  const folder = (more: Partial<FolderRow>): FolderRow => ({ kind: "folder", path: "Content", name: "Content", depth: 0, open: true, counts: { added: 7, changed: 5, deleted: 1 }, bytes: 307 * MB, ...more });
  const said = () => {
    const button = screen.getByRole("button");
    return document.getElementById(button.getAttribute("aria-describedby")!)!.textContent;
  };

  it("has its counts beside its name, then how big the files in it are together", () => {
    render(<FolderLine row={folder({})} onToggle={() => {}} />);
    const name = document.querySelector(".file-folder-name")!;
    expect(name.nextElementSibling!.className).toBe("file-folder-counts");
    expect(name.nextElementSibling!.textContent).toBe("+7~5−1307 MB");
    expect(said()).toBe("7 added, 5 changed, 1 deleted, 307 MB");
  });

  it("leaves the size to its file when there's only one, or when it isn't known", () => {
    const { unmount } = render(<FolderLine row={folder({ counts: { added: 1, changed: 0, deleted: 0 } })} onToggle={() => {}} />);
    expect(document.querySelector(".file-folder-counts")!.textContent).toBe("+1");
    unmount();
    render(<FolderLine row={folder({ bytes: 0 })} onToggle={() => {}} />);
    expect(document.querySelector(".file-folder-counts")!.textContent).toBe("+7~5−1");
    expect(said()).toBe("7 added, 5 changed, 1 deleted");
  });
});

describe("a long list", () => {
  it("knows where each row is, folders lower than files with their sizes", () => {
    const tops = rowTops(["folder", "file", "file", "folder", "file"], (item) => item === "file");
    expect(tops).toEqual([0, 26, 68, 110, 136, 178]);
    expect([-500, 0, 25, 26, 67, 68, 135, 136, 177, 178, 9000].map((y) => rowAt(tops, y))).toEqual([0, 0, 0, 1, 1, 2, 3, 4, 4, 5, 5]);
    expect(rowAt([0], 40)).toBe(0);
  });

  it("is as high as all its rows, whichever are drawn", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const items = Array.from({ length: 1000 }, (_, n) => n);
    // Every tenth one is a folder.
    const isFolder = (n: number) => n % 10 === 0;
    const list = (shown: FileSizes | null) => (
      <FileSizesShown.Provider value={shown}>
        <FileList items={items} keyOf={String} isFolder={isFolder} render={(n) => <li className="row">{n}</li>} />
      </FileSizesShown.Provider>
    );
    const height = (sized: boolean) => {
      const drawn = [...document.querySelectorAll(".row")].map((each) => Number(each.textContent));
      const spacers = [...document.querySelectorAll<HTMLElement>(".file-spacer")].reduce((total, each) => total + parseFloat(each.style.height), 0);
      expect(drawn.length).toBeLessThan(200);
      return spacers + drawn.reduce((total, n) => total + (sized && !isFolder(n) ? 42 : 26), 0);
    };
    const { rerender } = render(list(sizes({})));
    expect(height(true)).toBe(100 * 26 + 900 * 42);
    rerender(list(null));
    expect(height(false)).toBe(1000 * 26);
    vi.unstubAllGlobals();
  });
});
