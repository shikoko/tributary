// @vitest-environment happy-dom
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import type { RepoSnapshot } from "../api";
import { protectedName, ProtectedBranchesContext } from "../lib/protectedBranches";
import { render, screen, startsWithIcon } from "../test/interface";
import { BranchMark } from "./BranchMark";
import { BranchIcon, CommitIcon, ShieldIcon } from "./Icons";
import { StatusBar } from "./StatusBar";
import { Toolbar } from "./Toolbar";

const [shield, plain, detached] = [<ShieldIcon />, <BranchIcon />, <CommitIcon />].map((icon) => render(icon).container.cloneNode(true) as Element);
const inside = (shown: ReactElement, names = ["main"]) => render(<ProtectedBranchesContext.Provider value={(label) => protectedName(label, names, ["origin"])}>{shown}</ProtectedBranchesContext.Provider>).container;

const snapshot = (headBranch: string | null) =>
  ({ name: "notebook", path: "/work/notebook", headBranch, headCommit: "c0ffee0123", bare: false, operation: null, upstream: null, remotes: ["origin"], pushRemotes: {}, webRemotes: [], commits: [], lastFetched: null }) as unknown as RepoSnapshot;

describe("a branch's icon", () => {
  it("is a shield when it's protected, and a branch when it isn't or there's none", () => {
    expect(startsWithIcon(inside(<BranchMark branch="main" size={14} />), shield)).toBe(true);
    expect(startsWithIcon(inside(<BranchMark branch="feature/export" size={14} />), plain)).toBe(true);
    expect(startsWithIcon(inside(<BranchMark branch={null} size={14} />), plain)).toBe(true);
  });
});

describe("the checked-out branch in the toolbar", () => {
  const search = { query: "", mode: "everything", matches: [], position: 0, searching: false, notLoaded: 0, truncated: false, error: null };
  const nothing = () => {};
  const bar = (head: string | null) =>
    inside(
      <Toolbar
        historyLeft={null} snapshot={snapshot(head)} running={null} ahead={0} behind={0} search={search as never} searchInput={{ current: null }}
        onSearch={nothing} onSearchStep={nothing} onSearchMode={nothing} onRemote={nothing} onPushMenu={nothing} lastFetch={null}
        sidebarOpen onToggleSidebar={nothing} teamOpen={false} onToggleTeam={nothing} forks={null} onOpenMenu={nothing} onSettings={nothing} onClose={nothing}
      />,
    ).querySelector<HTMLElement>(".head-chip")!;

  it("has a shield when it's protected, and says what that means when it's pointed at", () => {
    const chip = bar("main");
    expect(startsWithIcon(chip, shield)).toBe(true);
    expect(chip.textContent).toBe("main");
    expect(chip.title).toBe("Checked out branch\nmain is protected: it can't be deleted, and rewriting it needs its name typed");
  });

  it("is as it was otherwise", () => {
    const chip = bar("feature/export");
    expect(startsWithIcon(chip, plain)).toBe(true);
    expect(chip.title).toBe("Checked out branch");
  });

  it("has none on a detached HEAD", () => {
    expect(startsWithIcon(bar(null), detached)).toBe(true);
  });
});

describe("the checked-out branch in the status bar", () => {
  const nothing = () => {};
  const bar = (head: string | null) => {
    inside(
      <StatusBar
        snapshot={snapshot(head)} ahead={0} behind={0} running={null} hiddenCount={0} soloing={false} onShowAll={nothing} onFetch={null}
        activityOpen={false} activityFailed={false} onToggleActivity={nothing} pulse={null} teamOpen={false} onToggleTeam={nothing} onReveal={nothing}
        pruneHint={null} elsewhere={null} onElsewhere={nothing} onPrune={null} onDismissPruneHint={nothing}
      />,
    );
    return screen.getByRole("contentinfo").querySelector<HTMLElement>(".status-item.strong")!;
  };

  it("has a shield when it's protected, and says so", () => {
    const where = bar("main");
    expect(startsWithIcon(where, shield)).toBe(true);
    expect(where.textContent).toBe("main");
    expect(where.title).toContain("\nmain is protected");
  });

  it("is as it was otherwise", () => {
    const where = bar("feature/export");
    expect(startsWithIcon(where, plain)).toBe(true);
    expect(where.title).not.toContain("protected");
  });

  it("has none on a detached HEAD", () => {
    expect(startsWithIcon(bar(null), detached)).toBe(true);
  });
});
