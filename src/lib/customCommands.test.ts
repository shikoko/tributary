import { describe, expect, it } from "vitest";
import { fingerprint, fromLine, moveCommands, offeredIn, prepare, readCommands, typedLine } from "./customCommands";
import { command, values } from "../test/customCommands";

describe("reading them from settings", () => {
  it("leaves out anything malformed", () => {
    expect(readCommands(null)).toEqual([]);
    expect(readCommands({ id: "x" })).toEqual([]);
    const read = readCommands([
      command(),
      { id: "no-program", name: "Broken", args: [] },
      { id: "bad-args", name: "Broken", program: "x", args: [1] },
      "text",
      { id: "odd", name: "Odd", program: "make", args: ["test"], places: ["commit", "toolbar"], repository: 7, quiet: "yes" },
    ]);
    expect(read.map((one) => one.id)).toEqual(["deploy", "odd"]);
    expect(read[1]).toEqual({ id: "odd", name: "Odd", kind: "run", program: "make", args: ["test"], places: ["commit"], repositories: [], quiet: false, confirm: true, direct: false });
  });

  it("reads what each one does: one saved before there was a choice runs a program", () => {
    const { kind: _kind, ...old } = command();
    expect(readCommands([old])[0].kind).toBe("run");
    expect(readCommands([command({ kind: "file", program: "Feast.uproject", args: [] })])[0].kind).toBe("file");
    expect(readCommands([command({ kind: "web", program: "https://ci.example.com", args: [] })])[0].kind).toBe("web");
    // A file or a page has no arguments.
    expect(readCommands([command({ kind: "web", program: "https://ci.example.com", args: ["x"] })])[0].args).toEqual([]);
    // Something a newer version does, which this one doesn't know: left out, rather than run.
    expect(readCommands([{ ...command(), kind: "script" }])).toEqual([]);
  });

  it("keeps one saved by the version before as it was: what it runs, where, how, and that it's trusted", () => {
    // As 0.26.0-beta.16 saves it: no kind, one argument on each line of the old window.
    const saved = {
      id: "open-in-unreal",
      name: "Open in Unreal",
      program: "C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Binaries\\Win64\\UnrealEditor.exe",
      args: ["{folder}\\FeastOfTheForgotten.uproject", " -game ", "--title=Feast of the Forgotten", "it's \"quoted\""],
      places: ["palette", "commit", "branch"],
      repository: "D:\\Projects\\feast-of-the-forgotten",
      quiet: true,
      confirm: false,
      direct: true,
    };
    const [read] = readCommands([saved]);
    // Kept to its one repository, now as a list of them.
    const { repository, ...rest } = saved;
    expect(read).toEqual({ ...rest, kind: "run", repositories: [repository] });
    expect(offeredIn(read, "palette", "d:/projects/feast-of-the-forgotten/")).toBe(true);
    expect(offeredIn(read, "palette", "D:\\Projects\\tributary")).toBe(false);
    // Trusted by what it runs, worked out as before, so it doesn't ask again.
    expect(fingerprint(read)).toBe(JSON.stringify([saved.program, ...saved.args]));
    // Shown as one line, then saved again untouched: the same program and arguments.
    expect(fromLine(typedLine(read))).toEqual({ program: saved.program, args: saved.args });
    expect(prepare(read, values())).toEqual(prepare(saved, values()));
    expect(readCommands(JSON.parse(JSON.stringify([read])))).toEqual([read]);
  });

  it("reads whether it's an app that stays open, left to its program when it isn't said", () => {
    expect(readCommands([command({ app: true })])[0].app).toBe(true);
    expect(readCommands([command({ app: false })])[0].app).toBe(false);
    expect("app" in readCommands([command()])[0]).toBe(false);
    expect("app" in readCommands([{ ...command(), app: "yes" }])[0]).toBe(false);
    // Saved and read again, the same.
    expect(readCommands(JSON.parse(JSON.stringify([command({ app: true })])))[0].app).toBe(true);
  });

  it("reads the toolbar's Open menu as a place", () => {
    expect(readCommands([command({ places: ["open", "palette", "commit", "branch"] })])[0].places).toEqual(["open", "palette", "commit", "branch"]);
  });

  it("asks before running unless it was set not to", () => {
    expect(readCommands([{ ...command(), confirm: undefined }])[0].confirm).toBe(true);
    expect(readCommands([{ ...command(), confirm: "no" }])[0].confirm).toBe(true);
    expect(readCommands([command({ confirm: false })])[0].confirm).toBe(false);
  });

  it("puts one in the menu itself only when it was set to", () => {
    expect(readCommands([command()])[0].direct).toBe(false);
    expect(readCommands([{ ...command(), direct: undefined }])[0].direct).toBe(false);
    expect(readCommands([{ ...command(), direct: "yes" }])[0].direct).toBe(false);
    expect(readCommands([command({ direct: true })])[0].direct).toBe(true);
  });

  it("reads the repositories it's kept to: several, one from before, or none for every repository", () => {
    expect(readCommands([command({ repositories: ["/work/notebook", "/work/garden"] })])[0].repositories).toEqual(["/work/notebook", "/work/garden"]);
    const { repositories: _repositories, ...before } = command();
    expect(readCommands([{ ...before, repository: "/work/notebook" }])[0].repositories).toEqual(["/work/notebook"]);
    expect(readCommands([{ ...before, repository: null }])[0].repositories).toEqual([]);
    expect(readCommands([before])[0].repositories).toEqual([]);
    // Anything else in the list is left out.
    expect(readCommands([{ ...before, repositories: ["/work/notebook", 7, "", null] }])[0].repositories).toEqual(["/work/notebook"]);
    expect(readCommands([{ ...before, repositories: "/work/notebook" }])[0].repositories).toEqual([]);
  });

  it("moves each repository a command is kept to, to the one with the same folder name here", () => {
    const kept = command({ id: "e", repositories: ["/work/notebook", "/work/garden"] });
    const moved = moveCommands(
      [
        command({ id: "a", repositories: ["/Users/maya/notebook"] }),
        command({ id: "b", repositories: ["/Users/maya/website"] }),
        command({ id: "c" }),
        command({ id: "d", repositories: ["/Users/maya/notebook", "/Users/maya/website", "/Users/maya/garden"] }),
        kept,
      ],
      ["/work/notebook", "/work/garden"],
    );
    expect(moved.map((one) => one.repositories)).toEqual([["/work/notebook"], ["/Users/maya/website"], [], ["/work/notebook", "/Users/maya/website", "/work/garden"], ["/work/notebook", "/work/garden"]]);
    // One with nothing to move is left as it was.
    expect(moved[4]).toBe(kept);
  });

  it("is offered in any of the repositories it's kept to", () => {
    const two = command({ places: ["palette"], repositories: ["/work/notebook", "C:\\Work\\Garden"] });
    expect(offeredIn(two, "palette", "/work/notebook/")).toBe(true);
    expect(offeredIn(two, "palette", "c:/work/garden")).toBe(true);
    expect(offeredIn(two, "palette", "/work/website")).toBe(false);
    expect(offeredIn(two, "commit", "/work/notebook")).toBe(false);
  });
});
