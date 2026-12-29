// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { protectedName, ProtectedBranchesContext } from "../../lib/protectedBranches";
import type { RefEntry } from "../../lib/refs";
import { person, render, screen, startsWithIcon } from "../../test/interface";
import { BranchIcon, CheckIcon, CloudIcon, PinIcon, ShieldCheckIcon, ShieldIcon, TagIcon } from "../Icons";
import { RefItem, type RefHandlers } from "./RefItem";

const drawn = (icon: React.ReactElement) => render(icon).container.cloneNode(true) as Element;
const [shield, shieldTick, tick, branch, tag] = [<ShieldIcon />, <ShieldCheckIcon />, <CheckIcon />, <BranchIcon />, <TagIcon />].map(drawn);

const entry = (kind: RefEntry["kind"], name: string, more: Partial<RefEntry> = {}): RefEntry => ({ kind, name, commitId: "c0ffee", current: false, summary: "Add the welcome tour", ...more });

function draw(shown: RefEntry, more: Partial<Parameters<typeof RefItem>[0]> = {}, names = ["main", "develop", "release/0.2"]) {
  const handlers = { onSelect: vi.fn(), onActivate: vi.fn(), onContextMenu: vi.fn(), onFocus: vi.fn(), onToggleVisible: vi.fn(), onLaneHover: vi.fn() } satisfies RefHandlers;
  render(
    <ProtectedBranchesContext.Provider value={(label) => protectedName(label, names, ["origin"])}>
      <ul>
        <RefItem entry={shown} label={shown.name} icon={<BranchIcon size={13} />} selected={false} visibility={{ hidden: [], solo: [] }} handlers={handlers} {...more} />
      </ul>
    </ProtectedBranchesContext.Provider>,
  );
  const row = screen.getByRole("link");
  return { handlers, row, icon: row.querySelector<HTMLElement>(".sidebar-icon")! };
}

describe("a protected branch in the sidebar", () => {
  it("has a shield in place of its icon, and says what it means there", () => {
    const { icon, row } = draw(entry("branch", "develop"));
    expect(startsWithIcon(icon, shield)).toBe(true);
    expect(icon.title).toBe("develop is protected: it can't be deleted, and rewriting it needs its name typed");
    // The row's own words stay its name.
    expect(row.title).toBe("develop");
    // One icon, and the eye's: no padlock after the name any more.
    expect(row.querySelectorAll("svg")).toHaveLength(2);
  });

  it("has the checked-out branch's tick in the shield", () => {
    const { icon } = draw(entry("branch", "main", { current: true }));
    expect(startsWithIcon(icon, shieldTick)).toBe(true);
  });

  it("is marked when it's only on a remote", () => {
    expect(startsWithIcon(draw(entry("remote", "origin/release/0.2"), { icon: <CloudIcon size={13} /> }).icon, shield)).toBe(true);
  });

  it("is marked when it's pinned", () => {
    expect(startsWithIcon(draw(entry("branch", "develop"), { icon: <PinIcon size={13} /> }).icon, shield)).toBe(true);
  });

  it("keeps what else its row says: commits to push and pull, and that it's only here", () => {
    const { row } = draw(entry("branch", "main", { current: true }), { counts: { ahead: 2, behind: 1, upstream: "origin/main" }, localOnly: true });
    expect(row.textContent).toContain("main");
    expect(row.textContent).toContain("↑2");
    expect(row.textContent).toContain("↓1");
    expect(row.querySelector(".sidebar-local")).not.toBeNull();
  });

  it("still goes to its commit, checks out, opens its menu and hides from the shield", async () => {
    const { handlers, icon } = draw(entry("branch", "develop"));
    const you = person();
    await you.click(icon);
    expect(handlers.onSelect).toHaveBeenCalledWith("c0ffee");
    await you.dblClick(icon);
    expect(handlers.onActivate).toHaveBeenCalledTimes(1);
    await you.pointer({ keys: "[MouseRight]", target: icon });
    expect(handlers.onContextMenu).toHaveBeenCalledTimes(1);
    // One click and the two of the double-click: opening the menu leaves the graph where it is.
    expect(handlers.onSelect).toHaveBeenCalledTimes(3);
    await you.click(screen.getByRole("button", { name: "Hide develop" }));
    expect(handlers.onToggleVisible).toHaveBeenCalledTimes(1);
  });
});

describe("the sidebar's other rows", () => {
  it("keep their icons", () => {
    const { icon } = draw(entry("branch", "feature/export"));
    expect(startsWithIcon(icon, branch)).toBe(true);
    expect(icon.title).toBe("");
  });

  it("have a plain tick on a checked-out branch that isn't protected", () => {
    expect(startsWithIcon(draw(entry("branch", "feature/export", { current: true })).icon, tick)).toBe(true);
  });

  it("have no shield on a tag called main", () => {
    expect(startsWithIcon(draw(entry("tag", "main"), { icon: <TagIcon size={13} /> }).icon, tag)).toBe(true);
  });
});

describe("the lane of the branch the pointer is on", () => {
  const setUp = () => {
    const handlers = { onSelect: vi.fn(), onActivate: vi.fn(), onContextMenu: vi.fn(), onFocus: vi.fn(), onToggleVisible: vi.fn(), onLaneHover: vi.fn() } satisfies RefHandlers;
    const row = (shown: RefEntry) => (
      <ul>
        <RefItem entry={shown} label={shown.name} icon={<BranchIcon size={13} />} selected={false} visibility={{ hidden: [], solo: [] }} handlers={handlers} />
      </ul>
    );
    return { row, onLaneHover: handlers.onLaneHover };
  };
  const shown = entry("branch", "feature/export");
  const lane = { kind: "branch", name: "feature/export" };

  it("lights up, and goes out as the pointer leaves", async () => {
    const { row, onLaneHover } = setUp();
    render(row(shown));
    const you = person();
    await you.hover(screen.getByRole("link"));
    expect(onLaneHover.mock.calls).toEqual([[lane]]);
    await you.unhover(screen.getByRole("link"));
    expect(onLaneHover.mock.calls).toEqual([[lane], [null]]);
  });

  it("goes out as the branch is hidden, without the pointer leaving", async () => {
    const { row, onLaneHover } = setUp();
    const { rerender } = render(row(shown));
    const you = person();
    await you.hover(screen.getByRole("link"));
    // Drawn again as it is, it stays lit.
    rerender(row({ ...shown }));
    expect(onLaneHover.mock.calls).toEqual([[lane]]);
    rerender(row({ ...shown, hidden: true }));
    expect(onLaneHover.mock.calls).toEqual([[lane], [null]]);
    await you.unhover(screen.getByRole("link"));
    rerender(row(shown));
    expect(onLaneHover.mock.calls).toEqual([[lane], [null]]);
  });

  it("goes out when its row is taken away from under the pointer", async () => {
    const { row, onLaneHover } = setUp();
    const { unmount } = render(row(shown));
    await person().hover(screen.getByRole("link"));
    unmount();
    expect(onLaneHover.mock.calls).toEqual([[lane], [null]]);
  });

  it("isn't put out by a row that lit nothing: a hidden branch, a stash, or one the pointer has left", async () => {
    const { row, onLaneHover } = setUp();
    const you = person();
    for (const one of [{ ...shown, hidden: true }, entry("stash", "stash@{0}")]) {
      const { unmount } = render(row(one));
      await you.hover(screen.getByRole("link"));
      await you.unhover(screen.getByRole("link"));
      unmount();
    }
    expect(onLaneHover).not.toHaveBeenCalled();
    const { unmount } = render(row(shown));
    await you.hover(screen.getByRole("link"));
    await you.unhover(screen.getByRole("link"));
    unmount();
    expect(onLaneHover.mock.calls).toEqual([[lane], [null]]);
  });
});
