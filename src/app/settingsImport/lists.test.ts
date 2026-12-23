import { describe, expect, it } from "vitest";
import { blankIdentity, type Identity } from "../../lib/identities";
import { command } from "../../test/customCommands";
import { addCommands, addedTo, addIdentities, commandAdded, freeName, identityAdded } from "./lists";

const identity = (more: Partial<Identity>): Identity => ({ ...blankIdentity(), id: "work", label: "Work", name: "Maya Chen", email: "maya@acme-studio.example", ...more });
const work = identity({});
const personal = identity({ id: "personal", label: "Personal", email: "maya@example.com" });

const deploy = command();
const open = command({ id: "open", name: "Open in Rider", program: "rider", args: ["{folder}"], places: ["palette", "open"], quiet: true, confirm: false });
const listed = (commands: { id: string; name: string }[]) => commands.map(({ id, name }) => [id, name]);

describe("custom commands from another computer", () => {
  it("are added after the ones here, which stay as they are", () => {
    const { all, added } = addCommands([deploy], [open], []);
    expect(all).toEqual([deploy, open]);
    expect(added).toEqual([open]);
  });

  it("aren't added when they're here already, whatever they're called, so importing twice adds nothing", () => {
    const { all, added } = addCommands([deploy, open], [{ ...open, id: "other", name: "Rider" }, deploy], []);
    expect(all).toEqual([deploy, open]);
    expect(added).toEqual([]);
    const once = addCommands([deploy], [open, { ...deploy, args: ["live"] }], []).all;
    expect(addCommands(once, [open, { ...deploy, args: ["live"] }], []).added).toEqual([]);
  });

  it("are there both ways when one was changed there: under a new id, with a name that isn't taken", () => {
    const { all } = addCommands([deploy], [{ ...deploy, args: ["production", "{branch}"] }], []);
    expect(listed(all)).toEqual([["deploy", "Deploy to staging"], ["deploy-2", "Deploy to staging 2"]]);
    expect(all.map(({ args }) => args[0])).toEqual(["staging", "production"]);
  });

  it("keep their id and name when only one of them is taken", () => {
    // Every computer names its own: the same id needn't be the same command.
    expect(listed(addCommands([deploy], [{ ...open, id: "deploy" }], []).added)).toEqual([["deploy-2", "Open in Rider"]]);
    expect(listed(addCommands([deploy], [{ ...open, name: "deploy to staging " }], []).added)).toEqual([["open", "deploy to staging 2"]]);
  });

  it("are kept to the repositories with the same folder names here", () => {
    const kept = { ...deploy, repositories: ["/Users/maya/feast", "/Users/maya/garden"] };
    const { all } = addCommands([], [kept], ["C:\\Projects\\feast"]);
    expect(all[0].repositories).toEqual(["C:\\Projects\\feast", "/Users/maya/garden"]);
    // So the same one, imported again, is found to be here.
    expect(addCommands(all, [kept], ["C:\\Projects\\feast"]).added).toEqual([]);
  });

  it("from before there were kinds, or several repositories, are the same as they'd be now", () => {
    const { kind: _kind, repositories: _repositories, ...older } = { ...deploy, repository: "/Users/maya/feast" };
    expect(addCommands([{ ...deploy, repositories: ["/Users/maya/feast"] }], [older], []).added).toEqual([]);
  });

  it("are left out when they're malformed, or do something this version doesn't know", () => {
    expect(addCommands([deploy], [null, 3, { id: "x" }, { ...open, kind: "teleport" }], []).added).toEqual([]);
    for (const nothing of [undefined, null, {}, "x"]) expect(addCommands([deploy], nothing, []).all).toEqual([deploy]);
    for (const nothing of [undefined, null, {}, "x"]) expect(addCommands(nothing, [deploy], []).all).toEqual([deploy]);
  });

  it("are shown with what they run and whether they ask", () => {
    expect(commandAdded(open)).toEqual({ id: "open", name: "Open in Rider", code: "rider {folder}", detail: "In the command palette and the Open menu. Runs in the background. Runs without asking." });
    expect(commandAdded(deploy).code).toBe("./tools/deploy.sh staging {branch}");
  });
});

describe("identities from another computer", () => {
  it("are added after the ones here, and only when they aren't here", () => {
    expect(addIdentities([work], [work, personal])).toEqual({ all: [work, personal], added: [personal] });
    expect(addIdentities([work, personal], [personal, { ...work, label: "Acme" }]).added).toEqual([]);
  });

  it("are there both ways when one was changed there", () => {
    const { all } = addIdentities([work], [{ ...work, email: "maya@new-acme.example" }]);
    expect(all.map(({ id, label, email }) => [id, label, email])).toEqual([["work", "Work", "maya@acme-studio.example"], ["work-2", "Work 2", "maya@new-acme.example"]]);
  });

  it("are left out when they're malformed", () => {
    expect(addIdentities([work], [null, { id: "x" }, personal]).added).toEqual([personal]);
    for (const nothing of [undefined, null, {}, 5]) expect(addIdentities([work], nothing).all).toEqual([work]);
  });

  it("are shown with who they commit as and which account they push with", () => {
    const account = { forge: "github" as const, host: "github.com", user: "maya-chen", login: "maya-chen" };
    expect(identityAdded({ ...personal, accounts: [account] })).toEqual({ id: "personal", name: "Personal", detail: "Commits as Maya Chen <maya@example.com>. Pushes to GitHub as maya-chen." });
  });
});

describe("adding to a list", () => {
  it("matches each of two alike with one of its own", () => {
    const list = { nameOf: (item: { id: string; name: string; at: number }) => item.name, renamed: (item: { id: string; name: string; at: number }, name: string) => ({ ...item, name }) };
    const [a, b] = [{ id: "a", name: "A", at: 1 }, { id: "b", name: "B", at: 1 }];
    expect(addedTo([a], [a, b], list).added).toEqual([b]);
    expect(addedTo([a, b], [b, a], list).added).toEqual([]);
  });

  it("numbers a name that's taken, going on from the number it has", () => {
    expect(freeName("Work", [])).toBe("Work");
    expect(freeName("Work", ["work"])).toBe("Work 2");
    expect(freeName("Work", ["Work", "Work 2"])).toBe("Work 3");
    expect(freeName("Work 2", ["Work 2"])).toBe("Work 3");
    expect(freeName("Release 2026", ["Release 2026"])).toBe("Release 2026 2");
  });
});
