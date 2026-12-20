import { describe, expect, it } from "vitest";
import {
  blankCommand,
  commandLine,
  commandProblem,
  commandsFor,
  describeCommand,
  fill,
  fillParts,
  fingerprint,
  folderName,
  fromLine,
  joinLine,
  openQuote,
  optionWords,
  problemStep,
  programParts,
  programPlace,
  renamePlaceholder,
  splitLine,
  stepProblem,
  suggestPlaceholder,
  suggestedName,
  missingValue,
  moveCommands,
  offeredIn,
  placeholdersOf,
  prepare,
  previewLine,
  pickedForYou,
  readCommands,
  runMode,
  shortLine,
  inAMenu,
  remoteFor,
  repositoryFrom,
  samePath,
  shown,
  shownRepository,
  typedLine,
  valueParts,
  valuesFor,
  withRunMode,
  type CommandRepository,
  type CommandValues,
  type CustomCommand,
} from "./customCommands";

const command = (more: Partial<CustomCommand> = {}): CustomCommand => ({
  id: "deploy",
  name: "Deploy to staging",
  kind: "run",
  program: "./tools/deploy.sh",
  args: ["staging", "{branch}"],
  places: ["branch", "palette"],
  repositories: [],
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

describe("one command line", () => {
  const BUILD = "C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Build\\BatchFiles\\Build.bat";

  it("is split at spaces, as a terminal splits it", () => {
    expect(splitLine("./tools/deploy.sh staging {branch}")).toEqual(["./tools/deploy.sh", "staging", "{branch}"]);
    expect(splitLine("  npm   run   build  ")).toEqual(["npm", "run", "build"]);
    expect(splitLine("")).toEqual([]);
    expect(splitLine("   ")).toEqual([]);
  });

  it("keeps what's in quotes together, a Windows path's backslashes as they are", () => {
    expect(splitLine(`"${BUILD}" FeastEditor Win64 Development -Project={folder}\\Feast.uproject`)).toEqual([
      BUILD,
      "FeastEditor",
      "Win64",
      "Development",
      "-Project={folder}\\Feast.uproject",
    ]);
    expect(splitLine(`git commit -m 'a note' --author="Maya Chen"`)).toEqual(["git", "commit", "-m", "a note", "--author=Maya Chen"]);
    // The other quote inside, and an empty piece.
    expect(splitLine(`echo "it's" '"quoted"' ""`)).toEqual(["echo", "it's", '"quoted"', ""]);
    // A quote that isn't closed goes on to the end.
    expect(splitLine(`echo "two words`)).toEqual(["echo", "two words"]);
  });

  it("knows a quote that isn't closed", () => {
    expect(openQuote(`echo "two words`)).toBe(true);
    expect(openQuote(`echo it's`)).toBe(true);
    expect(openQuote(`echo "it's"`)).toBe(false);
    expect(openQuote("echo plain")).toBe(false);
  });

  it("is written back so it reads the same, quoting only what needs it", () => {
    expect(shown("feature/export")).toBe("feature/export");
    expect(shown("C:\\Tools\\deploy.cmd")).toBe("C:\\Tools\\deploy.cmd");
    expect(shown("two words")).toBe('"two words"');
    expect(shown("it's")).toBe(`"it's"`);
    expect(shown('say "hi"')).toBe(`'say "hi"'`);
    expect(shown("")).toBe('""');
    expect(commandLine("git", ["log", "-1", "--format=%H %s"])).toBe('git log -1 "--format=%H %s"');
    for (const pieces of [
      [BUILD, "FeastEditor", "-Project={folder}\\Feast.uproject"],
      ["echo", "", " padded ", "it's", 'say "hi"', `both ' and "`, '"', "'", "a\tb"],
      ["wsl.exe", "-d", "Ubuntu-24.04", "--exec", "bash", "/home/fabio/taggle.sh", "."],
    ]) {
      expect(splitLine(joinLine(pieces))).toEqual(pieces);
    }
  });

  it("is read into the program and its arguments", () => {
    expect(fromLine(`"${BUILD}" FeastEditor Win64`)).toEqual({ program: BUILD, args: ["FeastEditor", "Win64"] });
    expect(fromLine("")).toEqual({ program: "", args: [] });
  });

  it("names a program by its file, and says where it is", () => {
    expect(programParts(BUILD)).toEqual({ name: "Build.bat", folder: "C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Build\\BatchFiles" });
    expect(programParts("./tools/deploy.sh")).toEqual({ name: "deploy.sh", folder: "./tools" });
    expect(programParts("/deploy")).toEqual({ name: "deploy", folder: "/" });
    expect(programParts("npm")).toEqual({ name: "npm", folder: "" });
    expect(programPlace(BUILD)).toBe("path");
    expect(programPlace("/usr/local/bin/deploy")).toBe("path");
    expect(programPlace("~/bin/notify")).toBe("path");
    expect(programPlace("{folder}/tools/deploy.sh")).toBe("path");
    expect(programPlace("./tools/deploy.sh")).toBe("repository");
    expect(programPlace("tools\\build.cmd")).toBe("repository");
    expect(programPlace("npm")).toBe("search");
  });
});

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

describe("a value Tributary doesn't know", () => {
  it("is matched to the one most likely meant", () => {
    for (const name of ["repoPath", "repo_path", "REPO-PATH", "path", "cwd", "workdir", "projectDir"]) expect(suggestPlaceholder(name), name).toBe("folder");
    for (const name of ["commit", "hash", "commitHash", "rev"]) expect(suggestPlaceholder(name), name).toBe("sha");
    for (const name of ["branchName", "branch_name", "ref", "currentBranch"]) expect(suggestPlaceholder(name), name).toBe("branch");
    for (const name of ["remoteUrl", "url", "origin"]) expect(suggestPlaceholder(name), name).toBe("remote");
    for (const name of ["repo", "repoName", "project"]) expect(suggestPlaceholder(name), name).toBe("repository");
  });

  it("is matched when a letter or two slipped", () => {
    expect(suggestPlaceholder("brnach")).toBe("branch");
    expect(suggestPlaceholder("foldr")).toBe("folder");
    expect(suggestPlaceholder("Branches")).toBe("branch");
    expect(suggestPlaceholder("shaa")).toBe("sha");
    expect(suggestPlaceholder("repositry")).toBe("repository");
  });

  it("isn't matched to anything when nothing is close", () => {
    expect(suggestPlaceholder("version")).toBeNull();
    expect(suggestPlaceholder("HOME")).toBeNull();
    expect(suggestPlaceholder("x")).toBeNull();
  });

  it("is found with other characters in its name, and can be changed to the right one everywhere", () => {
    expect(placeholdersOf(command({ args: ["{repo_path}/x", "{repo.path}", "{ask:Version}"] })).unknown).toEqual(["{repo_path}", "{repo.path}"]);
    expect(renamePlaceholder("{repoPath}\\Feast.uproject {repoPath} {{repoPath}} {repoPath:x}", "repoPath", "folder")).toBe("{folder}\\Feast.uproject {folder} {{repoPath}} {repoPath:x}");
    // Left as typed when it's run.
    expect(fill("{repo_path}", values())).toBe("{repo_path}");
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
  const notebookOnly = command({ id: "b", places: ["commit"], repositories: ["/work/notebook/"] });
  const elsewhere = command({ id: "c", places: ["commit"], repositories: ["/work/website"] });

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

  it("is tried in Settings in the open repository when it's offered there, or else the first one it's kept to", () => {
    expect(shownRepository(everywhere, "/work/website")).toBe("/work/website");
    expect(shownRepository(notebookOnly, "/work/notebook")).toBe("/work/notebook");
    // Another repository open: the one it's kept to, never the open one.
    expect(shownRepository(notebookOnly, "/work/website")).toBe("/work/notebook/");
    expect(shownRepository(command({ repositories: ["/work/website", "/work/notebook"] }), "/work/notebook")).toBe("/work/notebook");
    expect(shownRepository(command({ repositories: ["/work/website", "/work/notebook"] }), "/work/shop")).toBe("/work/website");
    // Written another way on Windows.
    expect(shownRepository(command({ repositories: ["D:\\Projects\\Feast"] }), "d:/projects/feast")).toBe("d:/projects/feast");
    // Nothing open.
    expect(shownRepository(everywhere, null)).toBeNull();
    expect(shownRepository(notebookOnly, null)).toBe("/work/notebook/");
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

describe("its values", () => {
  it("come from a repository that isn't open, as read from its folder", () => {
    const read = repositoryFrom("/work/website", { head: "e1e1e1", branch: "main", upstream: "origin/main" }, [{ name: "origin" }, { name: "fork" }]);
    expect(read).toEqual({ path: "/work/website", headCommit: "e1e1e1", headBranch: "main", upstream: "origin/main", remotes: ["origin", "fork"] });
    expect(valuesFor(read, { kind: "head" }, { origin: "git@github.com:acme-studio/website.git" })).toEqual({
      sha: "e1e1e1",
      branch: "main",
      remote: "git@github.com:acme-studio/website.git",
      folder: "/work/website",
      repository: "website",
      asked: {},
    });
    // Not read (yet), or not a repository any more: only its folder.
    expect(valuesFor(repositoryFrom("D:\\Projects\\feast", null, []), { kind: "head" }, {})).toEqual({
      sha: null,
      branch: null,
      remote: null,
      folder: "D:\\Projects\\feast",
      repository: "feast",
      asked: {},
    });
  });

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

describe("its values among what's typed", () => {
  it("are picked out of an argument, the ones Tributary knows only", () => {
    expect(valueParts("{folder}\\Feast.uproject")).toEqual([
      { text: "{folder}", value: true },
      { text: "\\Feast.uproject", value: false },
    ]);
    expect(valueParts("--branch={branch}@{sha}")).toEqual([
      { text: "--branch=", value: false },
      { text: "{branch}", value: true },
      { text: "@", value: false },
      { text: "{sha}", value: true },
    ]);
    expect(valueParts("v{ask:Version}")).toEqual([
      { text: "v", value: false },
      { text: "{ask:Version}", value: true },
    ]);
    // One it doesn't know, a label on one that takes none, and a brace written twice are typed text.
    expect(valueParts("{repoPath}/{folder:x}/{{x}}")).toEqual([{ text: "{repoPath}/{folder:x}/{{x}}", value: false }]);
    expect(valueParts("-game")).toEqual([{ text: "-game", value: false }]);
    expect(valueParts("")).toEqual([]);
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
