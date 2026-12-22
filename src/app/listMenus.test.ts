import { describe, expect, it } from "vitest";
import { DEFAULT_COLUMNS, type ColumnOptions } from "../components/commitList/layout";
import type { PushDestination } from "../lib/pushDestinations";
import { columnMenuItems, pushMenuItems } from "./listMenus";

/** The headings' menu for `options`, and what choosing its item `label` saves. */
function choose(options: ColumnOptions, label: string): ColumnOptions | null {
  let saved: ColumnOptions | null = null;
  const items = columnMenuItems(options, (value) => (saved = value), true, () => {});
  const item = items.find((entry) => "label" in entry && entry.label === label);
  if (!item || !("onSelect" in item) || !item.onSelect) throw new Error(`no "${label}" in the menu`);
  item.onSelect();
  return saved;
}

describe("the column headings' menu", () => {
  const checked = (options: ColumnOptions) =>
    columnMenuItems(options, () => {}, true, () => {})
      .filter((entry) => "label" in entry && entry.label.startsWith("Branch labels"))
      .map((entry) => ("checked" in entry ? [entry.label, entry.checked] : []));

  it("says where the branch labels are", () => {
    expect(checked(DEFAULT_COLUMNS)).toEqual([
      ["Branch labels in a column", true],
      ["Branch labels beside the message", false],
      ["Branch labels under the message", false],
    ]);
    // Settings saved before the choice: in a column.
    expect(checked({ ...DEFAULT_COLUMNS, labels: undefined })[0]).toEqual(["Branch labels in a column", true]);
    expect(checked({ ...DEFAULT_COLUMNS, labels: "message" })).toEqual([
      ["Branch labels in a column", false],
      ["Branch labels beside the message", true],
      ["Branch labels under the message", false],
    ]);
    expect(checked({ ...DEFAULT_COLUMNS, labels: "under" })).toEqual([
      ["Branch labels in a column", false],
      ["Branch labels beside the message", false],
      ["Branch labels under the message", true],
    ]);
  });

  it("moves them, and leaves the other options as they were", () => {
    const options: ColumnOptions = { ...DEFAULT_COLUMNS, sha: false, dateFormat: "exact" };
    expect(choose(options, "Branch labels beside the message")).toEqual({ ...options, labels: "message" });
    expect(choose({ ...options, labels: "message" }, "Branch labels under the message")).toEqual({ ...options, labels: "under" });
    expect(choose({ ...options, labels: "under" }, "Branch labels in a column")).toEqual({ ...options, labels: "column" });
  });

  it("keeps the columns' own items after them", () => {
    const labels = columnMenuItems(DEFAULT_COLUMNS, () => {}, true, () => {}).map((entry) => ("label" in entry ? entry.label : ""));
    expect(labels.slice(0, 4)).toEqual(["Branch labels in a column", "Branch labels beside the message", "Branch labels under the message", "Author"]);
  });
});

describe("the menu next to Push", () => {
  const destinations: PushDestination[] = [
    { remote: "origin", usual: true, copy: { kind: "apart", ahead: 1, behind: 0 } },
    { remote: "maya", usual: false, copy: { kind: "missing" } },
    { remote: "gitlab", usual: false, copy: { kind: "apart", ahead: 1, behind: 0 } },
  ];
  const menu = (list: PushDestination[]) => {
    const pushed: string[] = [];
    const items = pushMenuItems(() => pushed.push("push"), () => {}, () => {}, list, (remote) => pushed.push(remote));
    return { items, pushed };
  };

  it("says where Push goes, and lists the other remotes under it", () => {
    const { items, pushed } = menu(destinations);
    expect(items.slice(0, 4).map((item) => [item.label, item.detail])).toEqual([
      ["Push", "To origin, where it usually goes"],
      ["Push to maya", "Doesn't have it yet"],
      ["Push to gitlab", "1 commit to push"],
      ["Sync: pull, then push", undefined],
    ]);
    expect(items[3].separated).toBe(true);
    items[1].onSelect();
    items[0].onSelect();
    expect(pushed).toEqual(["maya", "push"]);
  });

  it("is as it was with one remote", () => {
    const { items } = menu([destinations[0]]);
    expect(items.map((item) => item.label)).toEqual(["Push", "Sync: pull, then push", "Push tags…", "Push branches…", "Force push…"]);
    expect(items[0].detail).toBeUndefined();
    expect(items[1].separated).toBeFalsy();
  });

  it("lists every remote when it can't tell which Push would use", () => {
    const { items } = menu(destinations.map((destination) => ({ ...destination, usual: false })));
    expect(items.slice(0, 4).map((item) => item.label)).toEqual(["Push", "Push to origin", "Push to maya", "Push to gitlab"]);
    expect(items[0].detail).toBeUndefined();
  });
});
