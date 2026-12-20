import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CommandValues, CustomCommand } from "../lib/customCommands";
import { RunCustomCommandDialog } from "./RunCustomCommandDialog";

const deploy: CustomCommand = {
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
    expect(text).toContain("./tools/deploy.sh <Version> --notes=<Notes>");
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

  it("says which file it opens, filled in, with Open rather than Run", () => {
    const text = words(render({ ...deploy, name: "Open the project", kind: "file", program: "{folder}/Feast.uproject", args: [] }));
    expect(text).toMatch(/^Open the project\?/);
    expect(text).toContain("Tributary will open this file with its app: /work/notebook/Feast.uproject");
    expect(text).toMatch(/Cancel Open$/);
    expect(text).not.toContain("Run");
  });

  it("says which page it opens in the browser, filled in", () => {
    const text = words(render({ ...deploy, name: "Show the branch", kind: "web", program: "https://github.com/acme-studio/notebook/tree/{branch}", args: [] }));
    expect(text).toContain("Tributary will open this page in your browser: https://github.com/acme-studio/notebook/tree/feature/export");
    expect(text).toMatch(/Cancel Open$/);
  });
});
