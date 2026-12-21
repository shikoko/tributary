import { describe, expect, it } from "vitest";
import { blankCommand, commandProblem, describeCommand, fillParts, fingerprint, optionWords, problemStep, stepProblem, suggestedName, previewLine, pickedForYou, runMode, typedLine, withRunMode } from "../customCommands";
import { command, values } from "../../test/customCommands";

describe("showing one", () => {
  it("shows a command as it was typed in Settings, and as it would run in the menus", () => {
    const deploy = command({ args: ["staging", "{branch}", "a note", "{ask:Version}"] });
    expect(typedLine(deploy)).toBe('./tools/deploy.sh staging {branch} "a note" {ask:Version}');
    expect(previewLine(deploy, values())).toBe('./tools/deploy.sh staging feature/export "a note" <Version>');
    expect(previewLine(deploy, values({ asked: { Version: "1.4.0" } }))).toBe('./tools/deploy.sh staging feature/export "a note" 1.4.0');
  });

  it("shows the file or the page a command opens, as it is", () => {
    const file = command({ kind: "file", program: "{folder}/Feast Game.uproject", args: [] });
    expect(typedLine(file)).toBe("{folder}/Feast Game.uproject");
    expect(previewLine(file, values())).toBe("/work/notebook/Feast Game.uproject");
    const web = command({ kind: "web", program: "https://ci.example.com/{repository}/tree/{branch}?tab=jobs&q=a b", args: [] });
    expect(previewLine(web, values())).toBe("https://ci.example.com/notebook/tree/feature/export?tab=jobs&q=a b");
  });

  it("picks out the values it filled in, and what's missing", () => {
    expect(fillParts("-Project={folder}\\Feast.uproject", values())).toEqual([
      { text: "-Project=", kind: "typed" },
      { text: "/work/notebook", kind: "value" },
      { text: "\\Feast.uproject", kind: "typed" },
    ]);
    expect(fillParts("{{x}} {branch}:{ask:Version}", values({ branch: null }), (name) => `<${name}>`)).toEqual([
      { text: "{x} ", kind: "typed" },
      { text: "<branch>", kind: "missing" },
      { text: ":", kind: "typed" },
      { text: "<ask:Version>", kind: "missing" },
    ]);
    expect(fillParts("", values())).toEqual([]);
  });

  it("describes where it's offered and how it runs", () => {
    expect(describeCommand(command())).toBe("In the command palette and the branch menu.");
    expect(describeCommand(command({ places: ["commit", "open"] }))).toBe("In the Open menu and the commit menu.");
    expect(describeCommand(command({ places: [], repositories: ["/work/notebook"], quiet: true }))).toBe("Not in any menu. Only in notebook. Runs in the background.");
    expect(describeCommand(command({ places: ["palette"], app: true, confirm: false }))).toBe("In the command palette. Stays open, like an app. Runs without asking.");
    // An app because its program opens a window, when that's known.
    expect(describeCommand(command({ places: ["palette"] }), true)).toBe("In the command palette. Stays open, like an app.");
    expect(describeCommand(command({ places: ["palette"] }))).toBe("In the command palette.");
    expect(describeCommand(command({ places: ["palette"], repositories: ["/work/notebook", "D:\\Projects\\feast"] }))).toBe("In the command palette. Only in notebook and feast.");
    expect(describeCommand(command({ places: ["commit"], args: ["{ask:Version}", "{ask:Notes}"], confirm: false }))).toBe("In the commit menu. Asks for “Version” and “Notes” first.");
    expect(describeCommand(command({ places: ["commit"], confirm: false }))).toBe("In the commit menu. Runs without asking.");
    expect(describeCommand(command({ direct: true }))).toBe("In the command palette and the branch menu. In the menu itself, not under Custom commands.");
    // One that opens something opens without asking, and isn't quiet or not.
    expect(describeCommand(command({ kind: "web", places: ["palette"], quiet: true, confirm: false }))).toBe("In the command palette. Opens without asking.");
    // Only the command palette: there's no menu for it to be in.
    expect(describeCommand(command({ places: ["palette"], direct: true }))).toBe("In the command palette.");
  });
});

describe("its options, in a few words", () => {
  it("say where it's offered, how it runs, and whether it asks first", () => {
    expect(optionWords(command({ repositories: ["/work/studio"] }))).toEqual(["Only in studio", "Shows its output", "Asks before it runs"]);
    expect(optionWords(command({ app: true }))).toEqual(["In every repository", "An app that stays open", "Asks before it runs"]);
    expect(optionWords(command(), true)).toEqual(["In every repository", "An app that stays open", "Asks before it runs"]);
    expect(optionWords(command({ app: false }), true)).toEqual(["In every repository", "Shows its output", "Asks before it runs"]);
    expect(optionWords(command({ repositories: ["/work/studio", "/work/notebook", "/work/garden"] }))[0]).toBe("Only in studio, notebook and garden");
    expect(optionWords(command({ quiet: true, confirm: false }))).toEqual(["In every repository", "Runs in the background", "Runs without asking"]);
    expect(optionWords(command({ kind: "file", quiet: true }))).toEqual(["In every repository", "Asks before it opens"]);
    expect(optionWords(command({ kind: "web", confirm: false }))).toEqual(["In every repository", "Opens without asking"]);
  });

  it("suggest a name for one that opens something", () => {
    expect(suggestedName(command({ kind: "file", program: "{folder}/FeastOfTheForgotten.uproject" }))).toBe("Open FeastOfTheForgotten.uproject");
    expect(suggestedName(command({ kind: "file", program: "C:\\Docs\\guide.pdf" }))).toBe("Open guide.pdf");
    expect(suggestedName(command({ kind: "web", program: "https://www.ci.example.com/{repository}/{branch}" }))).toBe("Open ci.example.com");
    // Nothing to go on.
    expect(suggestedName(command({ kind: "file", program: "{folder}/{repository}.sln" }))).toBe("");
    expect(suggestedName(command({ kind: "web", program: "{remote}" }))).toBe("");
    expect(suggestedName(command({ kind: "run" }))).toBe("");
    expect(suggestedName(command({ kind: "file", program: "  " }))).toBe("");
  });
});

describe("saving one", () => {
  it("needs what it opens: a file, or a web page's address", () => {
    expect(commandProblem(command({ kind: "file", program: " " }), [])).toBe("Choose the file it opens.");
    expect(commandProblem(command({ kind: "file", program: "Feast.uproject" }), [])).toBeNull();
    expect(commandProblem(command({ kind: "web", program: "" }), [])).toBe("Type the address of the page it opens.");
    expect(commandProblem(command({ kind: "web", program: "ci.example.com" }), [])).toBe("A web page's address starts with https:// or http://.");
    expect(commandProblem(command({ kind: "web", program: "https://ci.example.com/{branch}" }), [])).toBeNull();
    // One filled in from a value, whatever it turns out to be.
    expect(commandProblem(command({ kind: "web", program: "{remote}" }), [])).toBeNull();
  });

  it("needs a place to start it from", () => {
    expect(commandProblem(command({ places: [] }), [])).toBe("Pick at least one place to start it from.");
    expect(stepProblem(command({ places: [] }), "places", [])).toBe("Pick at least one place to start it from.");
    expect(stepProblem(command({ places: [] }), "name", [])).toBeNull();
  });

  it("checks each step on its own, and says which one isn't ready", () => {
    const blank = command({ name: "", program: "", places: [] });
    expect(stepProblem(blank, "kind", [])).toBeNull();
    expect(stepProblem(blank, "what", [])).toBe("Choose the program it runs.");
    expect(problemStep(blank, [])).toBe("what");
    expect(problemStep({ ...blank, program: "make" }, [])).toBe("places");
    expect(problemStep({ ...blank, program: "make", places: ["palette"] }, [])).toBe("name");
    expect(problemStep(command(), [])).toBeNull();
  });

  it("needs a name no other command has, and a program", () => {
    const others = [command({ id: "other", name: "Open the build page" })];
    expect(commandProblem(command({ name: "  " }), others)).toBe("Give it a name.");
    expect(commandProblem(command({ name: "open the build page " }), others)).toBe("Another command is called “open the build page”.");
    expect(commandProblem(command({ program: " " }), others)).toBe("Choose the program it runs.");
    expect(commandProblem(command(), others)).toBeNull();
    // Its own name is fine, when it's changed.
    expect(commandProblem(command({ id: "other", name: "Open the build page" }), others)).toBeNull();
  });

  it("starts a new one running a program, in the command palette, asking first", () => {
    const blank = blankCommand();
    expect(blank).toMatchObject({ name: "", kind: "run", program: "", args: [], places: ["palette"], repositories: [], quiet: false, confirm: true, direct: false });
    expect(blank.id).not.toBe(blankCommand().id);
    expect(blankCommand(["/work/studio"], "file")).toMatchObject({ kind: "file", repositories: ["/work/studio"] });
  });

  it("knows a command by what it runs, not its name", () => {
    expect(fingerprint(command({ name: "Another name" }))).toBe(fingerprint(command()));
    expect(fingerprint(command({ args: ["production", "{branch}"] }))).not.toBe(fingerprint(command()));
    expect(fingerprint(command({ program: " ./tools/deploy.sh" }))).toBe(fingerprint(command()));
    // What it does, too: opening a file isn't running it.
    expect(fingerprint(command({ kind: "file", args: [] }))).not.toBe(fingerprint(command({ args: [] })));
    expect(fingerprint(command({ kind: "file", args: [] }))).not.toBe(fingerprint(command({ kind: "web", args: [] })));
    // One that runs a program is known as it was before there was a choice.
    expect(fingerprint(command())).toBe(JSON.stringify(["./tools/deploy.sh", "staging", "{branch}"]));
  });
});

describe("how a program runs", () => {
  it("shows its output, runs in the background, or is an app that stays open", () => {
    expect(runMode(command(), false)).toBe("output");
    expect(runMode(command({ quiet: true }), false)).toBe("background");
    expect(runMode(command({ app: true }), false)).toBe("app");
  });

  it("is an app when its program opens a window, unless it's set otherwise", () => {
    expect(runMode(command(), true)).toBe("app");
    expect(pickedForYou(command(), true)).toBe(true);
    // Set to show its output, or to run in the background: as it's set.
    expect(runMode(command({ app: false }), true)).toBe("output");
    expect(pickedForYou(command({ app: false }), true)).toBe(false);
    expect(runMode(command({ quiet: true }), true)).toBe("background");
    expect(pickedForYou(command({ quiet: true }), true)).toBe(false);
    // Set to be one: not picked for it.
    expect(pickedForYou(command({ app: true }), true)).toBe(false);
    expect(pickedForYou(command(), false)).toBe(false);
  });

  it("leaves it to its program when picking the same as the program gives", () => {
    expect(withRunMode("app", true)).toEqual({ quiet: false, app: undefined });
    expect(withRunMode("app", false)).toEqual({ quiet: false, app: true });
    expect(withRunMode("output", true)).toEqual({ quiet: false, app: false });
    expect(withRunMode("output", false)).toEqual({ quiet: false, app: undefined });
    expect(withRunMode("background", true)).toEqual({ quiet: true, app: false });
    expect(withRunMode("background", false)).toEqual({ quiet: true, app: undefined });
    // Each one, picked, runs as picked.
    for (const opensAWindow of [true, false]) {
      for (const mode of ["output", "background", "app"] as const) {
        expect(runMode({ ...command(), ...withRunMode(mode, opensAWindow) }, opensAWindow)).toBe(mode);
      }
    }
  });

  it("keeps an app picked for its program when it's changed to another that opens a window, and not one that doesn't", () => {
    const picked = { ...command(), ...withRunMode("app", true) };
    expect(runMode(picked, true)).toBe("app");
    expect(runMode(picked, false)).toBe("output");
  });
});
