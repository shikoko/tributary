import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CommandRepository, CommandStep, CustomCommand } from "../lib/customCommands";
import { CommandSetup } from "./CommandSetup";
import { NotAProgram } from "./commandSetup/WhatStep";
import { RepositoryChips, type KnownRepository } from "./commandSetup/RepositoryChips";

const BUILD = "C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Build\\BatchFiles\\Build.bat";

const build: CustomCommand = {
  id: "build",
  name: "Build the game code",
  kind: "run",
  program: BUILD,
  args: ["FeastEditor", "Win64", "-Project={folder}\\Feast.uproject", "{ask:Version}"],
  places: ["palette", "open", "commit"],
  repositories: [],
  quiet: true,
  confirm: false,
  direct: false,
};

/** The same, kept to the repository that's open. */
const buildHere: CustomCommand = { ...build, repositories: ["/work/feast"] };

const feast: CommandRepository = {
  path: "/work/feast",
  headCommit: "8257b84f00c1a2b3c4d5e6f708192a3b4c5d6e7f",
  headBranch: "main",
  upstream: "origin/main",
  remotes: ["origin"],
};

/** The text a person reads, without the markup. */
function words(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .replace(/ ([.,?!])/g, "$1")
    .trim();
}

/** The markup without the pictures, which are for the eye only. */
function withoutPictures(html: string): string {
  return html.replace(/<div class="place-picture"[\s\S]*?<\/div><\/div><\/div>(?=<span class="setup-place-text">)/g, "");
}

const noop = () => {};

const known: KnownRepository[] = [
  { path: "/work/feast", name: "feast" },
  { path: "/work/notebook", name: "notebook" },
  { path: "D:\\Projects\\feast-art-source", name: "feast-art-source" },
];

function render(
  command: CustomCommand,
  options: { isNew?: boolean; step?: CommandStep | null; repository?: CommandRepository | null; others?: CustomCommand[]; known?: KnownRepository[] } = {},
) {
  return renderToStaticMarkup(
    <CommandSetup
      edit={{ command, isNew: options.isNew ?? false, step: options.step ?? null }}
      others={options.others ?? []}
      repository={options.repository === undefined ? feast : options.repository}
      addresses={{ origin: "git@github.com:acme-studio/feast.git" }}
      known={options.known ?? known}
      site="GitHub"
      onSave={noop}
      onRemove={noop}
      onStep={noop}
      onBack={noop}
      tryIt={async () => ({ run: 1 })}
      onStop={noop}
    />,
  );
}

const blank: CustomCommand = { ...build, id: "new", name: "", program: "", args: [], places: ["palette"], quiet: false, confirm: true };

describe("a new custom command", () => {
  it("starts by asking what it should do, one step of four, with Cancel and Next", () => {
    const html = render(blank, { isNew: true });
    const text = words(html);
    expect(text).toMatch(/^Custom commands 1 What it does 2 What it runs 3 Where you start it 4 Name What should it do\? You can change it later\./);
    expect(text).toMatch(/Cancel Next$/);
    expect(text).not.toContain("Back");
    expect(text).not.toContain("Save");
    // The steps not reached yet can't be picked.
    expect(html.match(/<button type="button" disabled=""/g)).toHaveLength(4);
    expect(html).toContain('aria-current="step"');
  });

  it("offers opening a file, opening a web page or running a program, as one choice", () => {
    const html = render(blank, { isNew: true });
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(3);
    expect(words(html)).toContain(
      "Open a file Opens a file the way double-clicking it does, like a project or a document. Open a web page Opens a link in your browser, with the branch or commit filled in. Run a program Runs a program, or a script in the repository, and shows what it prints.",
    );
    // Running a program is picked, and the only one reached with Tab.
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true" tabindex="0" class="setup-card picked">.*?Run a program/);
  });

  it("calls its second step What it opens, for a file or a page", () => {
    expect(words(render({ ...blank, kind: "file" }, { isNew: true }))).toContain("2 What it opens");
    expect(words(render({ ...blank, kind: "web" }, { isNew: true }))).toContain("2 What it opens");
  });
});

describe("a saved custom command's summary", () => {
  it("has its name, Try it, where it is and how it runs, then each part with Change", () => {
    const text = words(withoutPictures(render(build)));
    expect(text).toMatch(/^Custom commands Build the game code Try it In the command palette, the Open menu and the commit menu\. Asks for “Version” first\. Runs in the background\./);
    expect(text).toContain("What it does Change Run a program");
    expect(text).toContain("What it runs Change Build.bat");
    expect(text).toContain("Where you start it Change");
    expect(text).toContain("Name and options Change Build the game code In every repository · Runs in the background · Runs without asking");
    expect(text).toMatch(/Remove this command Done$/);
  });

  it("names what each Change changes", () => {
    const html = render(build);
    for (const part of ["What it does", "What it runs", "Where you start it", "Name and options"]) expect(html).toContain(`aria-label="Change ${part}"`);
  });

  it("shows the program and then its arguments, numbered, with the values filled in on the open repository it's kept to", () => {
    const html = render(buildHere);
    const text = words(html);
    expect(text).toContain("Build.bat in C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Build\\BatchFiles With these 4 arguments 1 FeastEditor 2 Win64 3 -Project= /work/feast \\Feast.uproject 4 <Version>");
    expect(html).toContain('<span class="setup-filled">/work/feast</span>');
    // What's asked for when it runs isn't known yet.
    expect(html).toMatch(/class="setup-unfilled">&lt;Version&gt;/);
    // It's the open one: no need to say which.
    expect(html).not.toContain("setup-shown-in");
  });

  it("leaves the values as they're typed for a command for every repository, each picked out alike", () => {
    const html = render({ ...build, args: ["{folder}\\Feast.uproject", "{branch}", "{sha}", "{remote}", "{repository}"] });
    const text = words(html);
    expect(text).toContain("With these 5 arguments 1 {folder} \\Feast.uproject 2 {branch} 3 {sha} 4 {remote} 5 {repository}");
    for (const name of ["folder", "branch", "sha", "remote", "repository"]) expect(html).toContain(`<span class="setup-filled">{${name}}</span>`);
    expect(text).not.toContain("/work/feast");
    expect(text).not.toContain("main");
    expect(html).not.toContain("setup-shown-in");
  });

  it("leaves them as typed for a command kept to several repositories, even with the open one among them", () => {
    const text = words(render({ ...build, repositories: ["/work/feast", "/work/notebook"] }));
    expect(text).toContain("3 -Project= {folder} \\Feast.uproject");
    expect(text).not.toContain("/work/");
  });

  it("fills in the folder of the one repository it's kept to when another is open, and says which", () => {
    const html = render({ ...build, repositories: ["D:\\Projects\\feast-art-source"] });
    const text = words(html);
    expect(html).toContain('<span class="setup-filled">D:\\Projects\\feast-art-source</span>');
    expect(text).not.toContain("/work/feast");
    // Its branch once it's been read from its folder; until then, where it is.
    expect(text).toContain("What it runs Change In feast-art-source: Build.bat");
  });

  it("can be tried with no repository open when it's kept to one", () => {
    const html = render({ ...build, repositories: ["/work/notebook"] }, { repository: null });
    expect(html).toMatch(/<button class="outline-button small setup-try">/);
    expect(words(html)).toContain("3 -Project= /work/notebook \\Feast.uproject");
  });

  it("shows a picture of each place it's in, and only those", () => {
    const html = render(build);
    expect(html.match(/class="place-picture"/g)).toHaveLength(3);
    expect(html).toContain("place-in-palette");
    expect(html).toContain("place-in-open");
    expect(html).toContain("place-in-commit");
    expect(html).not.toContain("place-in-branch");
    // For the eye only: the words beside them say what they are.
    expect(html.match(/class="place-picture" aria-hidden="true" inert=""/g)).toHaveLength(3);
    expect(words(withoutPictures(html))).toContain("Where you start it Change The command palette The toolbar's Open menu A commit's menu Name and options");
  });

  it("says when it isn't anywhere yet", () => {
    expect(words(render({ ...build, places: [] }))).toContain("Where you start it Change It isn't in any menu yet.");
  });

  it("is the same for one that opens a file, in its own words", () => {
    const text = words(withoutPictures(render({ ...build, kind: "file", program: "Feast.uproject", args: [], confirm: true })));
    expect(text).toContain("What it does Change Open a file");
    expect(text).toContain("What it opens Change Feast.uproject in the repository's folder");
    expect(text).toContain("In every repository · Asks before it opens");
    expect(text).not.toContain("Runs in the background");
  });
});

describe("changing one part of a saved command", () => {
  it("shows that part's own step, with the command's name to go back to, and Cancel and Save", () => {
    const text = words(render(build, { step: "kind" }));
    expect(text).toMatch(/^Build the game code What should it do\?/);
    expect(text).toMatch(/Cancel Save$/);
    expect(text).not.toContain("1 What it does");
  });

  it("shows what it runs as one command line, quoted where it needs it, with values to put in", () => {
    const html = render(build, { step: "what" });
    const text = words(html);
    expect(text).toContain("What should it run? Type it as you would in a terminal. Quotes keep spaces together.");
    expect(html).toContain(`"${BUILD}" FeastEditor Win64 -Project={folder}\\Feast.uproject {ask:Version}`.replace(/"/g, "&quot;"));
    expect(html).toContain('role="combobox"');
    expect(text).toContain("Put in: Folder {folder} Branch {branch} Commit SHA {sha} Remote address {remote} Repository name {repository} Ask me… Choose a program…");
    // For every repository: no branch, and nothing filled in.
    expect(text).toContain("It runs: Try it Build.bat");
    expect(text).not.toContain("On main");
    expect(text).not.toContain("Fills in as");
    // Kept to the open one: its branch.
    expect(words(render(buildHere, { step: "what" }))).toContain("On main, it runs: Try it Build.bat");
  });

  it("says which repository it shows when it's kept to one that isn't open", () => {
    const text = words(render({ ...build, repositories: ["/work/notebook"] }, { step: "what" }));
    expect(text).toContain("In notebook, it runs: Try it Build.bat");
    expect(text).toContain("Fills in as -Project= /work/notebook \\Feast.uproject");
    expect(text).not.toContain("/work/feast");
  });

  it("puts each argument in a box of its own, to change, move, fill in or take out, and adds one", () => {
    const html = render(buildHere, { step: "what" });
    const text = words(html);
    expect(html).toContain('<ol class="setup-arg-boxes" aria-label="Arguments">');
    expect(html.match(/<li class="setup-arg-row"/g)).toHaveLength(4);
    // Each box has the argument as it's typed, its values picked out.
    expect(html).toMatch(/aria-label="Argument 3"[^>]*value="-Project=\{folder\}\\Feast.uproject"/);
    expect(html).toContain('<span class="setup-arg-value">{folder}</span>');
    expect(html).toContain('<span class="setup-arg-value">{ask:Version}</span>');
    // With what it fills in as on the open repository, under the ones with values.
    expect(text).toContain("Fills in as -Project= /work/feast \\Feast.uproject");
    // Not under one that's only asked for when it runs.
    expect(text).not.toContain("Fills in as <Version>");
    expect(html.match(/class="setup-arg-fills"/g)).toHaveLength(1);
    for (const label of ["Move argument 1", "Put a value in argument 2", "Take out argument 4"]) expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain('title="Drag it, or use the arrow keys, to move it"');
    expect(html).toContain('aria-haspopup="menu" aria-expanded="false"');
    expect(text).toContain("Add an argument");
  });

  it("has no handle to move one argument alone, and offers adding the first", () => {
    const one = render({ ...build, args: ["-game"] }, { step: "what" });
    expect(one).toMatch(/<button type="button" class="setup-arg-grip" aria-label="Move argument 1" title="[^"]*" disabled="">/);
    expect(words(one)).toContain("With this argument");
    const none = render({ ...build, args: [] }, { step: "what" });
    expect(none).not.toContain("setup-arg-boxes");
    expect(words(none)).toContain("With no arguments Add an argument");
  });

  it("shows the arguments as a list, not boxes, in the summary", () => {
    const html = render(build);
    expect(html).toContain('<ol class="setup-arg-list">');
    expect(html).not.toContain("setup-arg-boxes");
    expect(words(html)).not.toContain("Add an argument");
  });

  it("says what it would run with no repository open, without values", () => {
    const html = render(build, { step: "what", repository: null });
    const text = words(html);
    expect(text).not.toContain("On main");
    expect(text).toContain("It runs: Try it Build.bat");
    expect(text).toContain("-Project= {folder} \\Feast.uproject");
    // Nothing to try it on.
    expect(html).toMatch(/<button class="outline-button small setup-try" disabled="" title="Open a repository to try it">/);
  });

  it("asks for a file to open, found in the repository or anywhere", () => {
    const text = words(render({ ...build, kind: "file", program: "Feast.uproject", args: [] }, { step: "what" }));
    expect(text).toContain("Which file should it open? A file in the repository, or anywhere on this computer.");
    expect(text).toContain("Ask me… Choose a file…");
    expect(text).not.toContain("Choose a program");
    expect(text).toContain("It opens: Try it Feast.uproject in the repository's folder");
    expect(words(render({ ...buildHere, kind: "file", program: "Feast.uproject", args: [] }, { step: "what" }))).toContain("On main, it opens: Try it Feast.uproject");
    expect(words(render({ ...build, kind: "file", program: "Feast.uproject", args: [], repositories: ["/work/notebook"] }, { step: "what" }))).toContain(
      "In notebook, it opens: Try it Feast.uproject",
    );
  });

  it("asks for a web page, and shows it filled in", () => {
    const text = words(render({ ...build, kind: "web", program: "https://github.com/acme-studio/feast/tree/{branch}", args: [] }, { step: "what" }));
    expect(text).toContain("Which web page should it open? Its address, with values like {branch} where they go.");
    expect(text).not.toContain("Choose a");
    expect(text).toContain("It opens: Try it github.com https://github.com/acme-studio/feast/tree/ {branch}");
    expect(words(render({ ...buildHere, kind: "web", program: "https://github.com/acme-studio/feast/tree/{branch}", args: [] }, { step: "what" }))).toContain(
      "On main, it opens: Try it github.com https://github.com/acme-studio/feast/tree/ main",
    );
  });

  it("points out a value Tributary doesn't know, with the one it most likely means", () => {
    const text = words(render({ ...build, args: ["{repoPath}\\Feast.uproject", "{commit}", "{bogus}"] }, { step: "what" }));
    expect(text).toContain("Tributary doesn't know {repoPath}. Did you mean {folder}? Use {folder}");
    expect(text).toContain("Tributary doesn't know {commit}. Did you mean {sha}? Use {sha}");
    // One that's like none of them.
    expect(text).toContain("Tributary doesn't fill in {bogus}, so it's passed as typed.");
  });

  it("says when a name comes right after {folder}, which has no slash at the end, with a button that puts one in", () => {
    const warning = "{folder} doesn't end with a slash, so put one after it. Add the slash";
    expect(words(render({ ...build, args: ["-Project={folder}Feast.uproject"] }, { step: "what" }))).toContain(warning);
    expect(words(render({ ...build, kind: "file", program: "{folder}Feast.uproject", args: [] }, { step: "what" }))).toContain(warning);
    // Not with the slash there, nor in a web page's address.
    expect(words(render(build, { step: "what" }))).not.toContain("doesn't end with a slash");
    expect(words(render({ ...build, kind: "web", program: "https://example.com/{folder}x", args: [] }, { step: "what" }))).not.toContain("doesn't end with a slash");
  });

  it("offers each place with a picture and what it fills in, the ones it's in ticked", () => {
    const html = withoutPictures(render(build, { step: "places" }));
    const text = words(html);
    expect(text).toContain("Where do you want to start it? Pick one or more. It always runs on the files you have checked out.");
    expect(text).toContain("The command palette Press Ctrl+K and type its name.");
    expect(text).toContain("The toolbar's Open menu Next to Show in Explorer.");
    expect(text).toContain("A commit's menu Fills in {sha} with the commit you right-click.");
    expect(text).toContain("A branch's menu Fills in {branch} with the branch you right-click.");
    expect(html.match(/<input type="checkbox"[^>]*checked=""/g)).toHaveLength(3);
    expect(text).toContain("Put it in the menu itself, not under Custom commands");
  });

  it("offers putting it in the menu itself only when it's in a commit's or a branch's menu", () => {
    expect(words(render({ ...build, places: ["palette", "open"] }, { step: "places" }))).not.toContain("Put it in the menu itself");
  });

  it("asks for its name, the repositories, how it runs and whether to ask", () => {
    const html = render(build, { step: "name" });
    const text = words(html);
    expect(text).toContain("What should it be called? It's the name you'll see wherever you start it.");
    expect(html).toContain('value="Build the game code"');
    expect(text).toContain("Repositories Where it's offered. Every repository Add");
    expect(text).toContain(
      "When it runs Show its output The Activity panel opens and shows its output until it's done. Run in the background Nothing opens. A message says when it's done, or if it fails. An app that stays open For programs with a window of their own: shown as open, with their output, until you close them.",
    );
    // It's set to run in the background: that card is picked, and nothing says the app was picked for it.
    expect(html).toMatch(/role="radio" aria-checked="true" tabindex="0" class="setup-card picked">.*?Run in the background/);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(text).not.toContain("Picked for you");
    expect(text).toContain("Ask before it runs");
  });

  it("picks the card it's set to: its output, or an app", () => {
    const output = render({ ...build, quiet: false }, { step: "name" });
    expect(output).toMatch(/aria-checked="true" tabindex="0" class="setup-card picked">.*?Show its output/);
    const app = render({ ...build, quiet: false, app: true }, { step: "name" });
    expect(app).toMatch(/aria-checked="true" tabindex="0" class="setup-card picked">.*?An app that stays open/);
    // Set to be one, it isn't picked for it.
    expect(words(app)).not.toContain("Picked for you");
  });

  it("says how it runs on its page", () => {
    expect(words(render({ ...build, quiet: false, app: true }))).toContain("Stays open, like an app.");
    expect(words(render({ ...build, quiet: true }))).toContain("Runs in the background");
  });

  it("shows the repositories it's kept to as chips, by their names", () => {
    const html = render({ ...build, repositories: ["/work/notebook", "D:\\Projects\\feast-art-source"] }, { step: "name" });
    const text = words(html);
    expect(text).toContain("Repositories Where it's offered. notebook feast-art-source Add");
    expect(text).not.toContain("Every repository");
    expect(html).toContain('aria-label="Take out notebook"');
    expect(html).toContain('title="D:\\Projects\\feast-art-source"');
    expect(html).toContain('aria-label="Add a repository" aria-haspopup="dialog" aria-expanded="false"');
  });

  it("doesn't ask how one that opens something runs", () => {
    const text = words(render({ ...build, kind: "web", program: "https://example.com", args: [] }, { step: "name" }));
    expect(text).not.toContain("When it runs");
  });
});

describe("a program that isn't one", () => {
  const props = { going: false, onRunItWith: noop, onOpenIt: noop };

  it("says the file can't run by itself, and offers its program or opening it", () => {
    const html = renderToStaticMarkup(<NotAProgram name="FeastOfTheForgotten.uproject" args={["-game"]} {...props} />);
    const text = words(html);
    expect(text).toBe(
      "FeastOfTheForgotten.uproject isn't a program, so it can't be run. Run the program that opens it, with the file as its first argument. Or open the file the way double-clicking it does, which leaves out -game. Choose the program that opens it… Open it as a file instead",
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("<b>FeastOfTheForgotten.uproject</b>");
  });

  it("says what opening it leaves out, quoted as it's typed, or nothing with no arguments", () => {
    expect(words(renderToStaticMarkup(<NotAProgram name="Notes.txt" args={["-game", "Feast of the Forgotten"]} {...props} />))).toContain('which leaves out -game "Feast of the Forgotten".');
    expect(words(renderToStaticMarkup(<NotAProgram name="Notes.txt" args={[]} {...props} />))).toContain("Or open the file the way double-clicking it does. Choose");
  });

  it("goes once it's fixed, without saying so again, and can't be used meanwhile", () => {
    const html = renderToStaticMarkup(<NotAProgram name="Feast.uproject" args={[]} {...props} going />);
    expect(html).toContain('class="setup-not-program going"');
    expect(html).not.toContain('role="alert"');
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });
});

describe("the repositories it's kept to", () => {
  it("are every repository when there are none, with Add", () => {
    const text = words(renderToStaticMarkup(<RepositoryChips chosen={[]} here="/work/feast" known={known} onChange={noop} />));
    expect(text).toBe("Every repository Add");
  });

  it("are named as Tributary knows them, or by their folder", () => {
    const html = renderToStaticMarkup(<RepositoryChips chosen={["/work/notebook", "/elsewhere/garden/"]} here={null} known={known} onChange={noop} />);
    expect(words(html)).toBe("notebook garden Add");
    expect(html).toContain('aria-label="Take out garden"');
  });
});
