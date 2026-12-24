// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RepoSnapshot } from "../api";
import { loadPlace } from "../lib/place";
import { act } from "../test/interface";
import { usePlace } from "./usePlace";

const repository = (path: string) => ({ path }) as RepoSnapshot;
const NOTEBOOK = repository("/work/notebook");
const STUDIO = repository("/work/studio");
const DOWN = { scrollTop: 2010, row: { id: "c55", past: 30 } };

/** Your place in the notebook, just opened there for the first time with "head" selected. */
function place() {
  const { result, rerender } = renderHook(({ snapshot, selectedId }) => usePlace(snapshot, selectedId), { initialProps: { snapshot: NOTEBOOK, selectedId: "head" } });
  return { now: () => result.current, show: (snapshot: RepoSnapshot, selectedId: string) => rerender({ snapshot, selectedId }) };
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("remembers how far you scrolled a moment after you stop, with nothing else changed", () => {
  const { now } = place();
  act(() => vi.advanceTimersByTime(1000));
  expect(loadPlace(NOTEBOOK.path)).toEqual({ selectedId: "head", scrollTop: 0 });
  act(() => now().onScroll({ scrollTop: 900 }));
  act(() => vi.advanceTimersByTime(300));
  act(() => now().onScroll(DOWN));
  act(() => vi.advanceTimersByTime(300));
  expect(loadPlace(NOTEBOOK.path)).toEqual({ selectedId: "head", scrollTop: 0 });
  act(() => vi.advanceTimersByTime(200));
  expect(loadPlace(NOTEBOOK.path)).toEqual({ selectedId: "head", ...DOWN });
});

it("starts a repository where it was left, and one that's new here nowhere", () => {
  const { now, show } = place();
  expect(now().initial).toBeNull();
  act(() => {
    now().restore({ selectedId: "c1", ...DOWN });
    show(STUDIO, "c1");
  });
  expect(now().initial).toEqual(DOWN);
  act(() => {
    now().restore(null);
    show(NOTEBOOK, "head");
  });
  expect(now().initial).toBeNull();
});

it("doesn't save one repository's place as another's, when you leave straight after scrolling", () => {
  const { now, show } = place();
  act(() => now().onScroll(DOWN));
  act(() => {
    now().rememberPlace();
    now().restore(null);
    show(STUDIO, "s1");
  });
  act(() => vi.advanceTimersByTime(1000));
  expect(loadPlace(NOTEBOOK.path)).toEqual({ selectedId: "head", ...DOWN });
  expect(loadPlace(STUDIO.path)).toEqual({ selectedId: "s1", scrollTop: 0 });
});
