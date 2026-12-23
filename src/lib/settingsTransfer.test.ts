import { describe, expect, it } from "vitest";
import { applySettings, collectSettings } from "./settingsTransfer";

/** A Storage in memory. */
function memory(entries: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    clear: () => map.clear(),
  };
}

describe("moving settings", () => {
  it("saves settings but not what only makes sense on this computer", () => {
    const file = collectSettings(
      memory({
        "tributary.zoom": "1.1",
        "tributary.tabs.list": "[]",
        // Workspaces are sets of this computer's folders.
        "tributary.tabs.workspaces": '{"current":"first","list":[]}',
        "tributary.place./Users/maya/feast": "{}",
        "tributary.recentRepositories": "[]",
        "tributary.commitDrafts": '{"/Users/maya/feast":{"summary":"Fix the menu","description":"","amend":false}}',
        // Git keeps the sign-ins on this computer only.
        "tributary.accounts.signedIn": '[{"forge":"github","host":"github.com","user":"maya-chen","login":"maya-chen"}]',
        "tributary.pins:/Users/maya/feast": '["refs/heads/main"]',
        // Identities go along; which repository was given which is this computer's.
        "tributary.identities": '[{"id":"work","label":"Work","name":"Maya Chen","email":"maya@acme-studio.example"}]',
        "tributary.identities.used": '{"/Users/maya/feast":"work"}',
        // How the details panel shows a commit goes along: its folded parts, and Collapse all.
        "tributary.details.folded": '["people"]',
        "tributary.changes.all": "false",
        "other.thing": "1",
      }),
      new Date("2026-11-09T10:00:00Z"),
    );
    expect(file.settings).toEqual({
      zoom: "1.1",
      "pins:/Users/maya/feast": '["refs/heads/main"]',
      identities: '[{"id":"work","label":"Work","name":"Maya Chen","email":"maya@acme-studio.example"}]',
      "details.folded": '["people"]',
      "changes.all": "false",
    });
    expect(file.exported).toBe("2026-11-09T10:00:00.000Z");
  });

  it("puts repository settings on the repository with the same folder name", () => {
    const storage = memory();
    const result = applySettings(
      { app: "Tributary", version: 1, exported: "", settings: { zoom: "1.2", "pins:/Users/maya/feast": "[1]", "pins:/home/x/other": "[2]", bad: "{" } },
      storage,
      ["C:\\Projects\\feast"],
    );
    expect(result).toEqual({ settings: 3, repositories: 1 });
    expect(storage.getItem("tributary.zoom")).toBe("1.2");
    expect(storage.getItem("tributary.pins:C:\\Projects\\feast")).toBe("[1]");
    expect(storage.getItem("tributary.pins:/home/x/other")).toBe("[2]");
    expect(() => applySettings({ app: "Other" }, storage, [])).toThrow();
  });

  it("takes custom commands along, but not which ones have run here, so imported ones ask first", () => {
    // Put in the branch menu itself, which goes along too.
    // Saved before there was a choice of what it does, so without one.
    // Kept to no repository the way it was before there could be several.
    const deploy = { id: "deploy", name: "Deploy to staging", program: "./tools/deploy.sh", args: ["staging", "{branch}"], places: ["branch"], repository: null, quiet: false, confirm: false, direct: true };
    const open = { id: "open", name: "Open Feast", kind: "file", program: "Feast.uproject", args: [], places: ["open"], repositories: [], quiet: false, confirm: true, direct: false };
    const file = collectSettings(
      memory({
        "tributary.customCommands": JSON.stringify([deploy, open]),
        "tributary.customCommands.trusted": JSON.stringify(['["./tools/deploy.sh","staging","{branch}"]']),
      }),
    );
    expect(Object.keys(file.settings)).toEqual(["customCommands"]);
    // Nor taken from a file that has it.
    const storage = memory();
    applySettings({ ...file, settings: { ...file.settings, "customCommands.trusted": '["anything"]' } }, storage, []);
    expect(storage.getItem("tributary.customCommands.trusted")).toBeNull();
    const { repository: _repository, ...rest } = deploy;
    expect(JSON.parse(storage.getItem("tributary.customCommands")!)).toEqual([{ ...rest, kind: "run", repositories: [] }, open]);
  });

  it("puts a command kept to some repositories on the repositories with the same folder names", () => {
    // As it was saved before there could be several, and now.
    const command = (id: string, repository: string | null) => ({ id, name: id, program: "make", args: [], places: ["commit"], repository, quiet: false, confirm: true });
    const several = { id: "d", name: "d", program: "make", args: [], places: ["commit"], repositories: ["/Users/maya/feast", "/Users/maya/notes"], quiet: false, confirm: true };
    const storage = memory();
    const result = applySettings(
      {
        app: "Tributary",
        version: 1,
        exported: "",
        settings: { customCommands: JSON.stringify([command("a", "/Users/maya/feast"), command("b", "/Users/maya/garden"), command("c", null), { broken: true }, several]) },
      },
      storage,
      ["C:\\Projects\\feast", "C:\\Projects\\notes"],
    );
    expect(result).toEqual({ settings: 1, repositories: 2 });
    const saved = JSON.parse(storage.getItem("tributary.customCommands")!) as { id: string; repositories: string[] }[];
    // Anything malformed is left out.
    expect(saved.map((one) => [one.id, one.repositories])).toEqual([
      ["a", ["C:\\Projects\\feast"]],
      ["b", ["/Users/maya/garden"]],
      ["c", []],
      ["d", ["C:\\Projects\\feast", "C:\\Projects\\notes"]],
    ]);
  });

  it("adds the themes in the file to the ones made here, instead of replacing them", () => {
    const theme = (id: string, name: string, accent: string) => ({ id, name, start: "catppuccin-mocha", main: { accent }, set: {}, aside: [] });
    const file = collectSettings(memory({ "tributary.appearance": JSON.stringify({ theme: "dark", darkTheme: "own-1", ownThemes: [theme("own-1", "Work", "#94e2d5")] }) }));
    const storage = memory({ "tributary.appearance": JSON.stringify({ theme: "dark", darkTheme: "own-1", ownThemes: [theme("own-1", "My Mocha", "#f5c2e7")] }) });
    const kept = () => JSON.parse(storage.getItem("tributary.appearance")!) as { darkTheme: string; ownThemes: { id: string; name: string }[] };
    expect(applySettings(file, storage, [])).toEqual({ settings: 1, repositories: 0 });
    expect(kept().ownThemes.map((one) => [one.id, one.name])).toEqual([["own-1", "My Mocha"], ["own-2", "Work"]]);
    // The theme in use there is in use here.
    expect(kept().darkTheme).toBe("own-2");
    // Importing the file again adds nothing.
    applySettings(file, storage, []);
    expect(kept().ownThemes.length).toBe(2);
    // Settings that can't be read are as good as none.
    const broken = memory({ "tributary.appearance": "{" });
    applySettings(file, broken, []);
    expect(broken.getItem("tributary.appearance")).toBe(file.settings.appearance);
    // A file without them leaves the ones here alone.
    applySettings({ ...file, settings: { zoom: "1.1" } }, storage, []);
    expect(kept().ownThemes.length).toBe(2);
  });
});
