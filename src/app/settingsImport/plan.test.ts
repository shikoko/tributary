import { describe, expect, it } from "vitest";
import { collectSettings } from "../../lib/settingsTransfer";
import { command } from "../../test/customCommands";
import { memory, settingsIn, stored } from "../../test/storage";
import { applyImport } from "./apply";
import { changeCount, planImport } from "./plan";
import type { Here, KindId } from "./setting";

const here = (settings: Record<string, unknown> = {}, more: Partial<Here> = {}): Here => ({ storage: settingsIn(settings), repositories: ["/work/notebook"], apps: [], systemDark: true, ...more });
const plan = (file: Record<string, unknown>, at = here(), off: KindId[] = []) => planImport(stored(file), at, new Set(off));

const theme = { id: "own-1", name: "Harbour", start: "tributary-dark", main: { accent: "#2dd4bf" }, set: {}, aside: [] };
const FILE = {
  appearance: { theme: "dark", darkTheme: "own-1", ownThemes: [theme] },
  customCommands: [command()],
  "rows.compact": true,
  "list.prNumbers": true,
  "fetch.minutes": 15,
  "sidebar.width": 300,
  "details.width": 420,
  "pins:/Users/maya/notebook": ["refs/heads/main"],
};

describe("what importing a file would do", () => {
  it("is told kind by kind, what's added first, with only the kinds that have something", () => {
    const { kinds, added, changed } = plan(FILE);
    expect(kinds.map((kind) => [kind.id, kind.added.length, changeCount(kind)])).toEqual([
      ["themes", 1, 0],
      ["commands", 1, 0],
      ["appearance", 0, 2],
      ["commitList", 0, 2],
      ["fetching", 0, 1],
      // Two widths, said once.
      ["layout", 0, 1],
      ["repositories", 0, 1],
    ]);
    expect([added, changed]).toEqual([2, 7]);
  });

  it("leaves out the kinds that aren't ticked, which stay listed", () => {
    const all = plan(FILE);
    const some = plan(FILE, here(), ["commands", "commitList", "layout", "repositories"]);
    expect(some.kinds).toEqual(all.kinds);
    expect([...some.writes.keys()]).toEqual(["appearance", "fetch.minutes"]);
    expect([some.added, some.changed]).toEqual([1, 3]);
    const none = plan(FILE, here(), all.kinds.map(({ id }) => id));
    expect([none.kinds.length, none.writes.size, none.added, none.changed]).toEqual([7, 0, 0, 0]);
  });

  it("is nothing when the file has the settings that are here", () => {
    const at = here(FILE, { repositories: ["/Users/maya/notebook"] });
    expect(plan(FILE, at)).toMatchObject({ kinds: [], added: 0, changed: 0 });
    // Nor when it has them as they are to begin with.
    expect(plan({ "rows.compact": false, zoom: 1, "sidebar.open": true, "pins:/Users/maya/notebook": [] })).toMatchObject({ kinds: [], added: 0, changed: 0 });
    // Going by what it does rather than by its text.
    expect(planImport({ zoom: "1.0", columns: '{ "graph": null, "refs": null }' }, here(), new Set()).kinds).toEqual([]);
  });

  it("is nothing for what stays on its computer, isn't known, or can't be read", () => {
    const file = { ...stored({ "customCommands.trusted": ["anything"], "tabs.list": [{}], recentRepositories: ["/x"], "settingsImport.undo": {}, "a.newer.setting": 5, "rows.compact": "yes" }), zoom: "{", "fetch.auto": 5 as unknown as string };
    expect(planImport(file, here(), new Set())).toMatchObject({ kinds: [], added: 0, changed: 0 });
    expect(planImport(file, here(), new Set()).writes.size).toBe(0);
  });

  it("reads a setting here that can't be read as it is to begin with", () => {
    const at: Here = { ...here(), storage: memory({ "tributary.rows.compact": "{", "tributary.zoom": '"big"', "tributary.appearance": "{" }) };
    const { kinds } = plan({ "rows.compact": true, zoom: 1.1 }, at);
    expect(kinds.map(({ changes }) => changes)).toEqual([[{ label: "Zoom", from: "100%", to: "110%" }], [{ label: "Compact rows", from: "Off", to: "On" }]]);
  });

  it("shows how the window looks now, and with what's ticked", () => {
    const { now, after, withThemes } = plan(FILE);
    expect([now.appearance.darkTheme, now.compact]).toEqual(["tributary-dark", false]);
    expect([after.appearance.darkTheme, after.compact]).toEqual(["own-1", true]);
    expect(withThemes.ownThemes.map(({ name }) => name)).toEqual(["Harbour"]);
    // Compact rows are the commit list's.
    expect(plan(FILE, here(), ["commitList"]).after.compact).toBe(false);
    expect(plan(FILE, here(), ["appearance"]).after).toEqual({ appearance: { ...now.appearance, ownThemes: [theme] }, compact: true });
    // A file that doesn't say leaves them as they are.
    expect(plan({ zoom: 1.1 }, here({ "rows.compact": true })).after.compact).toBe(true);
  });

  it("names the editor that opens files after importing, only when it's installed here", () => {
    const apps = [{ id: "code", name: "VS Code", kind: "editor" }, { id: "rider", name: "Rider", kind: "editor" }] as unknown as Here["apps"];
    expect(plan({ "apps.editor": "rider" }, here({}, { apps })).kinds[0]?.changes).toEqual([{ label: "Editor", from: "VS Code", to: "Rider" }]);
    expect(plan({ "apps.editor": "zed" }, here({}, { apps })).kinds).toEqual([]);
  });

  it("changes nothing before it's applied", () => {
    const at = here({ zoom: 1.2 });
    const before = JSON.stringify(collectSettings(at.storage).settings);
    plan(FILE, at);
    expect(JSON.stringify(collectSettings(at.storage).settings)).toBe(before);
  });

  it("leaves nothing to import the second time", () => {
    const at = here({ zoom: 1.2, customCommands: [command({ id: "deploy", args: ["live"] })] });
    applyImport(plan(FILE, at), at.storage);
    expect(plan(FILE, at)).toMatchObject({ kinds: [], added: 0, changed: 0 });
  });

  it("makes a new computer's settings the ones that were exported", () => {
    const there = settingsIn({ ...FILE, zoom: 1.1, "sidebar.hiddenSections": ["tags"], "ai.on": true, "columns.shown": { author: true, date: false, sha: false, dateFormat: "exact", dateKind: "authored", checks: true, labels: "message" } });
    const at = here({}, { repositories: ["/Users/maya/notebook"] });
    const file = collectSettings(there);
    applyImport(planImport(file.settings, at, new Set()), at.storage);
    const { appearance, ...rest } = collectSettings(at.storage).settings;
    const { appearance: exported, ...others } = file.settings;
    expect(Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, JSON.parse(value)]))).toEqual(Object.fromEntries(Object.entries(others).map(([key, value]) => [key, JSON.parse(value)])));
    expect(JSON.parse(appearance)).toMatchObject(JSON.parse(exported));
  });
});
