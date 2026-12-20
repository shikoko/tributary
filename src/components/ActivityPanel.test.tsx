import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LogEntry } from "../api";
import type { CustomRun } from "../lib/customRuns";
import { CustomRuns, GitCommands, showsOutput, type OpenRun } from "./ActivityPanel";

const FOLDER = "/work/notebook";

function aRun(more: Partial<CustomRun> = {}): CustomRun {
  return { id: 1, name: "Open in Unreal", line: "UnrealEditor Notebook.uproject", folder: FOLDER, started: 0, ended: null, status: "running", code: null, output: "", quiet: false, app: false, ...more };
}

function anEntry(more: Partial<LogEntry> = {}): LogEntry {
  return { id: 7, started: 0, durationMs: 12, folder: FOLDER, args: ["status", "--porcelain"], success: true, output: "", background: false, ...more };
}

const runs = (list: CustomRun[], open: OpenRun | null) => renderToStaticMarkup(<CustomRuns runs={list} folder={FOLDER} open={open} setOpen={() => {}} onStop={() => {}} />);
const commands = (list: LogEntry[], open: number | null) => renderToStaticMarkup(<GitCommands entries={list} onlyHere open={open} setOpen={() => {}} />);

/** The buttons in `html`, by what they're called. */
function buttons(html: string): string[] {
  return [...html.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((match) => match[1]);
}

describe("whether a custom command's output shows", () => {
  const waiting: OpenRun = { id: 1, waits: true };
  const clicked: OpenRun = { id: 1, waits: false };

  it("shows only the open run's", () => {
    expect(showsOutput(aRun({ output: "hello\n" }), null)).toBe(false);
    expect(showsOutput(aRun({ output: "hello\n" }), { id: 2, waits: false })).toBe(false);
  });

  it("shows nothing while a run has printed nothing, opened by itself or clicked", () => {
    expect(showsOutput(aRun(), waiting)).toBe(false);
    expect(showsOutput(aRun(), clicked)).toBe(false);
  });

  it("shows what a run printed as soon as it prints, while it runs and after", () => {
    expect(showsOutput(aRun({ output: "LogInit: started\n" }), waiting)).toBe(true);
    expect(showsOutput(aRun({ output: "LogInit: started\n" }), clicked)).toBe(true);
    expect(showsOutput(aRun({ output: "done\n", status: "done", code: 0, ended: 5 }), waiting)).toBe(true);
  });

  it("keeps a run that opened by itself closed when it ends having printed nothing, and opens it when clicked", () => {
    const ended = aRun({ status: "done", code: 0, ended: 30_500 });
    expect(showsOutput(ended, waiting)).toBe(false);
    expect(showsOutput(ended, clicked)).toBe(true);
    const stopped = aRun({ status: "stopped", code: null, ended: 30_500 });
    expect(showsOutput(stopped, waiting)).toBe(false);
    expect(showsOutput(stopped, clicked)).toBe(true);
  });

  it("shows a run that failed with an exit code, though it printed nothing", () => {
    expect(showsOutput(aRun({ status: "failed", code: 1, ended: 300 }), waiting)).toBe(true);
  });
});

describe("the Custom commands tab", () => {
  it("has no box under a run that's running and hasn't printed anything", () => {
    const html = runs([aRun()], { id: 1, waits: true });
    expect(html).not.toContain("activity-output");
    expect(html).not.toContain("<pre");
    expect(html).toContain('aria-expanded="false"');
  });

  it("copies the command from its row, with a button of its own beside the line", () => {
    const html = runs([aRun()], null);
    expect(buttons(html).slice(1)).toEqual(["Copy the command", "Stop Open in Unreal"]);
    // The row's own button holds nothing, so the copy button isn't a button inside a button.
    expect(html).toMatch(/<button class="activity-toggle"[^>]*><\/button>/);
    const copy = html.indexOf('aria-label="Copy the command"');
    expect(html.indexOf("UnrealEditor Notebook.uproject</code>")).toBeLessThan(copy);
    expect(html.indexOf("running</span>")).toBeGreaterThan(copy);
  });

  it("reads out what the row says on the row's button", () => {
    const html = runs([aRun({ folder: "/work/other" })], null);
    const label = buttons(html)[0];
    expect(label).toContain("Open in Unreal UnrealEditor Notebook.uproject running other");
    expect(html).toContain('title="/work/other"');
  });

  it("shows what a run printed, with a button that copies it", () => {
    const html = runs([aRun({ output: "LogInit: started\n" })], { id: 1, waits: true });
    expect(html).toContain("LogInit: started");
    expect(html).toContain('aria-expanded="true"');
    expect(buttons(html)).toContain("Copy the output");
    expect(buttons(html)).toContain("Copy the command");
  });

  it("says a run that ended printed nothing, with nothing to copy", () => {
    const html = runs([aRun({ status: "done", code: 0, ended: 30_500 })], { id: 1, waits: false });
    expect(html).toContain("(no output)");
    expect(buttons(html)).not.toContain("Copy the output");
    expect(buttons(html)).toContain("Copy the command");
  });

  it("gives a failed run's exit code under its box", () => {
    const html = runs([aRun({ status: "failed", code: 1, ended: 300 })], { id: 1, waits: true });
    expect(html).toContain("(no output)");
    expect(html).toContain("Exit code 1");
  });

  it("says when none have run", () => {
    expect(runs([], null)).toContain("No custom commands have run yet.");
  });

  it("shows an app that's still open as open, with no spinner and nothing to stop", () => {
    const html = runs([aRun({ app: true, output: "LogInit: started\n" })], { id: 1, waits: true });
    expect(html).toContain('class="activity-status ok open"');
    expect(html).not.toContain("spin");
    expect(html).toContain('<span class="activity-badge custom-open"><span class="chip-text">open</span></span>');
    expect(html).not.toContain(">running<");
    expect(buttons(html)).not.toContain("Stop Open in Unreal");
    expect(buttons(html)[0]).toContain("Open in Unreal UnrealEditor Notebook.uproject open");
    // Its output, as for any run.
    expect(html).toContain("LogInit: started");
    expect(buttons(html)).toContain("Copy the output");
  });

  it("shows an app that has closed as done, with how long it was open", () => {
    const html = runs([aRun({ app: true, status: "done", code: 0, ended: 2 * 3600_000 + 14 * 60_000, output: "LogExit: Exiting.\n" })], { id: 1, waits: false });
    expect(html).toContain('class="activity-status ok"');
    expect(html).not.toContain("custom-open");
    expect(html).not.toContain(">open<");
    expect(html).toMatch(/<span class="activity-duration">[^<]+<\/span>/);
    expect(html).not.toContain('<span class="activity-duration"></span>');
    expect(html).toContain("LogExit: Exiting.");
  });

  it("shows an app that failed as failed, like any run", () => {
    const html = runs([aRun({ app: true, status: "failed", code: 3, ended: 2000 })], { id: 1, waits: true });
    expect(html).toContain('class="activity-status"');
    expect(html).toContain("Exit code 3");
    expect(html).not.toContain("custom-open");
  });

  it("still spins, with Stop, for a program that isn't an app", () => {
    const html = runs([aRun({ app: false })], null);
    expect(html).toContain('class="activity-status running"');
    expect(html).toContain("activity-badge custom-running");
    expect(buttons(html)).toContain("Stop Open in Unreal");
  });
});

describe("the Git commands tab", () => {
  it("copies the command from its row, and what git printed from its box", () => {
    const html = commands([anEntry({ output: " M notes.md\n" })], 7);
    expect(html).toContain("M notes.md");
    expect(buttons(html).slice(1)).toEqual(["Copy the command", "Copy the output"]);
    expect(buttons(html)[0]).toContain("git status --porcelain");
    expect(html).toMatch(/<button class="activity-toggle"[^>]*><\/button>/);
  });

  it("says a command printed nothing, with nothing to copy", () => {
    const html = commands([anEntry()], 7);
    expect(html).toContain("(no output)");
    expect(buttons(html)).not.toContain("Copy the output");
  });

  it("has no box under a command that isn't open", () => {
    expect(commands([anEntry({ output: "x" })], null)).not.toContain("activity-output");
  });

  it("says when there are none", () => {
    expect(commands([], null)).toContain("No git commands yet.");
  });
});
