import { describe, expect, it } from "vitest";
import {
  argsFromLines,
  blankCommand,
  commandLine,
  commandProblem,
  commandsFor,
  describeCommand,
  fill,
  fingerprint,
  folderName,
  missingValue,
  moveCommands,
  offeredIn,
  placeholdersOf,
  prepare,
  previewLine,
  readCommands,
  shortLine,
  inAMenu,
  remoteFor,
  samePath,
  shown,
  typedLine,
  valuesFor,
  type CommandRepository,
  type CommandValues,
  type CustomCommand,
} from "./customCommands";

const command = (more: Partial<CustomCommand> = {}): CustomCommand => ({
  id: "deploy",
  name: "Deploy to staging",
  program: "./tools/deploy.sh",
  args: ["staging", "{branch}"],
  places: ["branch", "palette"],
  repository: null,
  quiet: false,
  direct: false,
  confirm: true,
  ...more,
});

const values = (more: Partial<CommandValues> = {}): CommandValues => ({
  sha: "8257b84f00c1a2b3c4d5e6f708192a3b4c5d6e7f",
  branch: "feature/export",
  remote: "git@github.com:acme-studio/notebook.git",
  folder: "/work/notebook",
  repository: "notebook",
  asked: {},
  ...more,
});

const notebook: CommandRepository = {
  path: "/work/notebook",
  headCommit: "8257b84f00c1a2b3c4d5e6f708192a3b4c5d6e7f",
  headBranch: "main",
  upstream: "origin/main",
  remotes: ["origin", "upstream"],
};

describe("placeholders", () => {
  it("finds the values a command uses, what it asks for, and what Tributary doesn't know", () => {
    const found = placeholdersOf(command({ program: "{folder}/tools/release.sh", args: ["{sha}", "{ask:Version}", "--to={remote}", "{ask:Version}", "{ask}", "{bogus}", "{sha:short}"] }));
    expect([...found.uses].sort()).toEqual(["folder", "remote", "sha"]);
    // The same label asked once; {ask} on its own asks for a "Value".
    expect(found.asks).toEqual(["Version", "Value"]);
    expect(found.unknown).toEqual(["{bogus}", "{sha:short}"]);
  });

  it("takes doubled braces as braces, not placeholders", () => {
    const found = placeholdersOf(command({ args: ["{{branch}}", "--format={{.Name}}"] }));
    expect(found.uses.size).toBe(0);
    expect(found.unknown).toEqual([]);
    expect(fill("{{branch}} is {branch}", values())).toBe("{branch} is feature/export");
  });

  it("fills in each value, in the middle of an argument too", () => {
    expect(fill("--branch={branch}", values())).toBe("--branch=feature/export");
    expect(fill("{repository}@{sha}", values())).toBe("notebook@8257b84f00c1a2b3c4d5e6f708192a3b4c5d6e7f");
    expect(fill("{folder}/build", values())).toBe("/work/notebook/build");
    expect(fill("v{ask:Version}", values({ asked: { Version: "1.4.0" } }))).toBe("v1.4.0");
    // Not known, so left as it is.
    expect(fill("{bogus}", values())).toBe("{bogus}");
  });

  it("shows what's missing as it's told to", () => {
    expect(fill("{branch} {ask:Version}", values({ branch: null }))).toBe("{branch} {ask:Version}");
    expect(fill("{branch} {ask:Version}", values({ branch: null }), () => "")).toBe(" ");
  });
});

describe("running one", () => {
  it("passes each argument whole: a value with spaces or a shell's characters stays one argument", () => {
    const run = prepare(command({ args: ["staging", "{branch}", "{ask:Note}"] }), values({ branch: "fix/a b;rm -rf ~", asked: { Note: "it's $HOME | `x`" } }));
    expect(run).toEqual({ program: "./tools/deploy.sh", args: ["staging", "fix/a b;rm -rf ~", "it's $HOME | `x`"] });
  });

  it("trims the program, not the arguments", () => {
    expect(prepare(command({ program: "  ./tools/deploy.sh ", args: [" padded "] }), values())).toEqual({ program: "./tools/deploy.sh", args: [" padded "] });
  });

  it("says which value is missing", () => {
    expect(missingValue(command(), values({ branch: null }))).toBe("Needs a branch checked out");
    expect(missingValue(command({ args: ["{remote}"] }), values({ remote: null }))).toBe("Needs a remote");
    expect(missingValue(command({ args: ["{sha}"] }), values({ sha: null }))).toBe("Needs a commit");
    expect(missingValue(command({ args: ["{folder}", "{repository}", "{ask:Version}"] }), values({ sha: null, branch: null, remote: null }))).toBeNull();
  });
});

describe("showing one", () => {
  it("quotes what a terminal would need quoted", () => {
    expect(shown("feature/export")).toBe("feature/export");
    expect(shown("C:\\Tools\\deploy.cmd")).toBe("C:\\Tools\\deploy.cmd");
    expect(shown("two words")).toBe("'two words'");
    expect(shown("it's")).toBe(`'it'\\''s'`);
    expect(shown("")).toBe("''");
    expect(commandLine("git", ["log", "-1", "--format=%H %s"])).toBe("git log -1 '--format=%H %s'");
  });

  it("shows a command as it was typed in Settings, and as it would run in the menus", () => {
    const deploy = command({ args: ["staging", "{branch}", "a note", "{ask:Version}"] });
    expect(typedLine(deploy)).toBe("./tools/deploy.sh staging {branch} 'a note' {ask:Version}");
    expect(previewLine(deploy, values())).toBe("./tools/deploy.sh staging feature/export 'a note' '<Version>'");
    expect(previewLine(deploy, values({ asked: { Version: "1.4.0" } }))).toBe("./tools/deploy.sh staging feature/export 'a note' 1.4.0");
  });

  it("reads one argument from each line, leaving out blank ones", () => {
    expect(argsFromLines("staging\n{branch}\n\n  \r\n--force ")).toEqual(["staging", "{branch}", "--force "]);
    expect(argsFromLines("")).toEqual([]);
  });

  it("describes where it's offered and how it runs", () => {
    expect(describeCommand(command())).toBe("In the branch menu and the command palette.");
    expect(describeCommand(command({ places: [], repository: "/work/notebook", quiet: true }))).toBe("Not in any menu. Only in notebook. Runs quietly.");
    expect(describeCommand(command({ places: ["commit"], args: ["{ask:Version}", "{ask:Notes}"], confirm: false }))).toBe("In the commit menu. Asks for “Version” and “Notes” first.");
    expect(describeCommand(command({ places: ["commit"], confirm: false }))).toBe("In the commit menu. Runs without asking.");
    expect(describeCommand(command({ direct: true }))).toBe("In the branch menu and the command palette. In the menu itself, not under Custom commands.");
    // Only the command palette: there's no menu for it to be in.
    expect(describeCommand(command({ places: ["palette"], direct: true }))).toBe("In the command palette.");
  });
});

describe("a long line in a menu", () => {
  const wsl = "wsl.exe -d Ubuntu-24.04 --cd C:\\sources\\release-buddy --exec bash /home/fabio/sources/git-tools/Taggle/taggle.sh . 06a39b1 --dry-run";

  it("stays whole when it fits", () => {
    expect(shortLine("./tools/deploy.sh staging feature/themes")).toBe("./tools/deploy.sh staging feature/themes");
    expect(shortLine("a".repeat(64))).toBe("a".repeat(64));
  });

  it("is cut in the middle, keeping the program and more of the end, where the values and options are", () => {
    expect(shortLine(wsl)).toBe("wsl.exe -d Ubuntu-24.04 … Taggle/taggle.sh . 06a39b1 --dry-run");
    expect(shortLine("./tools/tag-release.sh --repo notebook --branch feature/themes --commit 8000268 --notes docs/release-notes.md --dry-run")).toBe(
      "./tools/tag-release.sh … docs/release-notes.md --dry-run",
    );
  });

  it("is cut between arguments, or between a path's folders, not in a word", () => {
    for (const line of [wsl, `npm run check -- ${"word ".repeat(30)}--last`, `./run.sh ${"/very/long/path".repeat(8)} --fast`]) {
      const [head, tail] = shortLine(line).split(" … ");
      expect(line.startsWith(head)).toBe(true);
      expect(line.endsWith(tail)).toBe(true);
      const after = line[line.length - tail.length - 1];
      expect([" ", "/", "\\"]).toContain(after);
    }
  });

  it("is never longer than asked, even with no spaces to cut at", () => {
    for (const line of [wsl, "y".repeat(200), `${"z".repeat(100)} --last`]) {
      for (const max of [40, 64, 90]) expect(shortLine(line, max).length).toBeLessThanOrEqual(max);
    }
    expect(shortLine("y".repeat(200), 21)).toBe(`${"y".repeat(7)} … ${"y".repeat(11)}`);
  });
});

describe("where one is offered", () => {
  it("can be in the menu itself when it's in the commit or branch menu", () => {
    expect(inAMenu(command({ places: ["commit"] }))).toBe(true);
    expect(inAMenu(command({ places: ["branch", "palette"] }))).toBe(true);
    expect(inAMenu(command({ places: ["palette"] }))).toBe(false);
    expect(inAMenu(command({ places: [] }))).toBe(false);
  });

  const everywhere = command({ id: "a", places: ["commit", "branch", "palette"] });
  const notebookOnly = command({ id: "b", places: ["commit"], repository: "/work/notebook/" });
  const elsewhere = command({ id: "c", places: ["commit"], repository: "/work/website" });

  it("is in the places it's set for, in its repository or in every one", () => {
    expect(offeredIn(everywhere, "palette", "/work/website")).toBe(true);
    expect(offeredIn(notebookOnly, "commit", "/work/notebook")).toBe(true);
    expect(offeredIn(notebookOnly, "branch", "/work/notebook")).toBe(false);
    expect(commandsFor([everywhere, notebookOnly, elsewhere], "commit", "/work/notebook").map((one) => one.id)).toEqual(["a", "b"]);
  });

  it("knows a folder written another way", () => {
    expect(samePath("/work/notebook/", "/work/notebook")).toBe(true);
    expect(samePath("C:\\Work\\Notebook", "c:/work/notebook")).toBe(true);
    // Not on a Mac or Linux, where case matters.
    expect(samePath("/work/Notebook", "/work/notebook")).toBe(false);
    expect(folderName("C:\\Work\\Notebook\\")).toBe("Notebook");
  });
});

describe("saving one", () => {
  it("needs a name no other command has, and a program", () => {
    const others = [command({ id: "other", name: "Open the build page" })];
    expect(commandProblem(command({ name: "  " }), others)).toBe("Give it a name.");
    expect(commandProblem(command({ name: "open the build page " }), others)).toBe("Another command is called “open the build page”.");
    expect(commandProblem(command({ program: " " }), others)).toBe("Choose the program it runs.");
    expect(commandProblem(command(), others)).toBeNull();
    // Its own name is fine, when it's changed.
    expect(commandProblem(command({ id: "other", name: "Open the build page" }), others)).toBeNull();
  });

  it("starts a new one in the commit and branch menus, asking first", () => {
    const blank = blankCommand(null);
    expect(blank).toMatchObject({ name: "", program: "", args: [], places: ["commit", "branch"], repository: null, quiet: false, confirm: true, direct: false });
    expect(blank.id).not.toBe(blankCommand(null).id);
  });

  it("knows a command by what it runs, not its name", () => {
    expect(fingerprint(command({ name: "Another name" }))).toBe(fingerprint(command()));
    expect(fingerprint(command({ args: ["production", "{branch}"] }))).not.toBe(fingerprint(command()));
    expect(fingerprint(command({ program: " ./tools/deploy.sh" }))).toBe(fingerprint(command()));
  });
});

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
    expect(read[1]).toEqual({ id: "odd", name: "Odd", program: "make", args: ["test"], places: ["commit"], repository: null, quiet: false, confirm: true, direct: false });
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

  it("moves a command kept to one repository to the one with the same folder name here", () => {
    const moved = moveCommands(
      [command({ id: "a", repository: "/Users/maya/notebook" }), command({ id: "b", repository: "/Users/maya/website" }), command({ id: "c" }), command({ id: "d", repository: "/work/notebook" })],
      ["/work/notebook", "/work/garden"],
    );
    expect(moved.map((one) => one.repository)).toEqual(["/work/notebook", "/Users/maya/website", null, "/work/notebook"]);
  });
});

describe("its values", () => {
  it("come from the commit picked, with the checked-out branch", () => {
    expect(valuesFor(notebook, { kind: "commit", sha: "e1e1e1" }, { origin: "git@github.com:acme-studio/notebook.git" })).toEqual({
      sha: "e1e1e1",
      branch: "main",
      remote: "git@github.com:acme-studio/notebook.git",
      folder: "/work/notebook",
      repository: "notebook",
      asked: {},
    });
  });

  it("come from the branch picked, with its own remote", () => {
    const picked = valuesFor(notebook, { kind: "branch", branch: "feature/export", sha: "e1e1e1", remote: "upstream" }, { origin: "o", upstream: "u" });
    expect(picked).toMatchObject({ sha: "e1e1e1", branch: "feature/export", remote: "u" });
  });

  it("come from what's checked out, in the command palette", () => {
    expect(valuesFor(notebook, { kind: "head" }, {})).toMatchObject({ sha: notebook.headCommit, branch: "main", remote: "origin" });
    expect(valuesFor({ ...notebook, headBranch: null, headCommit: null }, { kind: "head" }, {})).toMatchObject({ sha: null, branch: null });
  });

  it("use the branch's remote, the checked-out branch's, origin, then the first", () => {
    expect(remoteFor(notebook, { kind: "branch", branch: "x", sha: "s", remote: "upstream" })).toBe("upstream");
    // A remote that's gone: origin.
    expect(remoteFor(notebook, { kind: "branch", branch: "x", sha: "s", remote: "gone" })).toBe("origin");
    expect(remoteFor({ ...notebook, upstream: "upstream/main" }, { kind: "head" })).toBe("upstream");
    // A remote with a slash in its name.
    expect(remoteFor({ ...notebook, remotes: ["origin", "team/eu"], upstream: "team/eu/main" }, { kind: "commit", sha: "s" })).toBe("team/eu");
    expect(remoteFor({ ...notebook, remotes: ["fork", "team"], upstream: null }, { kind: "head" })).toBe("fork");
    expect(remoteFor({ ...notebook, remotes: [], upstream: null }, { kind: "head" })).toBeNull();
  });
});
