import { describe, expect, it } from "vitest";
import type { Slot } from "../../lib/days";
import { commitRow } from "../../test/interface";
import { placeAt, rowsMoved, scrollTopFor, type Rows } from "./useKeepPlace";

/** The list's rows from their names: a commit each, or a divider ("— October"). */
function rows(...names: string[]): Rows {
  const commits = names.filter((name) => !name.startsWith("—")).map((name) => commitRow(name, name));
  let next = 0;
  const slots: Slot[] = names.map((name) => (name.startsWith("—") ? { day: name.slice(2), before: next } : next++));
  return { commits, slots };
}

/** Where each commit is in `list`. */
const rowIn = (list: Rows) => (id: string) => {
  const row = list.slots.findIndex((slot) => typeof slot === "number" && list.commits[slot].id === id);
  return row < 0 ? undefined : row;
};

/** How far the list scrolls when its rows become `after`, with rows `first` to `last` of `before` on screen. */
const moved = (before: Rows, after: Rows, first: number, last: number) => rowsMoved(before, rowIn(after), first, last);

const LIST = rows("changes", "a", "x1", "x2", "b", "c", "d", "e", "f");

describe("how far the list scrolls for what's on screen to stay put", () => {
  it("is nothing when the rows above are the same", () => {
    expect(moved(LIST, LIST, 4, 7)).toBe(0);
    // What went is below.
    expect(moved(LIST, rows("changes", "a", "x1", "x2", "b", "c"), 4, 7)).toBe(0);
  });

  it("is up by what went above, and down by what came", () => {
    const without = rows("changes", "a", "b", "c", "d", "e", "f");
    expect(moved(LIST, without, 4, 7)).toBe(-2);
    expect(moved(without, LIST, 2, 5)).toBe(2);
    expect(moved(LIST, rows("changes", "new", "a", "x1", "x2", "b", "c", "d", "e", "f"), 4, 7)).toBe(1);
  });

  it("counts the dividers that came and went", () => {
    expect(moved(LIST, rows("— Today", "a", "b", "— October", "c", "d", "e", "f"), 5, 8)).toBe(-1);
    // A divider is first on screen: the commit under it stays.
    expect(moved(rows("a", "x", "— October", "b", "c"), rows("a", "— October", "b", "c"), 2, 4)).toBe(-1);
  });

  it("goes by the next commit on screen when the first went", () => {
    // x1 and x2 were first, and b, two rows under them, stays where it is.
    expect(moved(LIST, rows("changes", "a", "b", "c", "d", "e", "f"), 2, 6)).toBe(-2);
  });

  it("brings the next commit to the top when all of them on screen went", () => {
    const after = rows("changes", "a", "b", "c", "d", "e", "f");
    // Rows 2 and 3 were on screen, and b, in row 4, is in row 2 now.
    expect(moved(LIST, after, 2, 3)).toBe(0);
    expect(moved(LIST, rows("changes", "a", "x1", "f"), 3, 5)).toBe(0);
    expect(moved(LIST, rows("changes", "f"), 3, 5)).toBe(-2);
  });

  it("goes to the end of what's left when everything from there down went", () => {
    expect(moved(LIST, rows("changes", "a", "x1"), 5, 8)).toBe(-3);
  });

  it("goes to the top of a list of other commits", () => {
    expect(moved(LIST, rows("y", "z"), 5, 8)).toBe(-5);
  });

  it("is nothing at the top, where what's new comes in", () => {
    expect(moved(LIST, rows("changes", "new", "a", "b"), 0, 4)).toBe(0);
  });
});

describe("the list's place, to come back to", () => {
  const HEIGHT = 36;
  const back = (place: ReturnType<typeof placeAt>, list: Rows) => scrollTopFor(place, rowIn(list), HEIGHT);

  it("is the commit first on screen, and how far past its top it's scrolled", () => {
    expect(placeAt(LIST, HEIGHT, 4 * HEIGHT + 10)).toEqual({ scrollTop: 154, row: { id: "b", past: 10 } });
  });

  it("follows that commit when others came or went above it", () => {
    const place = placeAt(LIST, HEIGHT, 4 * HEIGHT + 10);
    expect(back(place, LIST)).toBe(154);
    expect(back(place, rows("a", "b", "c"))).toBe(HEIGHT + 10);
    expect(back(place, rows("changes", "new", "a", "x1", "x2", "b"))).toBe(5 * HEIGHT + 10);
  });

  it("is as far down as it was when that commit is gone, or was never kept", () => {
    expect(back(placeAt(LIST, HEIGHT, 154), rows("a", "c"))).toBe(154);
    expect(back({ scrollTop: 700 }, LIST)).toBe(700);
  });

  it("goes by the commit under a divider", () => {
    const list = rows("a", "b", "— October", "c", "d");
    const place = placeAt(list, HEIGHT, 2 * HEIGHT + 6);
    expect(place.row).toEqual({ id: "c", past: -30 });
    expect(back(place, list)).toBe(2 * HEIGHT + 6);
  });

  it("is the top at the top, and in a repository that's new here", () => {
    expect(placeAt(LIST, HEIGHT, 20)).toEqual({ scrollTop: 20 });
    expect(placeAt(rows(), HEIGHT, 0)).toEqual({ scrollTop: 0 });
    expect(scrollTopFor(null, rowIn(LIST), HEIGHT)).toBe(0);
  });
});
