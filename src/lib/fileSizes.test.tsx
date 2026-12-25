// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiffSource, FileChange, FileSize } from "../api";
import { act, later, render, waitFor } from "../test/interface";
import { isLargeOutsideLfs, readFileSizes, totalSize, useFileSizes, type FileSizes } from "./fileSizes";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("../api/invoke", async (original) => ({ ...(await original<typeof import("../api/invoke")>()), invoke }));

const size = (before: number | null, after: number | null, lfs = false): FileSize => ({ before, after, lfs });
const change = (path: string): FileChange => ({ path, oldPath: null, status: "modified" });
const UNSTAGED: DiffSource = { kind: "unstaged" };
// Each test has commits of its own: their sizes are kept from one to the next.
let count = 0;
const commit = (): DiffSource => ({ kind: "commit", id: `c${count++}` });

let shown: FileSizes | null;
function Sizes({ source, files }: { source: DiffSource | null; files?: FileChange[] }) {
  shown = useFileSizes("/work/game", source, files);
  return null;
}

beforeEach(() => {
  localStorage.clear();
  shown = null;
  invoke.mockReset().mockResolvedValue({});
});

describe("the sizes of a list's files", () => {
  it("are read once the files are known, and are being read until then", async () => {
    const answer = later<Record<string, FileSize>>();
    invoke.mockReturnValue(answer.promise);
    const source = commit();
    const { rerender } = render(<Sizes source={source} />);
    expect(shown).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    rerender(<Sizes source={source} files={[change("a.umap")]} />);
    expect(shown).toMatchObject({ reading: true, of: new Map() });
    // A commit knows its own files: they aren't sent.
    expect(invoke).toHaveBeenCalledExactlyOnceWith("file_sizes", { path: "/work/game", source, files: [] });
    await act(async () => answer.resolve({ "a.umap": size(1, 2) }));
    expect(shown).toMatchObject({ reading: false, of: new Map([["a.umap", size(1, 2)]]) });
  });

  it("are kept for a commit seen before", async () => {
    const [first, second] = [commit(), commit()];
    const files = [change("a.umap")];
    invoke.mockImplementation((_: string, { source }: { source: { id: string } }) => Promise.resolve({ "a.umap": size(null, source.id === (first as { id: string }).id ? 1 : 2) }));
    const { rerender } = render(<Sizes source={first} files={files} />);
    await waitFor(() => expect(shown?.of.get("a.umap")?.after).toBe(1));
    rerender(<Sizes source={second} files={files} />);
    // Never one commit's sizes for another's files.
    expect(shown).toMatchObject({ reading: true, of: new Map() });
    await waitFor(() => expect(shown?.of.get("a.umap")?.after).toBe(2));
    rerender(<Sizes source={first} files={[...files]} />);
    expect(shown).toMatchObject({ reading: false });
    expect(shown?.of.get("a.umap")?.after).toBe(1);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("leave out an answer for a commit no longer shown", async () => {
    const slow = later<Record<string, FileSize>>();
    invoke.mockReturnValueOnce(slow.promise).mockResolvedValue({ "a.umap": size(null, 2) });
    const files = [change("a.umap")];
    const { rerender } = render(<Sizes source={commit()} files={files} />);
    rerender(<Sizes source={commit()} files={files} />);
    await waitFor(() => expect(shown?.of.get("a.umap")?.after).toBe(2));
    await act(async () => slow.resolve({ "a.umap": size(null, 1) }));
    expect(shown?.of.get("a.umap")?.after).toBe(2);
  });

  it("are read again when your changes are, showing the ones from before until then", async () => {
    invoke.mockResolvedValueOnce({ "a.umap": size(1, 2) });
    const files = [change("a.umap")];
    const { rerender } = render(<Sizes source={UNSTAGED} files={files} />);
    await waitFor(() => expect(shown?.reading).toBe(false));
    // Drawn again for something else: nothing to read.
    rerender(<Sizes source={{ kind: "unstaged" }} files={files} />);
    expect(invoke).toHaveBeenCalledTimes(1);
    const again = later<Record<string, FileSize>>();
    invoke.mockReturnValueOnce(again.promise);
    const now = [change("a.umap"), change("b.umap")];
    rerender(<Sizes source={UNSTAGED} files={now} />);
    expect(invoke).toHaveBeenLastCalledWith("file_sizes", { path: "/work/game", source: UNSTAGED, files: now });
    expect(shown).toMatchObject({ reading: true, of: new Map([["a.umap", size(1, 2)]]) });
    await act(async () => again.resolve({ "a.umap": size(1, 3), "b.umap": size(null, 4) }));
    expect(shown?.reading).toBe(false);
    expect(shown?.of.get("a.umap")).toEqual(size(1, 3));
  });

  it("are asked for once by two places showing the same list", async () => {
    invoke.mockResolvedValue({ "a.umap": size(1, 2) });
    const files = [change("a.umap")];
    render(<Sizes source={UNSTAGED} files={files} />);
    expect(await readFileSizes("/work/game", UNSTAGED, files)).toEqual(new Map([["a.umap", size(1, 2)]]));
    const source = commit();
    const [one, other] = await Promise.all([readFileSizes("/work/game", source), readFileSizes("/work/game", source)]);
    expect(one).toBe(other);
    expect(await readFileSizes("/work/game", source)).toBe(one);
    expect(invoke).toHaveBeenCalledTimes(2);
    // Read again, your changes are another list. Staged ones always were.
    await readFileSizes("/work/game", UNSTAGED, [...files]);
    await readFileSizes("/work/game", { kind: "staged" }, files);
    expect(invoke).toHaveBeenCalledTimes(4);
  });

  it("are asked for again after they couldn't be read", async () => {
    const source = commit();
    invoke.mockRejectedValueOnce(new Error("busy")).mockResolvedValue({ "a.umap": size(1, 2) });
    await expect(readFileSizes("/work/game", source)).rejects.toThrow("busy");
    expect((await readFileSizes("/work/game", source)).size).toBe(1);
  });

  it("aren't asked for when there are no files, and a failure leaves the list without them", async () => {
    const { rerender } = render(<Sizes source={UNSTAGED} files={[]} />);
    expect(shown).toMatchObject({ reading: false, of: new Map() });
    expect(invoke).not.toHaveBeenCalled();
    invoke.mockRejectedValue(new Error("gone"));
    rerender(<Sizes source={UNSTAGED} files={[change("a.umap")]} />);
    expect(shown?.reading).toBe(true);
    await waitFor(() => expect(shown?.reading).toBe(false));
    expect(shown?.of.size).toBe(0);
  });

  it("stand out from the size chosen in Settings", () => {
    const { unmount } = render(<Sizes source={UNSTAGED} files={[]} />);
    expect(shown?.large).toBe(10_000_000);
    unmount();
    localStorage.setItem("tributary.files.largeMB", "50");
    render(<Sizes source={UNSTAGED} files={[]} />);
    expect(shown?.large).toBe(50_000_000);
  });
});

it("adds up the files as they are now", () => {
  const sizes: FileSizes = { of: new Map([["a", size(5, 10)], ["gone", size(7, null)], ["b", size(null, 1)]]), reading: false, large: 1 };
  expect(totalSize(["a", "gone", "b", "unknown"].map(change), sizes)).toBe(11);
  expect(totalSize([change("a")], sizes)).toBe(10);
  expect(totalSize([change("a")], null)).toBe(0);
});

it("knows which files are too big for git", () => {
  expect(isLargeOutsideLfs(size(null, 10), 10)).toBe(true);
  expect(isLargeOutsideLfs(size(null, 9), 10)).toBe(false);
  expect(isLargeOutsideLfs(size(null, 10, true), 10)).toBe(false);
  // Deleted: it's a warning no more.
  expect(isLargeOutsideLfs(size(10, null), 10)).toBe(false);
});
