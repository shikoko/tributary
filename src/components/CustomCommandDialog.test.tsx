import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CommandValues, CustomCommand } from "../lib/customCommands";
import { CustomCommandDialog, insertAt } from "./CustomCommandDialog";
import { RunCustomCommandDialog } from "./RunCustomCommandDialog";

const deploy: CustomCommand = {
  id: "deploy",
  name: "Deploy to staging",
  program: "./tools/deploy.sh",
  args: ["staging", "{branch}"],
  places: ["branch", "palette"],
  repository: null,
  quiet: false,
  direct: false,
  confirm: true,
};

const notebook: CommandValues = {
  sha: "8257b84f00c1a2b3c4d5e6f708192a3b4c5d6e7f",
  branch: "feature/export",
  remote: "git@github.com:acme-studio/notebook.git",
  folder: "/work/notebook",
  repository: "notebook",
  asked: {},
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
    .trim();
}

describe("putting a value in the arguments", () => {
  it("goes where the cursor is, on its own line after an argument", () => {
    expect(insertAt("staging", 7, 7, "{branch}")).toEqual({ value: "staging\n{branch}", select: [16, 16] });
    expect(insertAt("", 0, 0, "{sha}")).toEqual({ value: "{sha}", select: [5, 5] });
    // In the middle of an argument, it's part of it.
    expect(insertAt("--branch=", 9, 9, "{branch}")).toEqual({ value: "--branch={branch}", select: [17, 17] });
    expect(insertAt("a\n\nb", 2, 2, "{sha}")).toEqual({ value: "a\n{sha}\nb", select: [7, 7] });
    expect(insertAt("--to=", 5, 5, "{remote}").value).toBe("--to={remote}");
    expect(insertAt("{folder}/", 9, 9, "{repository}").value).toBe("{folder}/{repository}");
    expect(insertAt("v", 1, 1, "{ask:Version}").value).toBe("v{ask:Version}");
    expect(insertAt("deploy", 6, 6, "{ask:Version}").value).toBe("deploy\n{ask:Version}");
  });

  it("replaces what's selected", () => {
    expect(insertAt("staging\nmain", 8, 12, "{branch}")).toEqual({ value: "staging\n{branch}", select: [16, 16] });
  });
});

describe("a custom command's window", () => {
  const render = (command: CustomCommand, more: { isNew?: boolean; sample?: CommandValues | null; remove?: boolean } = {}) =>
    renderToStaticMarkup(
      <CustomCommandDialog
        command={command}
        isNew={more.isNew ?? false}
        others={[]}
        sample={more.sample === undefined ? notebook : more.sample}
        onSave={() => {}}
        onRemove={more.remove ? () => {} : undefined}
        onCancel={() => {}}
      />,
    );

  it("shows the program, one argument on each line, and what it runs in the open repository", () => {
    const html = render(deploy, { remove: true });
    const text = words(html);
    expect(text).toContain("Edit command");
    expect(html).toContain('value="./tools/deploy.sh"');
    expect(html).toMatch(/<textarea[^>]*>staging\n\{branch\}<\/textarea>/);
    expect(text).toContain("Add: SHA Branch Remote address Folder Repository name Ask me…");
    expect(text).toContain("On feature/export, it runs: ./tools/deploy.sh staging feature/export");
    expect(text).toMatch(/Remove Cancel Save$/);
  });

  it("checks the places it's offered in", () => {
    const html = render(deploy);
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""[^>]*\/>The branch menu/);
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""[^>]*\/>The command palette/);
    expect(html).not.toMatch(/<input type="checkbox"[^>]*checked=""[^>]*\/>The commit menu/);
    expect(words(render({ ...deploy, places: [] }))).toContain("It isn't in any menu yet.");
  });

  it("can put it in the menu itself, when it's in the commit or branch menu", () => {
    const box = /<input type="checkbox"([^>]*)\/>Put it in the menu itself, not under Custom commands/;
    expect(render(deploy)).toMatch(box);
    expect(render(deploy).match(box)![1]).not.toContain("checked");
    expect(render(deploy).match(box)![1]).not.toContain("disabled");
    expect(render({ ...deploy, direct: true }).match(box)![1]).toContain('checked=""');
    // Only in the command palette: there's no menu to put it in.
    const palette = render({ ...deploy, places: ["palette"], direct: true }).match(box)![1];
    expect(palette).toContain('disabled=""');
    expect(palette).not.toContain("checked");
  });

  it("can be kept to the open repository, or the one it's kept to", () => {
    const text = words(render({ ...deploy, repository: "/work/website" }));
    expect(text).toContain("Only website Only notebook Every repository");
    expect(words(render(deploy, { sample: null }))).not.toContain("Only");
  });

  it("warns about what Tributary doesn't fill in", () => {
    expect(words(render({ ...deploy, args: ["{commit}"] }))).toContain("Tributary doesn't fill in {commit}, so it's passed as typed.");
    expect(words(render({ ...deploy, args: ["{commit}", "{sha:short}"] }))).toContain("Tributary doesn't fill in {commit}, {sha:short}, so they're passed as typed.");
  });

  it("is a new command with no Remove, and no preview until there's a program", () => {
    const text = words(render({ ...deploy, name: "", program: "", args: [] }, { isNew: true }));
    expect(text).toContain("New command");
    expect(text).not.toContain("Remove");
    expect(text).not.toContain("It runs:");
  });
});

describe("asking before a custom command runs", () => {
  const render = (command: CustomCommand, imported = false) =>
    renderToStaticMarkup(<RunCustomCommandDialog command={command} values={notebook} imported={imported} onRun={() => {}} onCancel={() => {}} />);

  it("shows exactly what will run, and where, with a way not to ask again", () => {
    const text = words(render(deploy));
    expect(text).toMatch(/^Deploy to staging\?/);
    expect(text).toContain("Tributary will run this in notebook: ./tools/deploy.sh staging feature/export");
    expect(text).toContain("Don't ask again for this command");
    expect(text).toMatch(/Cancel Run$/);
  });

  it("asks for each value it needs, showing where it goes", () => {
    const text = words(render({ ...deploy, name: "Start a release", args: ["{ask:Version}", "--notes={ask:Notes}"] }));
    expect(text).toMatch(/^Start a release Version Notes/);
    expect(text).toContain("./tools/deploy.sh '<Version>' '--notes=<Notes>'");
    // It asks every time.
    expect(text).not.toContain("Don't ask again");
  });

  it("warns about a command that came with imported settings", () => {
    const text = words(render(deploy, true));
    expect(text).toMatch(/^Run a command you imported\?/);
    expect(text).toContain("“Deploy to staging” came with settings you imported, and it hasn't run on this computer yet. Check that you know what it does.");
    expect(text).toContain("./tools/deploy.sh staging feature/export It runs in notebook.");
    expect(text).not.toContain("Don't ask again");
  });
});
