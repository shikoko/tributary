// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { RepoSnapshot } from "../api";
import { person, render, screen, within } from "../test/interface";
import { Toolbar } from "./Toolbar";

const snapshot = { name: "notebook", path: "/work/notebook", headBranch: "main", headCommit: "c0ffee0123", bare: false, operation: null, upstream: null, remotes: ["origin"], pushRemotes: {}, webRemotes: [], commits: [], lastFetched: null } as unknown as RepoSnapshot;
const search = { query: "", mode: "everything", total: 0, current: 0, searching: false, notLoaded: 0, truncated: false, error: null } as const;

function shown(forks: boolean) {
  const nothing = () => {};
  const pressed = { team: vi.fn(), forks: vi.fn(), settings: vi.fn(), open: vi.fn() };
  render(
    <Toolbar
      historyLeft={null} snapshot={snapshot} running={null} ahead={0} behind={0} search={search} searchInput={{ current: null }}
      onSearch={nothing} onSearchStep={nothing} onSearchMode={nothing} onRemote={nothing} onPushMenu={nothing} lastFetch={null}
      sidebarOpen onToggleSidebar={nothing} teamOpen={false} onToggleTeam={pressed.team} forks={forks ? { open: false, onToggle: pressed.forks } : null}
      onOpenMenu={pressed.open} onSettings={pressed.settings}
    />,
  );
  return pressed;
}

/** The names of the buttons after the line that follows Push. */
function atTheEnd() {
  const line = screen.getByRole("banner").querySelector(".toolbar-divider")!;
  return within(line.parentElement!)
    .getAllByRole("button")
    .filter((button) => line.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING)
    .map((button) => button.getAttribute("aria-label"));
}

describe("the end of the toolbar", () => {
  it("has the team, the settings and the Open menu, and leaves closing to the repository's tab", () => {
    shown(false);
    expect(atTheEnd()).toEqual(["Team activity", "Repository settings", "Open the repository elsewhere"]);
  });

  it("has your forks too, when they're turned on", () => {
    shown(true);
    expect(atTheEnd()).toEqual(["Team activity", "Your forks", "Repository settings", "Open the repository elsewhere"]);
  });

  it("does what each button says", async () => {
    const pressed = shown(true);
    const someone = person();
    await someone.click(screen.getByRole("button", { name: "Team activity" }));
    expect(pressed.team).toHaveBeenCalledOnce();
    await someone.click(screen.getByRole("button", { name: "Your forks" }));
    expect(pressed.forks).toHaveBeenCalledOnce();
    await someone.click(screen.getByRole("button", { name: "Repository settings" }));
    expect(pressed.settings).toHaveBeenCalledOnce();
    const open = screen.getByRole("button", { name: "Open the repository elsewhere" });
    await someone.click(open);
    expect(pressed.open).toHaveBeenCalledExactlyOnceWith(open);
  });
});
