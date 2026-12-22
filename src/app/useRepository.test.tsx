// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RepoSnapshot, WorktreeStatus } from "../api";
import { act, later } from "../test/interface";
import { useRepository, type RepositoryEvents } from "./useRepository";

const api = vi.hoisted(() => ({ openRepository: vi.fn(), uncommittedChanges: vi.fn() }));
vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), ...api, startupFolders: async () => [] }));
vi.mock("./window", () => ({ setWindowTitle: () => {} }));

const changes = (...staged: string[]) => ({ staged: staged.map((path) => ({ path, oldPath: null, status: "modified" })), unstaged: [] }) as unknown as WorktreeStatus;
const snapshot = (more: Partial<RepoSnapshot> = {}) =>
  ({ path: "/game", name: "game", headBranch: "main", commits: [{ id: "c1" }], paths: [], only: [], worktree: changes("a.txt"), ...more }) as unknown as RepoSnapshot;

const events = { opened: vi.fn(), shown: vi.fn(), closed: vi.fn(), notify: vi.fn() } satisfies RepositoryEvents;

/** The repository on screen, with everything about it loaded. */
async function opened(first = snapshot()) {
  api.openRepository.mockResolvedValue(first);
  const { result } = renderHook(() =>
    useRepository({ setTabs: () => {}, setActiveTab: () => {}, firstParentOnly: false, onlyPaths: { current: first.paths }, onlyIds: { current: [] }, events }),
  );
  await act(() => result.current.load("/game", "refresh"));
  expect(result.current.snapshot).toBe(first);
  api.openRepository.mockClear();
  events.shown.mockClear();
  return result;
}

describe("reading only the uncommitted changes again", () => {
  beforeEach(() => {
    localStorage.clear();
    for (const fake of [api.openRepository, api.uncommittedChanges, ...Object.values(events)]) fake.mockReset();
  });

  it("puts them in place of the ones shown, and loads nothing else", async () => {
    const first = snapshot();
    const repo = await opened(first);
    const answer = later<WorktreeStatus | null>();
    api.uncommittedChanges.mockReturnValue(answer.promise);
    let done!: Promise<void>;
    act(() => {
      done = repo.current.loadChanges("/game");
    });
    expect(repo.current.busy).toEqual({ kind: "refresh" });
    expect(repo.current.blockFocusRefresh.current).toBe(true);
    await act(async () => {
      answer.resolve(changes("a.txt", "b.txt"));
      await done;
    });
    expect(api.uncommittedChanges).toHaveBeenCalledExactlyOnceWith("/game");
    expect(api.openRepository).not.toHaveBeenCalled();
    expect(repo.current.snapshot).toEqual({ ...first, worktree: changes("a.txt", "b.txt") });
    // The history is the one that was there, so it isn't drawn again.
    expect(repo.current.snapshot?.commits).toBe(first.commits);
    expect(events.shown).toHaveBeenCalledExactlyOnceWith(repo.current.snapshot, "refresh");
    expect(repo.current.busy).toBeNull();
    expect(repo.current.blockFocusRefresh.current).toBe(false);
  });

  it("loads everything when their row comes into the history", async () => {
    const repo = await opened(snapshot({ worktree: null }));
    const next = snapshot();
    api.openRepository.mockResolvedValue(next);
    await act(() => repo.current.loadChanges("/game", 20_000));
    expect(api.uncommittedChanges).not.toHaveBeenCalled();
    expect(api.openRepository.mock.calls[0].slice(0, 3)).toEqual(["/game", 20_000, true]);
    expect(repo.current.snapshot).toBe(next);
  });

  it("loads everything when their row leaves the history, or they can't be read", async () => {
    const repo = await opened();
    const clean = snapshot({ worktree: null });
    api.uncommittedChanges.mockResolvedValue(null);
    api.openRepository.mockResolvedValue(clean);
    await act(() => repo.current.loadChanges("/game"));
    expect(repo.current.snapshot).toBe(clean);
    expect(repo.current.busy).toBeNull();

    const again = await opened();
    const next = snapshot({ headBranch: "topic" });
    api.uncommittedChanges.mockRejectedValue(new Error("gone"));
    api.openRepository.mockResolvedValue(next);
    await act(() => again.current.loadChanges("/game"));
    expect(again.current.snapshot).toBe(next);
  });

  it("loads everything in a file's history on its own", async () => {
    const repo = await opened(snapshot({ paths: ["a.txt"] }));
    await act(() => repo.current.loadChanges("/game"));
    expect(api.uncommittedChanges).not.toHaveBeenCalled();
    expect(api.openRepository).toHaveBeenCalledOnce();
  });

  it("starts a whole load under way again rather than leave out the rest of it", async () => {
    const repo = await opened();
    const slow = later<RepoSnapshot>();
    api.openRepository.mockReturnValueOnce(slow.promise);
    let first!: Promise<void>;
    act(() => {
      first = repo.current.load("/game", "refresh");
    });
    const fetched = snapshot({ commits: [{ id: "c2" }, { id: "c1" }] as RepoSnapshot["commits"] });
    api.openRepository.mockResolvedValue(fetched);
    await act(() => repo.current.loadChanges("/game"));
    expect(api.uncommittedChanges).not.toHaveBeenCalled();
    expect(repo.current.snapshot).toBe(fetched);
    // The older load's answer is ignored.
    await act(async () => {
      slow.resolve(snapshot());
      await first;
    });
    expect(repo.current.snapshot).toBe(fetched);
  });

  it("gives way to a load that starts meanwhile", async () => {
    const repo = await opened();
    const slow = later<WorktreeStatus | null>();
    api.uncommittedChanges.mockReturnValue(slow.promise);
    let first!: Promise<void>;
    act(() => {
      first = repo.current.loadChanges("/game");
    });
    const next = snapshot({ headBranch: "topic", worktree: changes("b.txt") });
    api.openRepository.mockResolvedValue(next);
    await act(() => repo.current.load("/game", "refresh"));
    await act(async () => {
      slow.resolve(changes("a.txt"));
      await first;
    });
    expect(repo.current.snapshot).toBe(next);
    expect(repo.current.busy).toBeNull();
    expect(repo.current.blockFocusRefresh.current).toBe(false);
  });

  it("does nothing to a repository closed meanwhile", async () => {
    const repo = await opened();
    const slow = later<WorktreeStatus | null>();
    api.uncommittedChanges.mockReturnValue(slow.promise);
    let first!: Promise<void>;
    act(() => {
      first = repo.current.loadChanges("/game");
    });
    act(() => repo.current.close());
    await act(async () => {
      slow.resolve(changes("b.txt"));
      await first;
    });
    expect(repo.current.snapshot).toBeNull();
    expect(repo.current.busy).toBeNull();
  });
});

describe("when what's on screen was read", () => {
  beforeEach(() => {
    localStorage.clear();
    for (const fake of [api.openRepository, api.uncommittedChanges, ...Object.values(events)]) fake.mockReset();
    vi.useFakeTimers({ toFake: ["Date"], now: 1000 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is when loading it began, not when it ended", async () => {
    const repo = await opened();
    expect(repo.current.readAt.current).toEqual({ files: 1000, history: 1000 });
    vi.setSystemTime(2000);
    const slow = later<RepoSnapshot>();
    api.openRepository.mockReturnValue(slow.promise);
    let done!: Promise<void>;
    act(() => {
      done = repo.current.load("/game", "refresh");
    });
    // Until it's on screen, what is was read before.
    expect(repo.current.readAt.current).toEqual({ files: 1000, history: 1000 });
    vi.setSystemTime(3000);
    await act(async () => {
      slow.resolve(snapshot());
      await done;
    });
    expect(repo.current.readAt.current).toEqual({ files: 2000, history: 2000 });
  });

  it("is later for the uncommitted changes, read again on their own", async () => {
    const repo = await opened();
    vi.setSystemTime(2000);
    api.uncommittedChanges.mockResolvedValue(changes("b.txt"));
    await act(() => repo.current.loadChanges("/game"));
    expect(repo.current.readAt.current).toEqual({ files: 2000, history: 1000 });
  });

  it("stays when loading it failed", async () => {
    const repo = await opened();
    vi.setSystemTime(2000);
    api.openRepository.mockRejectedValue(new Error("gone"));
    await act(() => repo.current.load("/game", "refresh"));
    expect(repo.current.readAt.current).toEqual({ files: 1000, history: 1000 });
  });

  it("is never for the uncommitted changes, until they follow the history when opening", async () => {
    const repo = await opened();
    vi.setSystemTime(2000);
    const slow = later<RepoSnapshot>();
    api.openRepository.mockResolvedValueOnce(snapshot({ worktree: null })).mockReturnValueOnce(slow.promise);
    let done!: Promise<void>;
    await act(async () => {
      done = repo.current.load("/game", "open");
    });
    expect(repo.current.readAt.current).toEqual({ files: 0, history: 2000 });
    await act(async () => {
      slow.resolve(snapshot());
      await done;
    });
    expect(repo.current.readAt.current).toEqual({ files: 2000, history: 2000 });
  });
});
