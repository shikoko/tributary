// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RepoChanged } from "../api";
import { act } from "../test/interface";
import { useOutsideChanges } from "./useOutsideChanges";

const api = vi.hoisted(() => ({ onRepoChanged: vi.fn(), watchRepository: vi.fn(), stopWatching: vi.fn() }));
vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), ...api }));

/** The hook on /game, read whole at 100, with what the watcher reports and whether Tributary is busy. */
function watching() {
  let report: (changed: RepoChanged) => void = () => {};
  api.onRepoChanged.mockImplementation(async (handler: typeof report) => {
    report = handler;
    return () => {};
  });
  const refresh = vi.fn();
  const state = { busy: false };
  const readAt = { current: { files: 100, history: 100 } };
  const hook = renderHook(({ path }: { path: string | null }) => useOutsideChanges({ path, idle: () => !state.busy, readAt, refresh }), { initialProps: { path: "/game" as string | null } });
  return {
    refresh,
    state,
    readAt,
    ...hook,
    changed: (at: Partial<RepoChanged>) => act(() => report({ path: "/game", files: null, history: null, ...at })),
    wait: (ms = 1000) => act(() => vi.advanceTimersByTime(ms)),
  };
}

describe("loading the repository again when it changes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.watchRepository.mockReset().mockResolvedValue(undefined);
    api.stopWatching.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does for a change made since it was read, once", () => {
    const { changed, refresh, wait } = watching();
    changed({ files: 150 });
    expect(refresh).toHaveBeenCalledOnce();
    wait();
    expect(refresh).toHaveBeenCalledOnce();
    changed({ history: 160 });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("doesn't for what Tributary changed and read again", () => {
    const { changed, refresh, readAt, wait } = watching();
    // It staged a file at 150, and read the uncommitted changes from 155 on.
    readAt.current = { files: 155, history: 100 };
    changed({ files: 150 });
    wait();
    expect(refresh).not.toHaveBeenCalled();
    // A commit from the command line at 152 isn't in those.
    changed({ files: 150, history: 152 });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("waits while Tributary is busy, and then loads what it hasn't read", () => {
    const { changed, refresh, state, wait } = watching();
    state.busy = true;
    changed({ files: 150 });
    wait(5000);
    expect(refresh).not.toHaveBeenCalled();
    state.busy = false;
    wait();
    expect(refresh).toHaveBeenCalledOnce();
    wait();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("doesn't load again after a load that began after the change", () => {
    const { changed, refresh, state, readAt, wait } = watching();
    state.busy = true;
    changed({ files: 150, history: 150 });
    readAt.current = { files: 151, history: 151 };
    state.busy = false;
    wait();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("keeps every change that comes while it's busy", () => {
    const { changed, refresh, state, readAt, wait } = watching();
    state.busy = true;
    changed({ history: 150 });
    changed({ files: 120 });
    // Only the uncommitted changes were read since.
    readAt.current = { files: 200, history: 100 };
    state.busy = false;
    wait();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("forgets them when another repository is opened, and leaves out reports about others", () => {
    const { changed, refresh, state, rerender, wait } = watching();
    changed({ path: "/other", files: 150 });
    expect(refresh).not.toHaveBeenCalled();
    state.busy = true;
    changed({ files: 150 });
    rerender({ path: "/other" });
    expect(api.watchRepository).toHaveBeenLastCalledWith("/other");
    state.busy = false;
    wait();
    expect(refresh).not.toHaveBeenCalled();
    rerender({ path: null });
    expect(api.stopWatching).toHaveBeenCalledOnce();
  });

  it("stops looking once it's gone", () => {
    const { changed, refresh, state, unmount, wait } = watching();
    state.busy = true;
    changed({ files: 150 });
    unmount();
    state.busy = false;
    wait();
    expect(refresh).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
