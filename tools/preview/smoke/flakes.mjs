// Counts the smoke test's steps that failed or were flaky in recent runs of Checks, worst
// first, from the annotations run.mjs leaves on GitHub (results.mjs), so the steps that fail
// most get fixed first:
//
//   node tools/preview/smoke/flakes.mjs [--runs 50] [--branch develop]
//
// It reads GitHub's API with the gh command, so gh has to be signed in. Without --branch,
// pull requests' runs count too. Every attempt of a run counts, re-runs included.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FAILED_TITLE, FLAKY_TITLE } from "./results.mjs";

/**
 * Each step's count of failures and flakes, worst first (failures, then flakes, then name).
 *
 * @param annotations GitHub's annotations of the smoke test's jobs: { title, message }
 */
export function tally(annotations) {
  const steps = new Map();
  for (const { title, message } of annotations) {
    const kind = title?.startsWith(FAILED_TITLE) ? "failed" : title?.startsWith(FLAKY_TITLE) ? "flaky" : null;
    if (!kind) continue;
    const browser = /\(([^)]+)\)$/.exec(title)?.[1] ?? "?";
    const step = steps.get(message) ?? { step: message, failed: 0, flaky: 0, browsers: new Set() };
    step[kind] += 1;
    step.browsers.add(browser);
    steps.set(message, step);
  }
  return [...steps.values()]
    .map((step) => ({ ...step, browsers: [...step.browsers].sort() }))
    .sort((a, b) => b.failed - a.failed || b.flaky - a.flaky || (a.step < b.step ? -1 : 1));
}

function api(path) {
  return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
  const repo = process.env.GITHUB_REPOSITORY ?? "shikoko/tributary";
  const count = Number(option("--runs") ?? 50);
  const branch = option("--branch");
  const runs = [];
  for (let page = 1; runs.length < count; page++) {
    const query = new URLSearchParams({ per_page: "100", page: String(page), status: "completed", ...(branch ? { branch } : {}) });
    const { workflow_runs } = api(`repos/${repo}/actions/workflows/checks.yml/runs?${query}`);
    if (!workflow_runs.length) break;
    runs.push(...workflow_runs);
  }
  const annotations = [];
  for (const run of runs.slice(0, count)) {
    const { jobs } = api(`repos/${repo}/actions/runs/${run.id}/jobs?filter=all&per_page=100`);
    for (const job of jobs.filter((job) => job.name.startsWith("Smoke test"))) {
      annotations.push(...api(`repos/${repo}/check-runs/${job.id}/annotations?per_page=100`));
    }
  }
  const rows = tally(annotations);
  console.log(`Smoke steps that failed or were flaky in the last ${Math.min(count, runs.length)} runs of Checks${branch ? ` on ${branch}` : ""}:`);
  if (!rows.length) console.log("  none");
  for (const { step, failed, flaky, browsers } of rows) console.log(`  ${String(failed).padStart(3)} failed ${String(flaky).padStart(3)} flaky  ${step}  [${browsers.join(", ")}]`);
}
