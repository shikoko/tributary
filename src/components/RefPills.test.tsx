// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { RefLabel } from "../api";
import { protectedName, ProtectedBranchesContext } from "../lib/protectedBranches";
import { person, render, screen, startsWithIcon } from "../test/interface";
import { CheckIcon, ShieldCheckIcon, ShieldIcon, TagIcon } from "./Icons";
import { RefPills } from "./RefPills";

const ref = (kind: RefLabel["kind"], name: string, current = false) => ({ kind, name, current }) as RefLabel;
const shield = render(<ShieldIcon />).container.cloneNode(true) as Element;
const shieldTick = render(<ShieldCheckIcon />).container.cloneNode(true) as Element;
const tick = render(<CheckIcon />).container.cloneNode(true) as Element;
const tag = render(<TagIcon />).container.cloneNode(true) as Element;

function draw(refs: RefLabel[], protectedBranches: string[], more: Partial<Parameters<typeof RefPills>[0]> = {}) {
  render(
    <ProtectedBranchesContext.Provider value={(label) => protectedName(label, protectedBranches, ["origin"])}>
      <RefPills refs={refs} color="#ffad1f" {...more} />
    </ProtectedBranchesContext.Provider>,
  );
  return (name: string) => screen.getByText(name).closest<HTMLElement>(".ref-pill")!;
}

describe("a protected branch's label", () => {
  it("starts with a shield, and says what that means when it's pointed at", () => {
    const pill = draw([ref("branch", "develop"), ref("branch", "feature/export")], ["develop"]);
    expect(startsWithIcon(pill("develop"), shield)).toBe(true);
    expect(pill("develop").title).toContain("Branch develop (local)\ndevelop is protected: it can't be deleted");
    expect(startsWithIcon(pill("feature/export"), shield)).toBe(false);
    expect(pill("feature/export").title).not.toContain("protected");
  });

  it("keeps the checked-out branch's tick, in the shield", () => {
    const pill = draw([ref("branch", "main", true)], ["main"]);
    expect(startsWithIcon(pill("main"), shieldTick)).toBe(true);
    // One mark, not a tick beside it too.
    expect(pill("main").querySelectorAll(":scope > svg")).toHaveLength(1);
    expect(pill("main").title).toContain("Checked out branch main (local)\nmain is protected");
  });

  it("is on a remote's copy, by the branch's own name", () => {
    const pill = draw([ref("remote", "origin/main")], ["main"]);
    expect(startsWithIcon(pill("origin/main"), shield)).toBe(true);
    expect(pill("origin/main").title).toContain("\nmain is protected");
  });

  it("still checks the branch out with a double click, and opens its menu", async () => {
    const onActivate = vi.fn();
    const onContextMenu = vi.fn();
    const pill = draw([ref("branch", "develop")], ["develop"], { onActivate, onContextMenu });
    const you = person();
    await you.dblClick(pill("develop").querySelector("svg")!);
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate.mock.calls[0][0]).toMatchObject({ kind: "branch", name: "develop", local: true });
    await you.pointer({ keys: "[MouseRight]", target: pill("develop") });
    expect(onContextMenu).toHaveBeenCalledTimes(1);
  });
});

describe("the other labels", () => {
  it("are as they were: a tick on the checked-out branch, and no icon on the rest", () => {
    const pill = draw([ref("branch", "feature/sync", true), ref("branch", "feature/tags")], ["main"]);
    expect(startsWithIcon(pill("feature/sync"), tick)).toBe(true);
    expect(pill("feature/tags").querySelectorAll(":scope > svg")).toHaveLength(0);
  });

  it("don't get a shield for a tag that shares a protected branch's name", () => {
    const pill = draw([ref("tag", "main")], ["main"]);
    expect(startsWithIcon(pill("main"), tag)).toBe(true);
    expect(pill("main").title).toBe("Tag main");
  });

  it("have none outside a repository, where nothing says what's protected", () => {
    render(<RefPills refs={[ref("branch", "main", true)]} color="#ffad1f" />);
    expect(startsWithIcon(screen.getByText("main").closest(".ref-pill")!, tick)).toBe(true);
  });
});

describe("the label the pointer is on", () => {
  const labels = (names: string[], onHoverPill: (pill: unknown) => void) => <RefPills refs={names.map((name) => ref("branch", name))} color="#ffad1f" onHoverPill={onHoverPill} />;
  const said = (onHoverPill: ReturnType<typeof vi.fn>) => onHoverPill.mock.calls.map(([pill]) => (pill as { name: string } | null)?.name ?? null);

  it("is said as the pointer reaches it, and as it leaves", async () => {
    const onHoverPill = vi.fn();
    render(labels(["develop"], onHoverPill));
    const you = person();
    await you.hover(screen.getByText("develop"));
    expect(said(onHoverPill)).toEqual(["develop"]);
    await you.unhover(screen.getByText("develop"));
    expect(said(onHoverPill)).toEqual(["develop", null]);
  });

  it("is left when it goes from under the pointer, by whoever listens by then", async () => {
    const before = vi.fn();
    const after = vi.fn();
    const { rerender } = render(labels(["develop", "feature/export"], before));
    await person().hover(screen.getByText("develop"));
    rerender(labels(["develop", "feature/export"], after));
    expect(said(after)).toEqual([]);
    rerender(labels(["feature/export"], after));
    expect(said(before)).toEqual(["develop"]);
    expect(said(after)).toEqual([null]);
  });

  it("isn't said to be left when a label the pointer isn't on goes", async () => {
    const onHoverPill = vi.fn();
    const { rerender, unmount } = render(labels(["develop", "feature/export"], onHoverPill));
    const you = person();
    await you.hover(screen.getByText("develop"));
    rerender(labels(["develop"], onHoverPill));
    expect(said(onHoverPill)).toEqual(["develop"]);
    await you.unhover(screen.getByText("develop"));
    unmount();
    expect(said(onHoverPill)).toEqual(["develop", null]);
  });
});
