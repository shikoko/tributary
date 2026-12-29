// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitRow, RepoSnapshot } from "../../api";
import { layOutLists, List, ON_SCREEN, ROW, type Given } from "../../test/commitList";
import { act, commitRow, person, render, screen } from "../../test/interface";
import { leftFor, sidewaysTurn } from "./useGraphScroll";

describe("how far the graph scrolls for a lane", () => {
  const view = { left: 100, most: 300, width: 400 };

  it("is not at all when it's in view, with room beside it", () => {
    expect(leftFor(300, 42, view)).toBe(100);
    expect(leftFor(142, 42, view)).toBe(100);
    expect(leftFor(458, 42, view)).toBe(100);
  });

  it("is as little as it takes for one past either edge, or too near it", () => {
    expect(leftFor(520, 42, view)).toBe(162);
    expect(leftFor(480, 42, view)).toBe(122);
    expect(leftFor(80, 42, view)).toBe(38);
    expect(leftFor(120, 42, view)).toBe(78);
  });

  it("stops at the graph's ends", () => {
    expect(leftFor(24, 42, view)).toBe(0);
    expect(leftFor(690, 42, view)).toBe(300);
  });

  it("puts it in the middle of a column that's narrower than the room beside it", () => {
    expect(leftFor(500, 42, { left: 0, most: 600, width: 72 })).toBe(464);
    expect(leftFor(500, 42, { left: 600, most: 600, width: 72 })).toBe(464);
  });
});

describe("a turn of the wheel", () => {
  const turn = (more: Partial<Parameters<typeof sidewaysTurn>[0]>) => sidewaysTurn({ deltaX: 0, deltaY: 0, shiftKey: false, ctrlKey: false, ...more });

  it("goes sideways with Shift held, whether or not the system has turned it that way already", () => {
    expect(turn({ deltaY: 100, shiftKey: true })).toBe(100);
    expect(turn({ deltaX: 100, shiftKey: true })).toBe(100);
    expect(turn({ deltaX: -100, shiftKey: true })).toBe(-100);
  });

  it("goes sideways on a touchpad or a wheel that does, and not when it goes up or down more", () => {
    expect(turn({ deltaX: 12, deltaY: 3 })).toBe(12);
    expect(turn({ deltaX: -12, deltaY: 3 })).toBe(-12);
    expect(turn({ deltaX: 3, deltaY: 12 })).toBe(0);
    expect(turn({ deltaY: 100 })).toBe(0);
  });

  it("is left to zoom with Ctrl held", () => {
    expect(turn({ deltaX: 12, ctrlKey: true })).toBe(0);
    expect(turn({ deltaY: 100, shiftKey: true, ctrlKey: true })).toBe(0);
  });
});

const LANE = 28;
const LANES = 30;
/** What 30 lanes need, and what they have: 40% of a list 1000px wide. */
const NEEDED = 20 + LANES * LANE;
const WIDTH = 400;
const MOST = NEEDED - WIDTH;
/** How far in the middle of a lane is, counted from 0. */
const middle = (lane: number) => 10 + (lane + 0.5) * LANE;

/** 60 commits: the first 30 each in a lane of their own (c1 in the 8th, c2 in the 15th, …), all running side by side, and the rest in the first lane. */
const wide = () => {
  const lines = Array.from({ length: LANES }, (_, lane) => [0, lane, lane, 0]);
  return Array.from({ length: 60 }, (_, index) => ({ ...commitRow(`Commit ${index}`, `c${index}`), graph: index < LANES ? { column: (index * 7) % LANES, lines } : { column: 0, lines: [[0, 0, 0, 0]] } }) as unknown as CommitRow);
};
const snapshot = (commits: CommitRow[]) => ({ path: "/work/notebook", commits, headCommit: "c0", headBranch: "main", worktree: null, truncated: false }) as unknown as RepoSnapshot;

/** A list with more lanes than fit: its scrollbar, how far along its graph is drawn, and turning the wheel over it. */
function list(given: Given = {}) {
  let props = { snapshot: snapshot(wide()), selectedId: "c0", ...given };
  const drawn = render(<List {...props} />);
  const commitList = () => screen.getByRole("region", { name: "Commits" });
  const bar = () => commitList().querySelector<HTMLElement>(".graph-scrollbar");
  const scroller = () => screen.getByRole("listbox");
  const scrollTo = (row: number) =>
    act(() => {
      scroller().scrollTop = row * ROW;
      scroller().dispatchEvent(new Event("scroll", { bubbles: true }));
    });
  return {
    bar,
    commitList,
    scroller,
    scrollTo,
    left: () => commitList().style.getPropertyValue("--graph-left"),
    fades: () => ["--graph-fade-start", "--graph-fade-end"].map((name) => commitList().style.getPropertyValue(name)),
    /** Drags the scrollbar to `left`. */
    drag: (left: number) => act(() => bar()!.scrollTo({ left })),
    /** Turns the wheel over `on`; whether the list was kept from scrolling itself. */
    wheel: (on: Element, turn: WheelEventInit) => {
      const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...turn });
      // happy-dom leaves these out of a wheel event.
      Object.defineProperty(event, "shiftKey", { value: turn.shiftKey ?? false });
      Object.defineProperty(event, "ctrlKey", { value: turn.ctrlKey ?? false });
      act(() => void on.dispatchEvent(event));
      return event.defaultPrevented;
    },
    again: (more: Given) => {
      props = { ...props, ...more };
      drawn.rerender(<List {...props} />);
    },
  };
}

/** How each scroll of the scrollbar was asked for. */
let behaviors: (string | undefined)[];
beforeEach(() => {
  layOutLists();
  behaviors = [];
  // As a browser does, all at once: no further than its ends, and saying so.
  vi.spyOn(Element.prototype, "scrollTo").mockImplementation(function (this: Element, to?: unknown) {
    const { left = 0, behavior } = to as ScrollToOptions;
    behaviors.push(behavior);
    this.scrollLeft = Math.max(0, Math.min(left, parseFloat((this.firstElementChild as HTMLElement).style.width) - WIDTH));
    this.dispatchEvent(new Event("scroll", { bubbles: true }));
  } as typeof Element.prototype.scrollTo);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a graph with more lanes than fit", () => {
  it("has a scrollbar as long as its lanes, out of the keyboard's and a screen reader's way", () => {
    const { bar, commitList, fades } = list();
    expect(commitList().classList.contains("graph-wide")).toBe(true);
    expect(commitList().style.getPropertyValue("--graph-width")).toBe(`${WIDTH}px`);
    expect((bar()!.firstElementChild as HTMLElement).style.width).toBe(`${NEEDED}px`);
    expect(bar()!.tabIndex).toBe(-1);
    expect(bar()!.closest("[aria-hidden]")).not.toBeNull();
    // More on the right only.
    expect(fades()).toEqual(["0px", "28px"]);
  });

  it("has none when they fit", () => {
    const { bar, commitList, left, wheel, scroller } = list({ snapshot: snapshot(wide().slice(LANES)), selectedId: null });
    expect(bar()).toBeNull();
    expect(commitList().classList.contains("graph-wide")).toBe(false);
    expect(wheel(scroller(), { deltaY: 100, shiftKey: true })).toBe(false);
    expect(left()).toBe("0px");
  });

  it("is drawn as far along as the scrollbar is", () => {
    const { drag, left, fades } = list();
    drag(130);
    expect(left()).toBe("130px");
    expect(fades()).toEqual(["28px", "28px"]);
    drag(9999);
    expect(left()).toBe(`${MOST}px`);
    expect(fades()).toEqual(["28px", "0px"]);
  });

  it("keeps the focus in the list when the scrollbar is pressed", async () => {
    const { bar, scroller } = list();
    await person().click(bar()!);
    expect(document.activeElement).toBe(scroller());
  });

  it("scrolls with Shift and the wheel, quick turns adding up, and with a touchpad", () => {
    const { wheel, left, scroller } = list();
    expect(wheel(scroller(), { deltaY: 50, shiftKey: true })).toBe(true);
    expect(wheel(scroller(), { deltaY: 50, shiftKey: true })).toBe(true);
    expect(left()).toBe("100px");
    expect(wheel(scroller(), { deltaX: -30, deltaY: 4 })).toBe(true);
    expect(left()).toBe("70px");
    // A mouse's steps glide; a touchpad's are small ones already.
    expect(behaviors).toEqual(["smooth", "smooth", "auto"]);
  });

  it("leaves the wheel to the list when it's turned up or down", () => {
    const { wheel, left, scroller } = list();
    expect(wheel(scroller(), { deltaY: 100 })).toBe(false);
    expect(wheel(scroller(), { deltaX: 5, deltaY: 100 })).toBe(false);
    expect(left()).toBe("0px");
  });

  it("scrolls the list when the wheel is turned over the scrollbar, which is in front of it", () => {
    const { wheel, bar, scroller, left } = list();
    wheel(bar()!, { deltaY: 90 });
    expect(scroller().scrollTop).toBe(90);
    expect(left()).toBe("0px");
  });

  it("goes a lane at a time with the left and right arrow keys, and leaves them alone with another key held", async () => {
    const onSelect = vi.fn();
    const { left } = list({ onSelect });
    const user = person();
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(left()).toBe(`${3 * LANE}px`);
    await user.keyboard("{ArrowLeft}");
    expect(left()).toBe(`${2 * LANE}px`);
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(left()).toBe(`${2 * LANE}px`);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("doesn't glide when the system asks for less motion", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query.includes("reduce") }) as MediaQueryList);
    const { wheel, scroller, left } = list();
    wheel(scroller(), { deltaY: 50, shiftKey: true });
    expect(behaviors).toEqual(["auto"]);
    expect(left()).toBe("50px");
  });
});

describe("a commit that's picked in a graph with more lanes than fit", () => {
  it("has its lane brought into view, and the graph left alone when it's there already", () => {
    const { again, left } = list();
    // The 29th lane's middle, with room past it for a lane and a half.
    again({ selectedId: "c4", picks: 1 });
    expect(left()).toBe(`${middle(28) + 42 - WIDTH}px`);
    again({ selectedId: "c3", picks: 2 });
    expect(left()).toBe(`${middle(28) + 42 - WIDTH}px`);
    again({ selectedId: "c5", picks: 3 });
    expect(left()).toBe(`${middle(5) - 42}px`);
  });

  it("isn't brought back once you've scrolled away, however often the list is loaded", () => {
    const { again, drag, left } = list();
    again({ selectedId: "c4", picks: 1 });
    drag(0);
    again({ snapshot: snapshot(wide()) });
    again({ selectedId: "c17" });
    expect(left()).toBe("0px");
    // Picked again, it is.
    again({ picks: 2 });
    expect(left()).not.toBe("0px");
  });

  it("has it brought into view once its row is, from far down the list", () => {
    const { again, scrollTo, left, scroller } = list();
    scrollTo(40);
    again({ selectedId: "c25", picks: 1 });
    // The list has gone to its row, and says so next.
    expect(left()).toBe("0px");
    act(() => void scroller().dispatchEvent(new Event("scroll", { bubbles: true })));
    expect(scroller().scrollTop).toBeLessThan(25 * ROW);
    expect(left()).toBe(`${middle(25) + 42 - WIDTH}px`);
  });

  describe("whose details slide in beside the list, so the graph gets narrower", () => {
    /** How wide the graph is in a list 800px wide. */
    const NARROWER = 224;
    /** Has the list measured again, `width` wide. */
    let resize: (width: number) => void;
    beforeEach(() => {
      const measures = new Set<() => void>();
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(private measure: () => void) {}
          observe() {
            measures.add(this.measure);
          }
          disconnect() {
            measures.delete(this.measure);
          }
        },
      );
      resize = (width) => {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
        act(() => measures.forEach((measure) => measure()));
      };
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** Picks the commit in the 11th lane, which is in view in a graph 400px wide, but not in a narrower one. */
    const pick = () => {
      const drawn = list();
      drawn.again({ selectedId: "c10", picks: 1 });
      expect(drawn.left()).toBe("0px");
      return drawn;
    };
    const inView = `${middle(10) + 42 - NARROWER}px`;

    it("is kept in view", () => {
      const { left, commitList } = pick();
      resize(800);
      expect(commitList().style.getPropertyValue("--graph-width")).toBe(`${NARROWER}px`);
      expect(left()).toBe(inView);
      // Moving with the panel, not gliding after it.
      expect(behaviors).toEqual(["auto"]);
    });

    it("isn't once you've scrolled the graph yourself, or taken hold of its scrollbar", async () => {
      const { left, wheel, scroller, bar, again } = pick();
      wheel(scroller(), { deltaX: 5 });
      resize(800);
      expect(left()).toBe("5px");

      resize(1000);
      again({ picks: 2 });
      expect(left()).toBe("5px");
      await person().pointer({ keys: "[MouseLeft>]", target: bar()! });
      resize(800);
      expect(left()).toBe("5px");
    });

    it("isn't when the list gets narrower later on", () => {
      vi.useFakeTimers();
      const { left } = pick();
      act(() => void vi.advanceTimersByTime(2000));
      resize(800);
      expect(left()).toBe("0px");
    });
  });

  it("is in view when the repository opens, without gliding there", () => {
    expect(list({ selectedId: "c17" }).left()).toBe(`${MOST}px`);
    expect(behaviors).toEqual(["auto"]);
  });
});

describe("the graph's place, sideways", () => {
  it("is kept for next time, and gone back to", () => {
    const onPlaceChange = vi.fn();
    const { drag, scrollTo } = list({ onPlaceChange });
    drag(130);
    expect(onPlaceChange).toHaveBeenLastCalledWith({ scrollTop: 0, left: 130 });
    scrollTo(2);
    expect(onPlaceChange).toHaveBeenLastCalledWith({ scrollTop: 2 * ROW, row: { id: "c2", past: 0 }, left: 130 });
    drag(0);
    expect(onPlaceChange).toHaveBeenLastCalledWith({ scrollTop: 2 * ROW, row: { id: "c2", past: 0 } });
  });

  it("is where it was left, whichever lane the selected commit is in", () => {
    const { left, bar } = list({ initialPlace: { scrollTop: 0, left: 130 }, selectedId: "c17" });
    expect(left()).toBe("130px");
    expect(bar()!.scrollLeft).toBe(130);
  });

  it("is at the start again once every lane on screen fits", () => {
    vi.useFakeTimers();
    const { drag, scrollTo, left, bar } = list();
    const later = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    later(10);
    drag(130);
    // Only the first lane down here; the graph narrows a moment after scrolling stops.
    scrollTo(60 - ON_SCREEN);
    expect(left()).toBe("130px");
    later(1000);
    expect(bar()).toBeNull();
    expect(left()).toBe("0px");
    scrollTo(0);
    expect(bar()).not.toBeNull();
    expect(left()).toBe("0px");
  });
});
