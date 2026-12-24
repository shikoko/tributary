// Checks that no file of code is longer than LIMIT lines:
//
//     node .github/scripts/file-lengths.mjs [--update]
//
// Code here is Rust, TypeScript, JavaScript, CSS, HTML, Python, shell, YAML and TOML. Files a
// tool writes (src/api/generated.ts, Tauri's schemas), lock files, translations, JSON data and
// Markdown don't count. The files that were already longer when the limit came in are listed
// in long-files.json with their length: each may only get shorter, and comes off the list once
// it's within the limit. With --update, the list is brought down to the files' lengths now
// (never up, and nothing is added). Run by Checks' What changed job; tested by
// file-lengths.test.mjs.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The most lines a file may have. Aim for under 300. */
export const LIMIT = 500;
/** What counts as code. */
const CODE = /\.(rs|ts|tsx|js|mjs|cjs|css|html|py|sh|ya?ml|toml)$/;
/** Written by a tool, not by hand: their own length doesn't matter. */
const GENERATED = ["src/api/generated.ts", "site/js/app-themes.js", "src-tauri/gen/", "src-tauri/setup/gen/"];

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const LIST = join(here, "long-files.json");

/** Whether `path` (from the repository's root, with forward slashes) is held to the limit. */
export function counted(path) {
  return CODE.test(path) && !GENERATED.some((generated) => (generated.endsWith("/") ? path.startsWith(generated) : path === generated));
}

/** How many lines `text` has, as an editor numbers them (a last line break starts no line). */
export function lineCount(text) {
  if (text === "") return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

/**
 * What's wrong, given each counted file's length and the list of long files, and the list
 * brought down to the files' lengths now.
 *
 * @param lengths each counted file's length, by path
 * @param listed long-files.json: the length each long file may have, by path
 */
export function check(lengths, listed) {
  const problems = [];
  const updated = {};
  for (const [path, lines] of Object.entries(lengths)) {
    const allowed = listed[path];
    if (allowed === undefined) {
      if (lines > LIMIT) problems.push(`${path} has ${lines} lines, more than ${LIMIT}: split it into smaller files.`);
    } else if (lines > allowed) {
      problems.push(`${path} has ${lines} lines, more than the ${allowed} it had: make it shorter, not longer (split it).`);
      updated[path] = allowed;
    } else if (lines <= LIMIT) {
      problems.push(`${path} has ${lines} lines now, within ${LIMIT}: take it off long-files.json (--update does).`);
    } else if (lines < allowed) {
      problems.push(`${path} has ${lines} lines now, fewer than the ${allowed} in long-files.json: lower its number (--update does).`);
      updated[path] = lines;
    } else {
      updated[path] = allowed;
    }
  }
  for (const path of Object.keys(listed)) {
    if (!(path in lengths)) problems.push(`${path} is in long-files.json, but isn't in the repository: take it off (--update does).`);
  }
  return { problems, updated: Object.fromEntries(Object.entries(updated).sort(([a], [b]) => (a < b ? -1 : 1))) };
}

/** The length of each counted file git tracks, by path. */
function repositoryLengths() {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
  const lengths = {};
  for (const path of files.filter(counted)) {
    try {
      lengths[path] = lineCount(readFileSync(join(root, path), "utf8"));
    } catch {
      // Deleted but not yet staged: not there to count.
    }
  }
  return lengths;
}

/** What's wrong in the repository as it is, and the list brought down to it. */
export function checkRepository() {
  return check(repositoryLengths(), JSON.parse(readFileSync(LIST, "utf8")));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { problems, updated } = checkRepository();
  if (process.argv.includes("--update")) {
    writeFileSync(LIST, `${JSON.stringify(updated, null, 2)}\n`);
    const left = problems.filter((problem) => problem.includes("split"));
    for (const problem of left) console.log(`::error::${problem}`);
    console.log(`long-files.json lists ${Object.keys(updated).length} files.`);
    process.exit(left.length ? 1 : 0);
  }
  for (const problem of problems) console.log(`::error::${problem}`);
  if (problems.length) {
    console.log(`No file may have more than ${LIMIT} lines (see CLAUDE.md, "File length").`);
    process.exit(1);
  }
  console.log(`Every file is within ${LIMIT} lines, or shorter than long-files.json says.`);
}
