// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action, ActionInfo, RepoSnapshot } from "../api";
import { act } from "../test/interface";
import { useActions } from "./useActions";

const api = vi.hoisted(() => ({ actionInfo: vi.fn(), runActionFor: vi.fn() }));
vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), ...api }));

const info = (more: Partial<ActionInfo> = {}): ActionInfo => ({ running: null, label: null, cancellable: false, remote: false, retryable: false, rewrites: null, changesOnly: false, ...more });
const stage: Action = { kind: "stage", paths: ["a.txt"] };

/** The app's actions on a repository showing `commits` commits, and what they load after. */
function actions(commits = 1) {
  const load = vi.fn(async () => {});
  const loadChanges = vi.fn(async () => {});
  const after = vi.fn();
  const setError = vi.fn();
  const snapshot = { path: "/game", name: "game", commits: Array.from({ length: commits }, () => ({})), remotes: [], worktree: null } as unknown as RepoSnapshot;
  const { result } = renderHook(() =>
    useActions({ snapshot, load, loadChanges, protectedHead: null, openDialog: () => {}, setError, notify: () => {}, blockFocusRefresh: { current: false }, after, showChanges: () => {} }),
  );
  const run = async (action: Action) => {
    let worked = false;
    await act(async () => {
      worked = await result.current.act(action);
    });
    return worked;
  };
  return { run, load, loadChanges, after, setError };
}

describe("what's loaded after an action", () => {
  beforeEach(() => {
    api.actionInfo.mockReset();
    api.runActionFor.mockReset().mockResolvedValue({ message: null, undo: null, pullRequest: null });
  });

  it("is only the uncommitted changes, when it changed nothing else", async () => {
    api.actionInfo.mockResolvedValue(info({ changesOnly: true }));
    const { run, load, loadChanges, after } = actions(12_000);
    expect(await run(stage)).toBe(true);
    // As many commits as are shown stay, if everything has to be loaded after all.
    expect(loadChanges).toHaveBeenCalledExactlyOnceWith("/game", 12_000);
    expect(load).not.toHaveBeenCalled();
    expect(after).toHaveBeenCalledOnce();
  });

  it("is everything after any other", async () => {
    api.actionInfo.mockResolvedValue(info());
    const { run, load, loadChanges } = actions();
    expect(await run({ kind: "unstageAll" })).toBe(true);
    expect(load).toHaveBeenCalledExactlyOnceWith("/game", "refresh", 10_000);
    expect(loadChanges).not.toHaveBeenCalled();
  });

  it("is everything when it failed, or when what it changes isn't known", async () => {
    api.actionInfo.mockResolvedValue(info({ changesOnly: true }));
    api.runActionFor.mockRejectedValueOnce("index.lock exists");
    const { run, load, loadChanges, setError } = actions();
    expect(await run(stage)).toBe(false);
    expect(load).toHaveBeenCalledOnce();
    expect(setError).toHaveBeenLastCalledWith(expect.objectContaining({ message: "index.lock exists" }));

    api.actionInfo.mockRejectedValue(new Error("no answer"));
    expect(await run(stage)).toBe(true);
    expect(load).toHaveBeenCalledTimes(2);
    expect(loadChanges).not.toHaveBeenCalled();
  });
});
