import { describe, expect, it } from "vitest";
import { memory, stored } from "../test/storage";
import { collectSettings, readSettingsText, staysHere } from "./settingsTransfer";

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

  it("takes custom commands along, but not which ones have run here, so imported ones ask first", () => {
    const file = collectSettings(memory(stored({ customCommands: [], "customCommands.trusted": ['["./tools/deploy.sh","staging"]'] }, "tributary.")));
    expect(Object.keys(file.settings)).toEqual(["customCommands"]);
  });

  it("leaves what was seen, run and dismissed here, and what's kept to undo an import", () => {
    const here = ["history", "schedule.last", "schedule.run", "forks.run", "whatsNew.seen", "tours.first", "settingsImport.undo", "lfsNoticeDismissed:/Users/maya/feast", "pruneHintDismissed:C:\\Projects\\feast"];
    expect(here.filter((name) => !staysHere(name))).toEqual([]);
    // Settings with names that start or end alike go along.
    const along = ["history.days", "history.minutes", "history.firstParent", "schedule.days", "schedule.time", "forks.auto", "forks.every", "tours.off", "tours.seen", "identities", "customCommands", "settings.repository"];
    expect(along.filter(staysHere)).toEqual([]);
  });
});

describe("a file of settings", () => {
  const file = { app: "Tributary", version: 1, exported: "2026-11-09T10:00:00.000Z", settings: { zoom: "1.1" } };

  it("is read back as it was exported", () => {
    expect(readSettingsText(JSON.stringify(file))).toEqual(file);
    const exported = collectSettings(memory({ "tributary.zoom": "1.1" }));
    expect(readSettingsText(JSON.stringify(exported, null, 2))).toEqual(exported);
  });

  it("can be one that doesn't say when it was exported", () => {
    expect(readSettingsText(JSON.stringify({ ...file, exported: undefined })).exported).toBe("");
    expect(readSettingsText(JSON.stringify({ ...file, exported: 5 })).exported).toBe("");
  });

  it("isn't anything else: other JSON, another app's, a later version's, or no settings", () => {
    const others = ["", "{", "null", "3", "[]", "{}", JSON.stringify({ ...file, app: "Other" }), JSON.stringify({ ...file, version: 2 }), JSON.stringify({ ...file, settings: null }), JSON.stringify({ ...file, settings: "zoom" })];
    for (const text of others) expect(() => readSettingsText(text), text).toThrow("That isn't a file of Tributary's settings");
  });
});
