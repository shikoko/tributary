import { describe, expect, it } from "vitest";
import type { InstalledApp, RepoSnapshot } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import type { CommandRepository, CustomCommand } from "../lib/customCommands";
import { openMenuCommandItems } from "../menus/customCommandItems";
import { openMenuItems } from "./openMenu";

const snapshot = {
  path: "/work/feast",
  upstream: { name: "origin/main" },
  webRemotes: [{ name: "origin", host: "github", url: "https://github.com/acme-studio/feast" }],
} as unknown as RepoSnapshot;

const code = { name: "Visual Studio Code" } as InstalledApp;

const feast: CommandRepository = { path: "/work/feast", headCommit: "8257b84f00c1a2b3c4d5e6f708192a3b4c5d6e7f", headBranch: "main", upstream: "origin/main", remotes: ["origin"] };

const command = (more: Partial<CustomCommand>): CustomCommand => ({
  id: "open-project",
  name: "Open the project",
  kind: "file",
  program: "Feast.uproject",
  args: [],
  places: ["open"],
  repositories: [],
  quiet: false,
  confirm: false,
  direct: false,
  ...more,
});

const menu = (custom?: MenuItem[]) =>
  openMenuItems({ snapshot, editor: code, terminal: null, reveal: () => {}, openIn: () => {}, notify: () => {}, custom }).map((item) => `${item.separated ? "— " : ""}${item.label}`);

describe("the toolbar's Open menu", () => {
  it("is as it was without custom commands in it", () => {
    expect(menu()).toEqual(["Open on GitHub", expect.stringMatching(/^Show in (Explorer|Finder)$/), "— Open in Visual Studio Code", "— Copy the folder's path"]);
  });

  it("has the custom commands set to be there together, after the apps and before Copy the folder's path", () => {
    const custom = openMenuCommandItems([command({}), command({ id: "build", name: "Build the game code", kind: "run", program: "./build.sh", args: [] })], feast, {}, () => {});
    expect(menu(custom)).toEqual([
      "Open on GitHub",
      expect.stringMatching(/^Show in /),
      "— Open in Visual Studio Code",
      "— Open the project",
      "Build the game code",
      "— Copy the folder's path",
    ]);
  });
});

describe("custom commands in the Open menu", () => {
  it("are those set to be there, in this repository", () => {
    const items = openMenuCommandItems(
      [
        command({ id: "a", name: "Open the project" }),
        command({ id: "b", name: "In the palette only", places: ["palette"] }),
        command({ id: "c", name: "Elsewhere", repositories: ["/work/website"] }),
        command({ id: "d", name: "Kept here", repositories: ["/work/feast/"] }),
      ],
      feast,
      {},
      () => {},
    );
    expect(items.map((item) => item.label)).toEqual(["Open the project", "Kept here"]);
  });

  it("show what they'd open or run on hover, and run on the checked-out files when picked", () => {
    const picked: string[] = [];
    const [file, page] = openMenuCommandItems(
      [command({ program: "{folder}/Feast.uproject" }), command({ id: "page", name: "Show the branch", kind: "web", program: "https://github.com/acme-studio/feast/tree/{branch}" })],
      feast,
      {},
      (one) => picked.push(one.id),
    );
    expect(file.title).toBe("/work/feast/Feast.uproject");
    expect(page.title).toBe("https://github.com/acme-studio/feast/tree/main");
    page.onSelect?.();
    expect(picked).toEqual(["page"]);
  });

  it("end in … when they ask for something, and can't be picked without a value they need", () => {
    const [asks, needs] = openMenuCommandItems(
      [command({ name: "Tag a release", kind: "run", program: "git", args: ["tag", "{ask:Version}"] }), command({ id: "push", name: "Push it", kind: "run", program: "git", args: ["push", "{remote}"] })],
      { ...feast, remotes: [], upstream: null },
      {},
      () => {},
    );
    expect(asks.label).toBe("Tag a release…");
    expect(needs.disabled).toBe(true);
    expect(needs.detail).toBe("Needs a remote");
  });
});
