import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CommandRepository, CommandStep, CustomCommand } from "../lib/customCommands";
import { CommandSetup } from "./CommandSetup";

const BUILD = "C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Build\\BatchFiles\\Build.bat";

const build: CustomCommand = {
  id: "build",
  name: "Build the game code",
  kind: "run",
  program: BUILD,
  args: ["FeastEditor", "Win64", "-Project={folder}\\Feast.uproject", "{ask:Version}"],
  places: ["palette", "open", "commit"],
  repository: null,
  quiet: true,
  confirm: false,
  direct: false,
};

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

function render(command: CustomCommand, options: { isNew?: boolean; step?: CommandStep | null; repository?: CommandRepository | null; others?: CustomCommand[] } = {}) {
  return renderToStaticMarkup(
    <CommandSetup
      edit={{ command, isNew: options.isNew ?? false, step: options.step ?? null }}
      others={options.others ?? []}
      repository={options.repository === undefined ? feast : options.repository}
      addresses={{ origin: "git@github.com:acme-studio/feast.git" }}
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
    expect(text).toMatch(/^Custom commands Build the game code Try it In the command palette, the Open menu and the commit menu\. Asks for “Version” first\. Runs quietly\./);
    expect(text).toContain("What it does Change Run a program");
    expect(text).toContain("What it runs Change Build.bat");
    expect(text).toContain("Where you start it Change");
    expect(text).toContain("Name and options Change Build the game code In every repository · Runs quietly, says when it's done · Runs without asking");
    expect(text).toMatch(/Remove this command Done$/);
  });

  it("names what each Change changes", () => {
    const html = render(build);
    for (const part of ["What it does", "What it runs", "Where you start it", "Name and options"]) expect(html).toContain(`aria-label="Change ${part}"`);
  });

  it("shows the program and then its arguments, numbered, with the values filled in on the open repository", () => {
    const html = render(build);
    const text = words(html);
    expect(text).toContain("Build.bat in C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Build\\BatchFiles With these 4 arguments 1 FeastEditor 2 Win64 3 -Project= /work/feast \\Feast.uproject 4 <Version>");
    expect(html).toContain('<span class="setup-filled">/work/feast</span>');
    // What's asked for when it runs isn't known yet.
    expect(html).toMatch(/class="setup-unfilled">&lt;Version&gt;/);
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
    expect(text).not.toContain("Runs quietly");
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
    expect(text).toContain("On main, it runs: Try it Build.bat");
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
    expect(text).toContain("On main, it opens: Try it Feast.uproject in the repository's folder");
  });

  it("asks for a web page, and shows it filled in", () => {
    const text = words(render({ ...build, kind: "web", program: "https://github.com/acme-studio/feast/tree/{branch}", args: [] }, { step: "what" }));
    expect(text).toContain("Which web page should it open? Its address, with values like {branch} where they go.");
    expect(text).not.toContain("Choose a");
    expect(text).toContain("On main, it opens: Try it github.com https://github.com/acme-studio/feast/tree/ main");
  });

  it("points out a value Tributary doesn't know, with the one it most likely means", () => {
    const text = words(render({ ...build, args: ["{repoPath}\\Feast.uproject", "{commit}", "{bogus}"] }, { step: "what" }));
    expect(text).toContain("Tributary doesn't know {repoPath}. Did you mean {folder}? Use {folder}");
    expect(text).toContain("Tributary doesn't know {commit}. Did you mean {sha}? Use {sha}");
    // One that's like none of them.
    expect(text).toContain("Tributary doesn't fill in {bogus}, so it's passed as typed.");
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
    expect(text).toContain("Repositories Where it's offered. Only feast Every repository");
    expect(text).toContain("When it runs Show what it prints Run quietly, tell me when it's done");
    expect(text).toContain("Ask before it runs");
  });

  it("doesn't ask how one that opens something runs", () => {
    const text = words(render({ ...build, kind: "web", program: "https://example.com", args: [] }, { step: "name" }));
    expect(text).not.toContain("When it runs");
  });
});
