// Removes the pictures of issues closed more than KEEP_DAYS days ago from a checkout of the
// issue-replies branch, where each issue's pictures are in a folder named for it (123/):
//
//     node .github/scripts/issue-reply-pictures.mjs <checkout of issue-replies> [--dry-run]
//
// Replies link to their pictures by commit (raw/<sha>/123/<name>.png), and a commit keeps
// its files after they're gone from the branch, so those links keep working. A folder that a
// link names by branch instead (raw/issue-replies/…) is kept, with a warning, as removing it
// would break that link. With --dry-run it only says what it would do. Used by
// issue-reply-pictures.yml; tested by issue-reply-pictures.test.mjs.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** How long after its issue closes a folder is kept: in case the issue opens again. */
export const KEEP_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;

/**
 * The links in `text` to files in issue `number`'s folder, in `repository` (owner/name), with
 * the branch or commit each names. The older pictures on develop (docs/issue-replies/123/)
 * count too.
 */
export function pictureLinks(text, number, repository) {
  const repo = repository.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`https://(?:github\\.com/${repo}/(?:raw|blob)|raw\\.githubusercontent\\.com/${repo})/([^/\\s)"'<>]+)/(?:docs/issue-replies/)?${number}/[^\\s)"'<>]+`, "g");
  return [...(text ?? "").matchAll(pattern)].map(([url, ref]) => ({ url, ref }));
}

/** Whether `ref` is a commit (its full hash), which keeps its files once they're removed. */
export function isCommit(ref) {
  return /^[0-9a-f]{40}$/.test(ref);
}

/**
 * Whether to remove issue `number`'s folder, and why.
 *
 * @param issue GitHub's issue (state, closed_at), or null when there's no issue by that number
 * @param texts the issue's description and its comments' bodies
 * @param now the time now, in milliseconds
 */
export function decide({ number, issue, texts, repository, now }) {
  if (!issue) return { remove: false, why: `#${number} isn't an issue here: its folder is left as it is.` };
  if (issue.state !== "closed") return { remove: false, why: `#${number} is open.` };
  const days = Math.floor((now - Date.parse(issue.closed_at)) / DAY);
  if (days < KEEP_DAYS) return { remove: false, why: `#${number} closed ${days} day${days === 1 ? "" : "s"} ago: kept until it's ${KEEP_DAYS}.` };
  const loose = texts.flatMap((text) => pictureLinks(text, number, repository)).filter(({ ref }) => !isCommit(ref));
  if (loose.length > 0) {
    const refs = [...new Set(loose.map(({ ref }) => ref))].join(", ");
    return { remove: false, warn: true, why: `#${number} links to its pictures by ${refs}, not by a commit: kept, as removing them would break ${loose.length === 1 ? "that link" : "those links"}.` };
  }
  return { remove: true, why: `#${number} closed ${days} days ago: its pictures are removed (links to them name a commit, and keep working).` };
}

function api(path) {
  return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
}

/** The issue by `number`, or null when there's none (or it's a pull request). */
function issueOrNull(repository, number) {
  try {
    const issue = api(`repos/${repository}/issues/${number}`);
    return issue.pull_request ? null : issue;
  } catch {
    return null;
  }
}

/** The issue's description and every comment's body. */
function texts(repository, issue) {
  const all = [issue.body ?? ""];
  for (let page = 1; ; page++) {
    const comments = api(`repos/${repository}/issues/${issue.number}/comments?per_page=100&page=${page}`);
    all.push(...comments.map((comment) => comment.body ?? ""));
    if (comments.length < 100) return all;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, flag] = process.argv.slice(2);
  const dryRun = flag === "--dry-run";
  const repository = process.env.GITHUB_REPOSITORY ?? "shikoko/tributary";
  const git = (...args) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8" });
  const numbers = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name))
    .map((entry) => Number(entry.name))
    .sort((a, b) => a - b);
  const removed = [];
  for (const number of numbers) {
    const issue = issueOrNull(repository, number);
    const { remove, warn, why } = decide({ number, issue, texts: issue ? texts(repository, issue) : [], repository, now: Date.now() });
    console.log(warn ? `::warning::${why}` : why);
    if (remove && !dryRun) git("rm", "-r", "-q", String(number));
    if (remove) removed.push(number);
  }
  if (removed.length === 0) {
    console.log("Nothing to remove.");
  } else if (!dryRun) {
    const list = removed.map((number) => `#${number}`).join(", ");
    git("commit", "-q", "-m", `Remove the pictures of ${list}, closed over ${KEEP_DAYS} days ago`);
    git("push", "-q", "origin", "HEAD");
    console.log(`Removed the pictures of ${list}.`);
  }
}
