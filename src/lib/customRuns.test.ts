import { beforeEach, describe, expect, it } from "vitest";
import { customRuns, OUTPUT_LIMIT, RUNS_KEPT, trimOutput, whyItFailed } from "./customRuns";

const start = (id: number, more: { quiet?: boolean; now?: number } = {}) =>
  customRuns.start({ id, name: `Command ${id}`, line: `./tools/run.sh ${id}`, folder: "/work/notebook", quiet: more.quiet ?? false, app: false }, more.now ?? 1000);
const run = (id: number) => customRuns.get().runs.find((one) => one.id === id)!;

beforeEach(() => customRuns.reset());

describe("custom command runs", () => {
  it("keeps what a run prints as it comes, and how it ended", () => {
    start(1);
    expect(run(1)).toMatchObject({ status: "running", started: 1000, ended: null, code: null, output: "" });
    customRuns.print(1, "Building…\n");
    customRuns.print(1, "Deployed feature/export to staging\n");
    customRuns.finish(1, { code: 0, stopped: false }, 4200);
    expect(run(1)).toMatchObject({ status: "done", ended: 4200, code: 0, output: "Building…\nDeployed feature/export to staging\n" });
  });

  it("says a run failed with its exit code, was stopped, or couldn't start", () => {
    start(1);
    customRuns.finish(1, { code: 2, stopped: false });
    expect(run(1)).toMatchObject({ status: "failed", code: 2 });
    start(2);
    customRuns.finish(2, { code: null, stopped: true });
    expect(run(2).status).toBe("stopped");
    start(3);
    customRuns.print(3, "partial");
    customRuns.finish(3, { code: null, stopped: false, error: "Couldn't find deploy.sh on this computer." });
    expect(run(3)).toMatchObject({ status: "failed", output: "partial\nCouldn't find deploy.sh on this computer." });
  });

  it("ignores what comes for a run it doesn't know", () => {
    start(1);
    customRuns.print(9, "stray");
    customRuns.finish(9, { code: 0, stopped: false });
    expect(customRuns.get().runs).toHaveLength(1);
    expect(run(1).output).toBe("");
  });

  it("keeps the newest runs", () => {
    for (let id = 1; id <= RUNS_KEPT + 5; id++) start(id);
    const ids = customRuns.get().runs.map((one) => one.id);
    expect(ids).toHaveLength(RUNS_KEPT);
    expect(ids[0]).toBe(6);
    expect(ids[ids.length - 1]).toBe(RUNS_KEPT + 5);
  });

  it("clears the runs that finished, not one that's running", () => {
    start(1);
    start(2);
    customRuns.finish(1, { code: 0, stopped: false });
    customRuns.show(2);
    customRuns.clear();
    expect(customRuns.get().runs.map((one) => one.id)).toEqual([2]);
    expect(customRuns.get().shown).toBeNull();
  });

  it("asks for a run to be shown, again each time", () => {
    start(1);
    customRuns.show(1, 10);
    const first = customRuns.get().shown;
    customRuns.show(1, 20);
    expect(first).toEqual({ id: 1, at: 10 });
    expect(customRuns.get().shown).toEqual({ id: 1, at: 20 });
  });

  it("tells whoever listens about each change", () => {
    let changes = 0;
    const stop = customRuns.subscribe(() => changes++);
    start(1);
    customRuns.print(1, "x");
    stop();
    customRuns.print(1, "y");
    expect(changes).toBe(2);
  });
});

describe("a run's output", () => {
  it("keeps its end, from the start of a line, when there's a lot", () => {
    expect(trimOutput("short")).toBe("short");
    const lines = Array.from({ length: 10 }, (_, index) => `line ${index}`).join("\n");
    expect(trimOutput(lines, 20)).toBe("…\nline 8\nline 9");
    const big = "x".repeat(OUTPUT_LIMIT + 10);
    expect(trimOutput(big).length).toBe(OUTPUT_LIMIT + 2);
  });

  it("stays under the limit however much is printed", () => {
    start(1);
    const chunk = `${"y".repeat(999)}\n`;
    for (let index = 0; index < 250; index++) customRuns.print(1, chunk);
    expect(run(1).output.length).toBeLessThanOrEqual(OUTPUT_LIMIT + 2);
    expect(run(1).output.startsWith("…\n")).toBe(true);
    expect(run(1).output.endsWith(chunk)).toBe(true);
  });

  it("gives the line that says why a run failed: the last about an error, or the last", () => {
    expect(whyItFailed("Building…\nerror: staging is locked by sam\n\n")).toBe("error: staging is locked by sam");
    // Not the usage a program prints after its error.
    expect(
      whyItFailed("fatal: ambiguous argument 'no-such-commit': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'\n"),
    ).toBe("fatal: ambiguous argument 'no-such-commit': unknown revision or path not in the working tree.");
    expect(whyItFailed("progress 10%\rprogress 90%\r")).toBe("progress 90%");
    expect(whyItFailed("  \n")).toBeNull();
    expect(whyItFailed("z".repeat(300))).toHaveLength(120);
  });
});
