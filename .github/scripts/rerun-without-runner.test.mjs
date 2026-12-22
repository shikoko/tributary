import { describe, expect, it } from "vitest";
import { decide, MAX_ATTEMPTS } from "./rerun-without-runner.mjs";

const NOT_ACQUIRED = "The job was not acquired by Runner of type hosted even after multiple attempts";
const CAPACITY = "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.";
const SUPERSEDED = "Canceling since a higher priority waiting request for checks-483 exists";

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

  it("when All checks is the only job that failed", () => {
    const result = decide({ run, jobs: [...passed, job(14, "All checks", "failure")], messages: {}, newest: run });
    expect(result).toEqual({ rerun: false, why: "No job was left without a runner." });
  });
});
