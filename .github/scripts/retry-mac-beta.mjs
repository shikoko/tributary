// Starts the Mac build of the newest beta again, when Macs aren't offered that beta yet:
//
//     node .github/scripts/retry-mac-beta.mjs [--dry-run]
//
// A beta comes out for Windows and Linux without waiting for the Mac's build (build.yml), which
// may find no Mac for hours: GitHub gives up on a job after about 15 minutes, and
// rerun-without-runner.mjs after an hour of those. Run every half hour by retry-mac-beta.yml,
// this re-runs the failed jobs of the Build run that made the beta: the Mac build, and the job
// that adds it to the beta and offers it. Only the newest beta counts, as that's the one Macs
// would be offered.
//
// Nothing is started while a build of develop is going (it may be the Mac's, or bring a newer
// beta), when the Mac build itself failed (it would fail again: it needs a fix), or after
// MAX_ATTEMPTS. With --dry-run it only says what it would do. Needs GH_TOKEN and
// GITHUB_REPOSITORY. Tested by retry-mac-beta.test.mjs.
import { fileURLToPath } from "node:url";
import { getFromGitHub } from "./github-api.mjs";
import { compare } from "./newer.mjs";

/** GitHub re-runs a run 50 times at most: about a day of these, with a few left for by hand. */
export const MAX_ATTEMPTS = 45;
/** The Mac's job in build.yml, by its name. */
export const MAC_JOB = "macOS";
const VERSION = /^v\d+\.\d+\.\d+(-beta\.\d+)?$/;

/** The newest version that's out, of GitHub's releases. */
export function newestVersion(releases) {
  return releases.filter(({ draft, tag_name }) => !draft && VERSION.test(tag_name)).sort((a, b) => compare(b.tag_name, a.tag_name))[0];
}

/**
 * Whether to re-run the failed jobs of the newest version's build, and why.
 *
 * @param version the newest version that's out, like 0.3.0-beta.4
 * @param offered the version Macs are offered, or undefined
 * @param going whether a build of develop is queued or running
 * @param run the Build run that made the version (id, run_attempt), or undefined
 * @param jobs that run's jobs, each as it last went (name, conclusion, runner_id)
 */
export function decide({ version, offered, going, run, jobs }) {
  const no = (why) => ({ rerun: false, why });
  if (!version?.includes("-beta.")) return no("The newest version is a release, which comes out for every system.");
  if (offered && compare(offered, version) >= 0) return no(`Macs are offered ${offered}, the newest version.`);
  const behind = `Macs are offered ${offered ?? "no beta"}, not ${version} yet`;
  if (going) return no(`${behind}, and a build of develop is still going.`);
  if (!run) return no(`${behind}, but its build isn't there any more: they get the next beta.`);
  const mac = jobs.find((job) => job.name === MAC_JOB);
  if (["failure", "timed_out"].includes(mac?.conclusion) && mac.runner_id) {
    return no(`${behind}: its Mac build failed, and needs a fix. They get the next beta.`);
  }
  if (run.run_attempt >= MAX_ATTEMPTS) return no(`${behind}, after ${run.run_attempt} tries: left for re-running by hand, or the next beta.`);
  return { rerun: true, why: `${behind}: running what's left of its build again (try ${run.run_attempt + 1}).` };
}

/** What a repository's `ask` (its API, by path) says about the newest version, for decide(). */
async function look(ask) {
  const newest = newestVersion(await ask("releases?per_page=100"));
  const offered = await ask("contents/beta/latest.json?ref=updates").then(
    ({ content }) => JSON.parse(Buffer.from(content, "base64").toString("utf8")).version,
    (error) => {
      if (error.status === 404) return undefined;
      throw error;
    },
  );
  const { workflow_runs: runs } = await ask("actions/workflows/build.yml/runs?branch=develop&per_page=30");
  const going = runs.some(({ status }) => status !== "completed");
  let run;
  let jobs = [];
  if (newest) {
    const made = await ask(`actions/workflows/build.yml/runs?branch=develop&head_sha=${newest.target_commitish}&per_page=1`);
    run = made.workflow_runs[0];
    if (run) ({ jobs } = await ask(`actions/runs/${run.id}/jobs?per_page=100`));
  }
  return { version: newest?.tag_name.slice(1), offered, going, run, jobs };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { GITHUB_REPOSITORY: repository, GH_TOKEN: token, GITHUB_API_URL: api = "https://api.github.com" } = process.env;
    if (!repository || !token) throw new Error("GITHUB_REPOSITORY and GH_TOKEN are needed");
    const found = await look((path) => getFromGitHub(`/repos/${repository}/${path}`, { token, api }));
    const { rerun, why } = decide(found);
    console.log(`::notice::${why}`);
    if (rerun && !process.argv.includes("--dry-run")) {
      const path = `/repos/${repository}/actions/runs/${found.run.id}/rerun-failed-jobs`;
      const response = await fetch(`${api}${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
      if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}: ${await response.text()}`);
    }
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
