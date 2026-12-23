import { describe, expect, it } from "vitest";
import type { RepoSnapshot, WorktreeStatus } from "../api";
import { DEFAULT_COLUMNS, type ColumnOptions } from "../components/commitList/layout";
import type { CustomCommand } from "../lib/customCommands";
import { change, conflict, mergeStatus } from "../test/conflicts";
import { paletteCommands, type PaletteContext } from "./paletteCommands";
import type { Preferences } from "./usePreferences";

const command = (more: Partial<CustomCommand>): CustomCommand => ({
  id: "deploy",
  name: "Deploy to staging",
  kind: "run",
  program: "./tools/deploy.sh",
  args: ["staging", "{branch}"],
  places: ["palette"],
  repositories: [],
  quiet: false,
  direct: false,
  confirm: true,
  ...more,
});

function palette(list: CustomCommand[] | null, columnOptions: ColumnOptions = DEFAULT_COLUMNS, worktree: WorktreeStatus | null = null, canChange = true) {
  const calls: string[] = [];
  const saved: ColumnOptions[] = [];
  const ctx = {
    menus: [],
    snapshot: { path: "/work/notebook", commits: [], unlisted: [], hiddenRefs: [], operation: null, worktree, user: null, remotes: ["origin"] } as unknown as RepoSnapshot,
    tabs: [],
    canChange,
    localBranches: new Set<string>(),
    branchLabel: "main",
    focused: false,
    preferences: { activityOpen: false, sidebarOpen: true, dense: false, columnOptions, setColumnOptions: (options: ColumnOptions) => saved.push(options) } as unknown as Preferences,
    run: () => {},
    switchTab: () => {},
    setFocus: () => {},
    setHidden: () => {},
    openSettings: () => calls.push("settings"),
    highlightMine: () => {},
    customCommands: list
      ? {
          list,
          pick: (picked: CustomCommand) => calls.push(`pick ${picked.id}`),
          add: () => calls.push("add"),
          manage: () => calls.push("manage"),
        }
      : undefined,
  } satisfies PaletteContext;
  return { commands: paletteCommands(ctx), calls, saved };
}

describe("custom commands in the command palette", () => {
  it("lists those offered there in this repository, found by what they run too", () => {
    const { commands, calls } = palette([
      command({}),
      command({ id: "release", name: "Start a release", args: ["{ask:Version}"] }),
      command({ id: "check", name: "Check this commit", places: ["commit"] }),
      command({ id: "website", name: "Publish the website", repositories: ["/work/website"] }),
    ]);
    const custom = commands.filter((one) => one.group === "Custom command");
    expect(custom.map((one) => one.label)).toEqual(["Deploy to staging", "Start a release…", "Edit custom commands…"]);
    expect(custom[0].keywords).toBe("./tools/deploy.sh staging {branch}");
    custom[0].run();
    custom[1].run();
    custom[2].run();
    expect(calls).toEqual(["pick deploy", "pick release", "manage"]);
  });

  it("offers to set one up when there are none", () => {
    const { commands, calls } = palette([]);
    const setUp = commands.find((one) => one.label === "Set up a custom command…");
    expect(setUp?.group).toBe("Custom command");
    setUp!.run();
    expect(calls).toEqual(["add"]);
  });

  it("aren't there without them", () => {
    const { commands } = palette(null);
    expect(commands.some((one) => one.group === "Custom command")).toBe(false);
    expect(commands.some((one) => one.id === "settings")).toBe(true);
  });
});

describe("the branch labels' places in the command palette", () => {
  const places = (columns: ColumnOptions) => palette(null, columns).commands.filter((one) => one.label.startsWith("Branch labels")).map((one) => one.label);

  it("lists the two they aren't in", () => {
    expect(places(DEFAULT_COLUMNS)).toEqual(["Branch labels beside the message", "Branch labels under the message"]);
    // Settings saved before the choice: in a column.
    expect(places({ ...DEFAULT_COLUMNS, labels: undefined })).toEqual(["Branch labels beside the message", "Branch labels under the message"]);
    expect(places({ ...DEFAULT_COLUMNS, labels: "message" })).toEqual(["Branch labels in a column", "Branch labels under the message"]);
    expect(places({ ...DEFAULT_COLUMNS, labels: "under" })).toEqual(["Branch labels in a column", "Branch labels beside the message"]);
  });

  it("moves them, and leaves the other options as they were", () => {
    const columns: ColumnOptions = { ...DEFAULT_COLUMNS, sha: false, dateFormat: "exact" };
    const { commands, saved } = palette(null, columns);
    commands.find((one) => one.label === "Branch labels under the message")!.run();
    expect(saved).toEqual([{ ...columns, labels: "under" }]);
  });
});

describe("staging everything from the command palette", () => {
  const offered = (worktree: WorktreeStatus | null, canChange = true) =>
    palette(null, DEFAULT_COLUMNS, worktree, canChange).commands.filter((one) => one.group === "Changes").map((one) => one.label);
  const staged = [change("a.ts", "modified")];
  const unstaged = [change("b.ts", "untracked")];

  it("is there only while something isn't staged, and unstaging only while something is", () => {
    expect(offered({ staged, unstaged: [], conflicts: [] })).toEqual(["Unstage all changes"]);
    expect(offered({ staged: [], unstaged, conflicts: [] })).toEqual(["Stage all changes"]);
    expect(offered({ staged, unstaged, conflicts: [] })).toEqual(["Stage all changes", "Unstage all changes"]);
    expect(offered(null)).toEqual([]);
    expect(offered({ staged, unstaged, conflicts: [] }, false)).toEqual([]);
  });

  it("leaves conflicts out, fixed or not", () => {
    expect(offered(mergeStatus([conflict("a.ts", { conflicts: 1 }), conflict("b.ts", { fixed: "theirs" })]))).toEqual([]);
    expect(offered(mergeStatus([conflict("a.ts", { conflicts: 1 })], ["new.ts"]))).toEqual(["Unstage all changes"]);
  });
});
