import { describe, expect, it } from "vitest";
import { collectSettings } from "../../lib/settingsTransfer";
import { allOf, memory, settingsIn } from "../../test/storage";
import { applyImport, forgetDone, readDone, undoImport } from "./apply";

const plan = { writes: new Map<string, unknown>([["zoom", 1.1], ["rows.compact", true]]), added: 0, changed: 2 };

describe("importing what was chosen", () => {
  it("stores it, and remembers what was done until the window has said it", () => {
    const storage = settingsIn({ zoom: 1.5, previews: false });
    applyImport(plan, storage);
    expect(collectSettings(storage).settings).toEqual({ zoom: "1.1", previews: "false", "rows.compact": "true" });
    expect(readDone(storage)).toMatchObject({ added: 0, changed: 2 });
    forgetDone(storage);
    expect(readDone(storage)).toBeNull();
    expect(storage.length).toBe(3);
  });

  it("can be undone: every setting is as it was, to the letter, and those that weren't there are gone", () => {
    const start = { "tributary.zoom": "1.50", "tributary.previews": "false", other: "x" };
    const storage = memory(start);
    applyImport(plan, storage);
    const done = readDone(storage)!;
    // What's been changed since stays, when it wasn't imported.
    storage.setItem("tributary.fetch.auto", "false");
    forgetDone(storage);
    undoImport(done as Extract<typeof done, { before: unknown }>, storage);
    expect(readDone(storage)).toEqual({ undone: true });
    forgetDone(storage);
    expect(allOf(storage)).toEqual({ ...start, "tributary.fetch.auto": "false" });
  });

  it("imports all of it or nothing: when there's no room, everything is put back", () => {
    const storage = settingsIn({ zoom: 1.5 }, 1);
    const before = allOf(storage);
    expect(() => applyImport(plan, storage)).toThrow("There's no room left");
    expect(allOf(storage)).toEqual(before);
    expect(readDone(storage)).toBeNull();
  });

  it("still imports when there's only no room to remember what was there", () => {
    const storage = settingsIn({ zoom: 1.5 }, 2);
    applyImport(plan, storage);
    expect(collectSettings(storage).settings).toEqual({ zoom: "1.1", "rows.compact": "true" });
    expect(readDone(storage)).toBeNull();
  });

  it("says nothing when what was remembered can't be read", () => {
    expect(readDone(memory({ "tributary.settingsImport.undo": "{" }))).toBeNull();
    expect(readDone(memory())).toBeNull();
  });
});
