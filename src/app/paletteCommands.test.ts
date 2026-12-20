import { describe, expect, it } from "vitest";
import type { RepoSnapshot } from "../api";
import type { CustomCommand } from "../lib/customCommands";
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

function palette(list: CustomCommand[] | null) {
  const calls: string[] = [];
  const ctx = {
    menus: [],
    snapshot: { path: "/work/notebook", commits: [], unlisted: [], hiddenRefs: [], operation: null, worktree: null, user: null, remotes: ["origin"] } as unknown as RepoSnapshot,
    tabs: [],
    canChange: true,
    localBranches: new Set<string>(),
    branchLabel: "main",
    focused: false,
    preferences: { activityOpen: false, sidebarOpen: true, dense: false, columnOptions: { labels: "column" } } as unknown as Preferences,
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
  return { commands: paletteCommands(ctx), calls };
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
