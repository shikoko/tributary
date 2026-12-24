// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import type { RepoSnapshot } from "../api";
import { act, commitRow } from "../test/interface";
import { useSelection } from "./useSelection";

const snapshot = (ids: string[], headCommit = "head") => ({ commits: ids.map((id) => commitRow(`Commit ${id}`, id)), headCommit }) as unknown as RepoSnapshot;
const HISTORY = snapshot(["head", "x1", "x2", "x3", "old", "older"]);
const WITHOUT_X = snapshot(["head", "old", "older"]);

/** The selection in a repository opened with `opened`; `load` loads it again, as the app does. */
function opened(first = HISTORY) {
  const { result, rerender } = renderHook(({ snapshot }: { snapshot: RepoSnapshot | null }) => useSelection(snapshot), { initialProps: { snapshot: null as RepoSnapshot | null } });
  const show = (next: RepoSnapshot, mode: "open" | "refresh") =>
    act(() => {
      result.current.keep(next, mode);
      rerender({ snapshot: next });
    });
  show(first, "open");
  return { now: () => result.current, load: (next: RepoSnapshot) => show(next, "refresh"), open: (next: RepoSnapshot) => show(next, "open") };
}

it("goes to the next commit in the list when the selected one went with its branch, without asking for it in view", () => {
  const { now, load } = opened();
  act(() => now().select("x2"));
  const picks = now().picks;
  load(WITHOUT_X);
  expect(now().selectedId).toBe("old");
  expect(now().picks).toBe(picks);
  // And stays there when the branch is back.
  load(HISTORY);
  expect(now().selectedId).toBe("old");
  expect(now().picks).toBe(picks);
});

it("stays with nothing selected, however often it's loaded again", () => {
  const { now, load } = opened();
  act(() => now().select(null));
  load(WITHOUT_X);
  load(HISTORY);
  expect(now().selectedId).toBeNull();
});

it("keeps what's left of several selected commits, showing one of them", () => {
  const { now, load } = opened();
  act(() => now().selectAll(["x1", "old", "older"]));
  load(WITHOUT_X);
  expect(now().selectedCommits.map((commit) => commit.id)).toEqual(["old", "older"]);
  expect(now().selectedId).toBe("older");
});

it("shows the one that's left of two selected commits on its own", () => {
  const { now, load } = opened();
  act(() => now().selectAll(["x1", "older"]));
  load(WITHOUT_X);
  expect(now().selectedIds).toBeNull();
  expect(now().selectedId).toBe("older");
});

it("asks for a commit in view each time it's picked, the one selected too", () => {
  const { now } = opened();
  const picks = now().picks;
  act(() => now().select("head"));
  expect(now().picks).toBe(picks + 1);
  act(() => now().selectAll(["old", "older"]));
  expect(now().picks).toBe(picks + 2);
  // Not when a repository opens where it was left.
  act(() => now().setSelectedId("older"));
  expect(now().picks).toBe(picks + 2);
});

it("starts from the checked-out commit in another repository", () => {
  const { now, open } = opened();
  act(() => now().selectAll(["x1", "old"]));
  open(snapshot(["p", "q", "old"], "q"));
  expect(now().selectedId).toBe("q");
  expect(now().selectedIds).toBeNull();
});
