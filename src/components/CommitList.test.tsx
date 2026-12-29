// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RepoSnapshot } from "../api";
import { layOutLists, List, ON_SCREEN, ROW, type Given } from "../test/commitList";
import { act, commitRow, person, render, screen } from "../test/interface";

const ids = (name: string, count: number) => Array.from({ length: count }, (_, index) => `${name}${index + 1}`);
/** main's commits, m1 checked out, with those of a branch, x1 to x3, above m31. */
const MAIN = ids("m", 200);
const WITH_X = [...MAIN.slice(0, 30), ...ids("x", 3), ...MAIN.slice(30)];

const snapshot = (commits: string[], path = "/work/notebook") =>
  ({ path, commits: commits.map((id) => ({ ...commitRow(`Commit ${id}`, id), graph: { column: 0, lines: [] } })), headCommit: "m1", headBranch: "main", worktree: null, truncated: false }) as unknown as RepoSnapshot;

/** The list drawn with `given`: its place, scrolling it, and drawing it again with more. */
function list(given: Given = {}) {
  let props = { snapshot: snapshot(WITH_X), ...given };
  const drawn = render(<List {...props} />);
  const scroller = () => screen.getByRole("listbox");
  const scrolled = () => act(() => void scroller().dispatchEvent(new Event("scroll", { bubbles: true })));
  return {
    /** The commit at the top of what's on screen, and how far past its top it's scrolled. */
    top: () => {
      const { scrollTop } = scroller();
      const row = [...scroller().querySelectorAll<HTMLElement>(".commit-row")].find((row) => parseFloat(row.style.top) === Math.floor(scrollTop / ROW) * ROW);
      return [row?.id.replace("commit-", ""), scrollTop % ROW];
    },
    scrollTop: () => scroller().scrollTop,
    scrollTo: (top: number) => {
      scroller().scrollTop = top;
      scrolled();
    },
    /** Whether the commit `id` is outlined, as one that was gone to. */
    outlined: (id: string) => scroller().querySelector(`#commit-${id} .arrival`) !== null,
    again: (more: Given) => {
      const before = scroller().scrollTop;
      props = { ...props, ...more };
      drawn.rerender(<List {...props} />);
      // As a browser says so once the list has scrolled.
      if (scroller().scrollTop !== before) scrolled();
    },
  };
}

beforeEach(() => {
  layOutLists();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a list that's loaded again", () => {
  it("keeps the commits on screen where they are when a branch above them is deleted, and when it's back", () => {
    const { top, scrollTo, again, scrollTop } = list();
    scrollTo(63 * ROW + 10);
    expect(top()).toEqual(["m61", 10]);
    again({ snapshot: snapshot(MAIN) });
    expect(top()).toEqual(["m61", 10]);
    expect(scrollTop()).toBe(60 * ROW + 10);
    again({ snapshot: snapshot(WITH_X) });
    expect(top()).toEqual(["m61", 10]);
    expect(scrollTop()).toBe(63 * ROW + 10);
  });

  it("doesn't go to the commit selected in place of one that went", () => {
    const { top, scrollTo, again, outlined } = list();
    again({ selectedId: "x2", picks: 1 });
    scrollTo(63 * ROW);
    again({ snapshot: snapshot(MAIN), selectedId: "m1" });
    expect(top()).toEqual(["m61", 0]);
    expect(outlined("m1")).toBe(false);
  });

  it("ends at the last commit when everything on screen went", () => {
    const { scrollTo, again, scrollTop } = list({ snapshot: snapshot([...MAIN, ...ids("x", 100)]) });
    scrollTo(260 * ROW);
    again({ snapshot: snapshot(MAIN) });
    expect(scrollTop()).toBe((MAIN.length - ON_SCREEN) * ROW);
  });

  it("stays where it is when what changed is below, or nothing did", () => {
    const { scrollTo, again, scrollTop } = list();
    scrollTo(10 * ROW + 5);
    again({ snapshot: snapshot(MAIN) });
    again({ snapshot: snapshot(MAIN) });
    expect(scrollTop()).toBe(10 * ROW + 5);
  });

  it("stays at the top, where new commits come in", () => {
    const { again, scrollTop, top } = list();
    again({ snapshot: snapshot(["new", ...WITH_X]) });
    expect(scrollTop()).toBe(0);
    expect(top()).toEqual(["new", 0]);
  });

  it("says where it is, for next time", () => {
    const onPlaceChange = vi.fn();
    const { scrollTo, again } = list({ onPlaceChange });
    scrollTo(63 * ROW + 10);
    expect(onPlaceChange).toHaveBeenLastCalledWith({ scrollTop: 63 * ROW + 10, row: { id: "m61", past: 10 } });
    again({ snapshot: snapshot(MAIN) });
    expect(onPlaceChange).toHaveBeenLastCalledWith({ scrollTop: 60 * ROW + 10, row: { id: "m61", past: 10 } });
  });
});

describe("a commit that's picked", () => {
  it("comes to the middle of the list from far away, outlined", () => {
    const { again, scrollTop, outlined } = list();
    again({ selectedId: "m100", picks: 1 });
    expect(scrollTop()).toBe(102 * ROW - (ON_SCREEN * ROW) / 2 + ROW / 2);
    expect(outlined("m100")).toBe(true);
  });

  it("comes back into view when it's picked again", () => {
    const { again, scrollTo, scrollTop } = list();
    scrollTo(100 * ROW);
    again({ picks: 1 });
    expect(scrollTop()).toBe(0);
  });

  it("isn't brought back once you've scrolled away, however often the list is loaded", () => {
    const { again, scrollTo, scrollTop } = list();
    again({ selectedId: "m100", picks: 1 });
    scrollTo(150 * ROW);
    again({ snapshot: snapshot(WITH_X) });
    again({ snapshot: snapshot(WITH_X) });
    expect(scrollTop()).toBe(150 * ROW);
  });

  it("comes into view once it's loaded", () => {
    const { again, scrollTop } = list({ snapshot: snapshot(MAIN.slice(0, 50)) });
    again({ selectedId: "m100", picks: 1 });
    expect(scrollTop()).toBe(0);
    again({ snapshot: snapshot(MAIN) });
    expect(scrollTop()).toBe(99 * ROW - (ON_SCREEN * ROW) / 2 + ROW / 2);
  });

  it("is where you clicked it, with the list still and no outline", async () => {
    const onSelect = vi.fn();
    const { again, scrollTo, scrollTop, outlined } = list({ onSelect });
    scrollTo(63 * ROW);
    await person().click(document.querySelector("#commit-m65")!);
    expect(onSelect.mock.lastCall?.[0]).toBe("m65");
    again({ selectedId: "m65", picks: 1 });
    expect(scrollTop()).toBe(63 * ROW);
    expect(outlined("m65")).toBe(false);
  });
});

describe("a repository that opens", () => {
  it("shows the selected commit the first time", () => {
    expect(list({ selectedId: "m100" }).scrollTop()).toBe(102 * ROW - (ON_SCREEN * ROW) / 2 + ROW / 2);
  });

  it("is where it was left, with the selected commit out of view", () => {
    expect(list({ initialPlace: { scrollTop: 63 * ROW + 10, row: { id: "m61", past: 10 } } }).scrollTop()).toBe(63 * ROW + 10);
  });

  it("is at the commits it was left at, when others came above them since", () => {
    const { top } = list({ snapshot: snapshot(["n1", "n2", ...WITH_X]), initialPlace: { scrollTop: 63 * ROW + 10, row: { id: "m61", past: 10 } } });
    expect(top()).toEqual(["m61", 10]);
  });

  it("is as far down as it was left before its commit was kept too", () => {
    expect(list({ initialPlace: { scrollTop: 900 } }).scrollTop()).toBe(900);
  });
});

describe("the marks beside the scrollbar of the branch whose label is pointed at", () => {
  it("light up, where it is here and where it is on its remote", () => {
    const labelled = snapshot(MAIN);
    const label = (index: number, kind: string, name: string) => ((labelled.commits[index] as { refs: unknown }).refs = [{ kind, name, current: false }]);
    label(20, "branch", "door");
    label(60, "remote", "origin/door");
    label(120, "remote", "origin/window");
    const { again } = list({ snapshot: labelled });
    const lit = () => [...document.querySelectorAll<HTMLElement>(".mark-glow")].map((mark) => Math.round((parseFloat(mark.style.top) / (ON_SCREEN * ROW)) * MAIN.length));
    expect(lit()).toEqual([]);
    again({ laneLabel: { kind: "remote", name: "origin/window" } });
    expect(lit()).toEqual([120]);
    again({ laneLabel: { kind: "branch", name: "door" } });
    expect(lit()).toEqual([20, 60]);
    again({ laneLabel: null });
    expect(lit()).toEqual([]);
  });
});
