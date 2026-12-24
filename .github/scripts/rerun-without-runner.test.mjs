import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CAN_FREEZE, decide, MAX_ATTEMPTS } from "./rerun-without-runner.mjs";

const NOT_ACQUIRED = "The job was not acquired by Runner of type hosted even after multiple attempts";
const CAPACITY = "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.";
const SUPERSEDED = "Canceling since a higher priority waiting request for checks-483 exists";

const OUT_OF_TIME = "The job has exceeded the maximum execution time of 15m0s";

const run = { id: 1, run_attempt: 1, head_branch: "fix/something", event: "pull_request" };
const job = (id, name, conclusion) => ({ id, name, conclusion });
const webkit = job(11, "Smoke test (WebKit)", "cancelled");
const passed = [job(10, "What changed", "success"), job(12, "Smoke test", "success"), job(13, "Rust (macOS)", "skipped")];

describe("a job that got no runner", () => {
  it("is run again", () => {
    const result = decide({ run, jobs: [...passed, webkit], messages: { 11: [NOT_ACQUIRED, CAPACITY] }, newest: run });
    expect(result.rerun).toBe(true);
    expect(result.why).toBe("Smoke test (WebKit) got no runner: running it again (try 2 of 4).");
  });

  it("is run again with others like it, in a build that showed failure", () => {
    const mac = job(21, "macOS", "failure");
    const result = decide({ run: { ...run, run_attempt: 2 }, jobs: [mac, { ...webkit, id: 22 }], messages: { 21: [NOT_ACQUIRED], 22: [NOT_ACQUIRED] }, newest: null });
    expect(result).toEqual({ rerun: true, why: "macOS, Smoke test (WebKit) got no runner: running them again (try 3 of 4)." });
  });

  it("is run again when All checks failed because of it", () => {
    const result = decide({ run, jobs: [...passed, webkit, job(14, "All checks", "failure")], messages: { 11: [NOT_ACQUIRED] }, newest: run });
    expect(result).toEqual({ rerun: true, why: "Smoke test (WebKit) got no runner: running it again (try 2 of 4)." });
  });

  it("is run again when the beta came out without it", () => {
    const jobs = [job(20, "Beta (Windows and Linux)", "success"), job(21, "macOS", "cancelled"), job(22, "Beta (macOS)", "skipped"), job(23, "release", "skipped")];
    const result = decide({ run: { ...run, head_branch: "develop", event: "push" }, jobs, messages: { 21: [NOT_ACQUIRED] }, newest: run });
    expect(result).toEqual({ rerun: true, why: "macOS got no runner: running it again (try 2 of 4)." });
  });

  it("isn't, after the last try", () => {
    const result = decide({ run: { ...run, run_attempt: MAX_ATTEMPTS }, jobs: [webkit], messages: { 11: [NOT_ACQUIRED] }, newest: null });
    expect(result.rerun).toBe(false);
    expect(result.why).toContain("after 4 tries");
  });

  it("isn't, once a newer run has replaced its run", () => {
    const result = decide({ run, jobs: [webkit], messages: { 11: [NOT_ACQUIRED] }, newest: { id: 2 } });
    expect(result.rerun).toBe(false);
    expect(result.why).toContain("a newer run of fix/something (2)");
  });

  it("isn't, when another job failed", () => {
    const result = decide({ run, jobs: [webkit, job(12, "Smoke test", "failure")], messages: { 11: [NOT_ACQUIRED] }, newest: run });
    expect(result).toEqual({ rerun: false, why: "Smoke test (WebKit) got no runner, but Smoke test didn't pass either: left as it is." });
  });
});

describe("the WSL tests, when their machine froze", () => {
  const wsl = job(15, "WSL tests (Windows)", "cancelled");
  const allChecks = job(14, "All checks", "failure");

  it("are run again", () => {
    const result = decide({ run, jobs: [...passed, wsl, allChecks], messages: { 15: [OUT_OF_TIME] }, newest: run });
    expect(result).toEqual({ rerun: true, why: "WSL tests (Windows) ran out of time: running it again (try 2 of 4)." });
  });

  it("are run again with a job that got no runner", () => {
    const result = decide({ run, jobs: [...passed, webkit, wsl, allChecks], messages: { 11: [NOT_ACQUIRED, CAPACITY], 15: [OUT_OF_TIME] }, newest: run });
    expect(result).toEqual({ rerun: true, why: "Smoke test (WebKit) got no runner and WSL tests (Windows) ran out of time: running them again (try 2 of 4)." });
  });

  it("aren't, after the last try", () => {
    const result = decide({ run: { ...run, run_attempt: MAX_ATTEMPTS }, jobs: [wsl], messages: { 15: [OUT_OF_TIME] }, newest: null });
    expect(result.rerun).toBe(false);
    expect(result.why).toContain("after 4 tries");
  });

  it("aren't, when a test of theirs failed", () => {
    expect(decide({ run, jobs: [{ ...wsl, conclusion: "failure" }], messages: { 15: ["Process completed with exit code 101."] }, newest: run }).rerun).toBe(false);
  });

  it("go by the name the job has in Checks", () => {
    expect(readFileSync(new URL("../workflows/checks.yml", import.meta.url), "utf8")).toContain(`\n    name: ${CAN_FREEZE}\n`);
  });
});

describe("nothing is run again", () => {
  it("when every job passed or was skipped", () => {
    expect(decide({ run, jobs: passed, messages: {}, newest: run }).rerun).toBe(false);
  });

  it("when a newer push cancelled the run, even while it waited for a Mac", () => {
    const result = decide({ run, jobs: [webkit], messages: { 11: [SUPERSEDED, CAPACITY] }, newest: run });
    expect(result).toEqual({ rerun: false, why: "No job was left without a runner." });
  });

  it("when jobs failed with a runner", () => {
    expect(decide({ run, jobs: [job(12, "Smoke test", "failure")], messages: {}, newest: run }).rerun).toBe(false);
  });

  it("when a job other than the WSL tests ran out of time", () => {
    expect(decide({ run, jobs: [job(16, "Rust (Windows)", "cancelled")], messages: { 16: [OUT_OF_TIME] }, newest: run }).rerun).toBe(false);
  });

  it("when All checks is the only job that failed", () => {
    const result = decide({ run, jobs: [...passed, job(14, "All checks", "failure")], messages: {}, newest: run });
    expect(result).toEqual({ rerun: false, why: "No job was left without a runner." });
  });
});
