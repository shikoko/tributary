// @vitest-environment happy-dom
import { useRef, useState } from "react";
import { createEvent, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { render } from "../../test/interface";
import { marksNear, type ScrollMark } from "./canvases";
import { SHORTEST_THUMB, thumbAt, useMarkJump, wheelPixels } from "./useMarkJump";
import type { MarkAt } from "./useMarkStrip";

// A list 800px tall on screen, with a 12px scrollbar at its right edge (x 288 to 300), of
// 10,000 commits in rows of 30px: each pixel of the scrollbar is 375px of the list.
const HEIGHT = 800;
const ROW = 30;
const COMMITS = 10_000;
const CONTENT = COMMITS * ROW;
const ON_BAR = 294;
const slotOf = Array.from({ length: COMMITS }, (_, index) => index);
const markOf = (index: number, kind: ScrollMark["kind"] = "branch"): ScrollMark => ({ kind, index, color: "#fff", y: ((index + 0.5) * ROW * HEIGHT) / CONTENT });
/** The scroll that has a commit's row in the middle of the list. */
const centred = (index: number) => (index + 0.5) * ROW - HEIGHT / 2;

interface Options {
  marks: ScrollMark[];
  scrollTop?: number;
  scrollbar?: number;
}

/** The list's body with its scroller, laid out as above, and what its marks were clicked for. */
function setUp({ marks, scrollTop: from = 0, scrollbar = 12 }: Options) {
  const jumps: number[] = [];
  const onStrip = vi.fn();
  function List() {
    const scroller = useRef<HTMLDivElement>(null);
    const [scrollTop, setScrollTop] = useState(from);
    const [markAt, setMarkAt] = useState<MarkAt | null>(null);
    const near = markAt ? marksNear(marks, markAt.y, markAt.onRight) : [];
    const { body, target } = useMarkJump({
      scroller, markAt, setMarkAt, near, scrollTop, contentHeight: CONTENT, viewport: { height: HEIGHT, scrollbar }, slotOf, rowHeight: ROW, onStrip, onJump: (index) => jumps.push(index),
    });
    return (
      <div data-testid="body" {...body}>
        <div data-testid="list" tabIndex={0} ref={scroller} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)} />
        {target && <div data-testid="target" {...target} />}
        <output>{near.map((mark) => mark.index).join()}</output>
      </div>
    );
  }
  const view = render(<List />);
  const body = view.getByTestId("body");
  const list = view.getByTestId("list");
  body.getBoundingClientRect = () => ({ top: 0, left: 0, right: 300, bottom: HEIGHT, width: 300, height: HEIGHT, x: 0, y: 0 }) as DOMRect;
  Object.defineProperty(list, "clientHeight", { value: HEIGHT });
  list.scrollTop = from;
  return {
    jumps,
    onStrip,
    list,
    body,
    target: () => view.queryByTestId("target"),
    pointedAt: () => view.container.querySelector("output")!.textContent,
    /** The pointer moves to `y` down the strip, with nothing pressed. */
    point: (y: number, x = ON_BAR) => fireEvent.pointerMove(body, { clientX: x, clientY: y, buttons: 0 }),
  };
}

describe("where the scrollbar's thumb is", () => {
  it("is as much of the scrollbar as the screen is of the list, and as far down it", () => {
    expect(thumbAt(0, 800, 1600)).toEqual({ top: 0, bottom: 400 });
    expect(thumbAt(400, 800, 1600)).toEqual({ top: 200, bottom: 600 });
    expect(thumbAt(800, 800, 1600)).toEqual({ top: 400, bottom: 800 });
  });

  it("is never shorter than it's drawn, at either end of a long list", () => {
    expect(thumbAt(0, HEIGHT, CONTENT)).toEqual({ top: 0, bottom: SHORTEST_THUMB });
    expect(thumbAt(CONTENT - HEIGHT, HEIGHT, CONTENT)).toEqual({ top: HEIGHT - SHORTEST_THUMB, bottom: HEIGHT });
  });

  it("isn't there with everything on screen, or before the list has been measured", () => {
    expect(thumbAt(0, 800, 800)).toBeNull();
    expect(thumbAt(0, 800, 300)).toBeNull();
    expect(thumbAt(0, 0, 300)).toBeNull();
  });

  it("is in the middle of the mark of a commit in the middle of the list", () => {
    // A thumb longer than its least: a list ten screens long.
    const thumb = thumbAt(150.5 * ROW - 400, 800, 8000)!;
    expect((thumb.top + thumb.bottom) / 2).toBeCloseTo((150.5 * ROW * 800) / 8000);
  });
});

describe("a turn of the wheel", () => {
  it("is in pixels, lines or screens, as the system counts it", () => {
    expect(wheelPixels({ deltaY: 120, deltaMode: 0 }, 30, 800)).toBe(120);
    expect(wheelPixels({ deltaY: -3, deltaMode: 1 }, 30, 800)).toBe(-90);
    expect(wheelPixels({ deltaY: 1, deltaMode: 2 }, 30, 800)).toBe(800);
  });
});

describe("a click on a mark", () => {
  it("scrolls straight to its commit, puts it in the middle and says which it is", () => {
    const { list, target, point, jumps } = setUp({ marks: [markOf(5000)] });
    point(markOf(5000).y);
    fireEvent.mouseDown(target()!, { button: 0 });
    expect(list.scrollTop).toBe(centred(5000));
    expect(jumps).toEqual([5000]);
  });

  it("gives the list the focus, for the arrow keys, and doesn't take it away again", () => {
    const { list, target, point } = setUp({ marks: [markOf(5000)] });
    point(markOf(5000).y);
    // False when what the browser does by itself (moving the focus) was stopped.
    expect(fireEvent.mouseDown(target()!, { button: 0 })).toBe(false);
    expect(document.activeElement).toBe(list);
  });

  it("goes to the nearest of several", () => {
    const marks = [markOf(5000), markOf(5025)];
    const { target, point, jumps, pointedAt } = setUp({ marks });
    point(marks[1].y);
    expect(pointedAt()).toBe("5025,5000");
    fireEvent.mouseDown(target()!, { button: 0 });
    expect(jumps).toEqual([5025]);
  });

  // Both on the same pixel of the scrollbar, whose middle is at 294.
  it.each([
    [290, 5000],
    [293, 5000],
    [294, 5005],
    [299, 5005],
  ])("goes to your branch or the remote's beside it, whichever's side is clicked (at %i)", (x, index) => {
    const marks = [markOf(5000), markOf(5005, "remote")];
    const { target, point, jumps } = setUp({ marks });
    point(marks[0].y, x);
    fireEvent.mouseDown(target()!, { button: 0 });
    expect(jumps).toEqual([index]);
  });

  it("needn't be right on it: a few pixels away is near enough", () => {
    const { y } = markOf(5000);
    const { target, point, jumps } = setUp({ marks: [markOf(5000)] });
    point(y - 6);
    fireEvent.mouseDown(target()!, { button: 0 });
    point(y + 6);
    fireEvent.mouseDown(target()!, { button: 0 });
    expect(jumps).toEqual([5000, 5000]);
    point(y + 9);
    expect(target()).toBeNull();
  });

  it("is only for the main button", () => {
    const { target, point, jumps, list } = setUp({ marks: [markOf(5000)] });
    point(markOf(5000).y);
    fireEvent.mouseDown(target()!, { button: 2 });
    fireEvent.mouseDown(target()!, { button: 1 });
    expect(jumps).toEqual([]);
    expect(list.scrollTop).toBe(0);
  });
});

describe("the target over the scrollbar", () => {
  it("is only where a mark is, so the rest of the scrollbar works as it did", () => {
    const { target, point, body, onStrip } = setUp({ marks: [markOf(5000)] });
    expect(target()).toBeNull();
    point(200);
    expect(target()).toBeNull();
    point(markOf(5000).y);
    expect(target()).not.toBeNull();
    expect(onStrip).toHaveBeenCalled();
    // Onto the rows, beside the mark.
    point(markOf(5000).y, 200);
    expect(target()).toBeNull();
    point(markOf(5000).y);
    fireEvent.pointerLeave(body);
    expect(target()).toBeNull();
  });

  it("stays inside the list for a mark at its very top or bottom", () => {
    const { target, point } = setUp({ marks: [markOf(0), markOf(COMMITS - 1)], scrollTop: 100_000 });
    point(1);
    expect(target()!.style.top).toBe("0px");
    point(HEIGHT - 1);
    expect(parseFloat(target()!.style.top) + parseFloat(target()!.style.height)).toBe(HEIGHT);
  });

  it("goes when the list scrolls its thumb there, which is then what's under the pointer", () => {
    const { target, point, list } = setUp({ marks: [markOf(5000)] });
    point(markOf(5000).y);
    fireEvent.mouseDown(target()!, { button: 0 });
    fireEvent.scroll(list);
    expect(target()).toBeNull();
  });

  it("scrolls the list when the wheel is turned over it, unless that zooms", () => {
    const { target, point, list } = setUp({ marks: [markOf(5000)], scrollTop: 3000 });
    point(markOf(5000).y);
    fireEvent.wheel(target()!, { deltaY: 120 });
    expect(list.scrollTop).toBe(3120);
    const zoom = createEvent.wheel(target()!, { deltaY: 120 });
    Object.defineProperty(zoom, "ctrlKey", { value: true }); // happy-dom's wheel events have no keys
    fireEvent(target()!, zoom);
    expect(list.scrollTop).toBe(3120);
  });
});

describe("the scrollbar's thumb, over a mark", () => {
  // The thumb is around commit 5000's mark, and commit 5080's is under it too, some screens away.
  const marks = [markOf(5080)];
  const { y } = marks[0];
  const setUpThere = (options: Partial<Options> = {}) => setUp({ marks, scrollTop: centred(5000), ...options });
  const down = (element: Element, at: number, button = 0) => fireEvent.pointerDown(element, { clientX: ON_BAR, clientY: at, button, buttons: 1 });
  const up = (element: Element, at: number) => fireEvent.pointerUp(element, { clientX: ON_BAR, clientY: at });

  it("is left to be dragged: nothing's over it", () => {
    const { target, point, pointedAt } = setUpThere();
    point(y);
    expect(pointedAt()).toBe("5080");
    expect(target()).toBeNull();
  });

  it("goes to the mark when it's clicked, on letting go", () => {
    const { list, point, jumps } = setUpThere();
    point(y);
    down(list, y);
    expect(jumps).toEqual([]);
    up(list, y);
    expect(jumps).toEqual([5080]);
    expect(list.scrollTop).toBe(centred(5080));
  });

  it("doesn't when it was dragged, by however little", () => {
    const { list, point, jumps } = setUpThere();
    point(y);
    down(list, y);
    list.scrollTop += 375;
    up(list, y + 1);
    expect(jumps).toEqual([]);
  });

  it("doesn't when it was dragged back to where it was, or against the end of the list", () => {
    const { list, point, jumps } = setUpThere();
    point(y);
    down(list, y);
    up(list, y + 40);
    expect(jumps).toEqual([]);
  });

  it("doesn't with another button, or for a press that started somewhere else", () => {
    const { list, point, jumps } = setUpThere();
    point(y);
    down(list, y, 2);
    up(list, y);
    point(200);
    down(list, 200);
    up(list, y);
    up(list, y);
    expect(jumps).toEqual([]);
  });

  it("isn't there when the scrollbars take no room: the rows are under the marks", () => {
    const { target, point } = setUpThere({ scrollbar: 0 });
    point(y, 297);
    expect(target()).not.toBeNull();
  });

  it("isn't on the rows' edge beside it, where a mark can be clicked too", () => {
    const { target, point } = setUpThere();
    point(y, 287);
    expect(target()).not.toBeNull();
  });
});

describe("the card of the mark that's pressed", () => {
  it("stays while the pointer wobbles, and goes when it's dragged away", () => {
    const { list, body, point, pointedAt } = setUp({ marks: [markOf(5000)] });
    const { y } = markOf(5000);
    point(y);
    fireEvent.pointerDown(list, { clientX: ON_BAR, clientY: y, button: 0, buttons: 1 });
    fireEvent.pointerMove(body, { clientX: ON_BAR + 1, clientY: y + 1, buttons: 1 });
    expect(pointedAt()).toBe("5000");
    fireEvent.pointerMove(body, { clientX: ON_BAR, clientY: y + 20, buttons: 1 });
    expect(pointedAt()).toBe("");
  });
});
