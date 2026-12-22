// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RefLabel } from "../../api";
import { PullRequestsContext, type PullRequestLookup } from "../../lib/pullRequests";
import { act, render } from "../../test/interface";
import { RefPills } from "../RefPills";
import { MOST_LABELS, SecondLine } from "./SecondLine";

const tag = (name: string): RefLabel => ({ name, kind: "tag", current: false }) as RefLabel;
const tags = (count: number) => Array.from({ length: count }, (_, index) => tag(`v0.${index + 1}`));

/** The line's room, and what each part of it takes: a page in a test has no layout of its own. */
let room = 0;
const LABEL = 100;
const MORE = 30;
const TEXT = 100;

/** What's on `line` is wider than its room: its names are cut short. */
function tooFull(line: Element): boolean {
  const labels = [...line.querySelectorAll(".ref-pill:not(.more)")].map((label) => (label.textContent?.startsWith("long") ? 2 : 1)).reduce((sum, one) => sum + one, 0);
  const more = line.querySelectorAll(".ref-pill.more").length;
  return labels * LABEL + more * MORE + line.querySelectorAll(".second-line-text").length * TEXT > room;
}

/** The observers watching a line, to tell them that its width changed. */
const watching = new Set<() => void>();

beforeEach(() => {
  watching.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly changed: () => void) {}
      observe() {
        watching.add(this.changed);
      }
      disconnect() {
        watching.delete(this.changed);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("second-line") ? room : 50;
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
    const line = this.closest(".second-line");
    return line && tooFull(line) ? 90 : 50;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const line = (refs: RefLabel[], text = true) => (
  <SecondLine
    refs={refs}
    labels={(limit) => <RefPills refs={refs} color="#48f" limit={limit} />}
    author={text && <span className="second-line-author">Maya Chen</span>}
    date={text && <span className="second-line-date">2 days ago</span>}
  />
);

const shown = (container: HTMLElement) => [...container.querySelectorAll(".ref-pill .ref-name")].map((name) => name.textContent);

/** The line got wider or narrower. */
const resize = (width: number) =>
  act(() => {
    room = width;
    for (const changed of [...watching]) changed();
  });

describe("a commit's second line", () => {
  it("has the labels first, then the author and the date", () => {
    room = 1000;
    const { container } = render(line(tags(2)));
    expect(container.textContent).toBe("v0.1v0.2Maya Chen·2 days ago");
  });

  it("has no dot between them when only one is shown, and nothing when neither is", () => {
    room = 1000;
    const one = render(<SecondLine refs={[]} labels={() => null} date={<span>2 days ago</span>} />);
    expect(one.container.textContent).toBe("2 days ago");
    const none = render(<SecondLine refs={[]} labels={() => null} author={false} date={false} />);
    expect(none.container.querySelector(".second-line")?.childElementCount).toBe(0);
  });

  it("shows every label there's room for, up to four", () => {
    room = 1000;
    expect(shown(render(line(tags(3))).container)).toEqual(["v0.1", "v0.2", "v0.3"]);
    expect(MOST_LABELS).toBe(4);
    expect(shown(render(line(tags(7))).container)).toEqual(["v0.1", "v0.2", "v0.3", "v0.4", "+3"]);
  });

  it("puts the last ones behind +N before anything is cut short", () => {
    // Two labels, "+1" and the author and date take 330: a third label doesn't fit.
    room = 330;
    expect(shown(render(line(tags(3))).container)).toEqual(["v0.1", "v0.2", "+1"]);
    room = 329;
    expect(shown(render(line(tags(3))).container)).toEqual(["v0.1", "+2"]);
  });

  it("always keeps one label, which is cut short when even it doesn't fit", () => {
    room = 40;
    expect(shown(render(line(tags(3))).container)).toEqual(["v0.1", "+2"]);
    expect(shown(render(line(tags(1))).container)).toEqual(["v0.1"]);
  });

  it("works it out again when its width changes", () => {
    room = 1000;
    const { container } = render(line(tags(3)));
    resize(250);
    expect(shown(container)).toEqual(["v0.1", "+2"]);
    resize(1000);
    expect(shown(container)).toEqual(["v0.1", "v0.2", "v0.3"]);
  });

  it("only watches its width when it has several labels", () => {
    room = 1000;
    render(line([]));
    render(line(tags(1)));
    expect(watching.size).toBe(0);
    const { unmount } = render(line(tags(2)));
    expect(watching.size).toBe(1);
    unmount();
    expect(watching.size).toBe(0);
  });

  it("works it out again when the commit's labels change", () => {
    room = 330;
    const { container, rerender } = render(line(tags(2)));
    expect(shown(container)).toEqual(["v0.1", "v0.2"]);
    rerender(line(tags(3)));
    expect(shown(container)).toEqual(["v0.1", "v0.2", "+1"]);
    rerender(line(tags(1)));
    expect(shown(container)).toEqual(["v0.1"]);
    rerender(line([]));
    expect(shown(container)).toEqual([]);
  });

  it("works it out again when there are as many labels, with other names", () => {
    room = 400;
    const { container, rerender } = render(line([tag("long-one"), tag("long-two"), tag("v0.3")]));
    expect(shown(container)).toEqual(["long-one", "+2"]);
    rerender(line(tags(3)));
    expect(shown(container)).toEqual(["v0.1", "v0.2", "v0.3"]);
  });

  it("works it out again when pull requests' badges come in", () => {
    const requests = () => ({ find: () => undefined, byNumber: () => undefined, open: () => {}, list: [] }) as PullRequestLookup;
    room = 1000;
    const { container, rerender } = render(<PullRequestsContext.Provider value={requests()}>{line(tags(3))}</PullRequestsContext.Provider>);
    expect(shown(container)).toEqual(["v0.1", "v0.2", "v0.3"]);
    // The badges leave less room.
    room = 330;
    rerender(<PullRequestsContext.Provider value={requests()}>{line(tags(3))}</PullRequestsContext.Provider>);
    expect(shown(container)).toEqual(["v0.1", "v0.2", "+1"]);
  });
});
