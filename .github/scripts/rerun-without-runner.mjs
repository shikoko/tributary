// Runs again the jobs of a finished run that GitHub cancelled because no runner took them, or
// because the machine they ran on froze:
//
//     node .github/scripts/rerun-without-runner.mjs <run id> [--dry-run]
//
// When GitHub has no free machine of a kind (mostly its macOS arm64 ones, in the afternoons
// and evenings UTC), a job waits about 15 minutes and is then cancelled before any of its
// steps, with "The job was not acquired by Runner of type hosted even after multiple
// attempts". And the WSL tests' machine now and then stops answering, until the job's time
// limit ends it. Nothing was wrong with the change, so the run's failed jobs are re-run, which
// waits for a machine again. Nothing is re-run when any other job failed (a re-run wouldn't
// make that one pass), when a newer run of the same branch has replaced it, or after
// MAX_ATTEMPTS. Checks' All checks job fails whenever another job does, so it doesn't count
// as one that failed by itself; re-running the failed jobs runs it again too. With --dry-run
// it only says what it would do. Used by rerun-without-runner.yml; tested by
// rerun-without-runner.test.mjs.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** What GitHub says about a job that never got a runner. */
export const NO_RUNNER = "was not acquired by Runner";
/** The job whose machine can freeze, which only its time limit ends (see checks.yml). */
export const CAN_FREEZE = "WSL tests (Windows)";
/** What GitHub says about a job that its time limit ended. */
export const OUT_OF_TIME = "exceeded the maximum execution time";
/** The first run and up to three re-runs: about an hour of waiting for a machine. */
export const MAX_ATTEMPTS = 4;
/** Checks' last job, which only says whether all the others passed. */
export const ALL_CHECKS = "All checks";

const UNFINISHED = new Set(["failure", "cancelled", "timed_out", "startup_failure"]);

/**
 * Whether to re-run a run's failed jobs, and why.
 *
 * @param run the run (GitHub's workflow run: id, run_attempt, head_branch, event)
 * @param jobs the jobs of its latest attempt (id, name, conclusion)
 * @param messages each job's annotation messages, by job id
 * @param newest the newest run of the same workflow, branch and event, when a newer run
 *   replaces an older one (re-running the older would cancel the newer); null when not
 */
export function decide({ run, jobs, messages, newest }) {
  const unfinished = jobs.filter((job) => UNFINISHED.has(job.conclusion) && job.name !== ALL_CHECKS);
  const says = (job, text) => (messages[job.id] ?? []).some((message) => message.includes(text));
  const noRunner = unfinished.filter((job) => says(job, NO_RUNNER));
  const frozen = unfinished.filter((job) => job.name === CAN_FREEZE && says(job, OUT_OF_TIME));
  const again = [...noRunner, ...frozen];
  const names = (list) => list.map((job) => job.name).join(", ");
  if (!again.length) return { rerun: false, why: "No job was left without a runner." };
  const what = [noRunner.length && `${names(noRunner)} got no runner`, frozen.length && `${names(frozen)} ran out of time`].filter(Boolean).join(" and ");
  if (again.length < unfinished.length) {
    const others = unfinished.filter((job) => !again.includes(job));
    return { rerun: false, why: `${what}, but ${names(others)} didn't pass either: left as it is.` };
  }
  if (newest && newest.id !== run.id) {
    return { rerun: false, why: `${what}, but a newer run of ${run.head_branch} (${newest.id}) has replaced this one.` };
  }
  if (run.run_attempt >= MAX_ATTEMPTS) {
    return { rerun: false, why: `${what} after ${run.run_attempt} tries: left for re-running by hand.` };
  }
  return { rerun: true, why: `${what}: running ${again.length === 1 ? "it" : "them"} again (try ${run.run_attempt + 1} of ${MAX_ATTEMPTS}).` };
}

function api(path, ...options) {
  const out = execFileSync("gh", ["api", ...options, path], { encoding: "utf8" });
  return out.trim() ? JSON.parse(out) : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [id, flag] = process.argv.slice(2);
  const dryRun = flag === "--dry-run";
  const repo = process.env.GITHUB_REPOSITORY ?? "shikoko/tributary";
  const run = api(`repos/${repo}/actions/runs/${id}`);
  const { jobs } = api(`repos/${repo}/actions/runs/${id}/attempts/${run.run_attempt}/jobs?per_page=100`);
  const messages = {};
  for (const job of jobs) {
    // A job that started has its runner; only one that never did can have been left without.
    if (UNFINISHED.has(job.conclusion) && (!job.runner_id || job.name === CAN_FREEZE)) {
      messages[job.id] = api(`repos/${repo}/check-runs/${job.id}/annotations`).map((annotation) => annotation.message);
    }
  }
  // A pull request's newer push replaces its run, and so does a newer build of a branch, and
  // re-running the older would cancel the newer (their concurrency groups). On develop, where
  // each merge's build has its own run, it would take the newer one's place in the wait for a
  // Mac: retry-mac-beta.mjs sees to the newest beta once none is going. Checks on a merge
  // into develop is the exception: each merge's run is its own, and is re-run however many
  // merges came after, as the next may not run the same jobs (a merge of only documentation
  // runs none). For a pull request, the newest run is the one from the same repository, as a
  // fork's branch can have the same name as one here.
  let newest = null;
  if (!(run.path === ".github/workflows/checks.yml" && run.event === "push")) {
    const query = new URLSearchParams({ branch: run.head_branch, event: run.event, per_page: "20" });
    const { workflow_runs } = api(`repos/${repo}/actions/workflows/${run.workflow_id}/runs?${query}`);
    newest = workflow_runs.find((other) => other.head_repository?.full_name === run.head_repository?.full_name) ?? null;
  }
  const { rerun, why } = decide({ run, jobs, messages, newest });
  console.log(why);
  if (rerun && !dryRun) {
    api(`repos/${repo}/actions/runs/${id}/rerun-failed-jobs`, "-X", "POST", "--silent");
    console.log(`::notice::${why}`);
  }
}
