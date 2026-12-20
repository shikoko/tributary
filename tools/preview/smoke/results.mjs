// What run.mjs makes of a file's runs: when a file failed and ran again, which run's steps
// are shown, which steps were flaky (failed only the first time), and what the other try
// said about its failures, so the reasons from both tries are printed. Tested by
// results.test.mjs.

/** The lines of a worker's `text` about the steps that failed: each "✗" line and what's under it. */
export function failureLines(text) {
  const lines = text.split("\n");
  const kept = [];
  let under = false;
  for (const line of lines) {
    if (/^ {2}✗ /.test(line)) {
      kept.push(line);
      under = true;
    } else if (under && /^ {4,}\S/.test(line)) {
      kept.push(line);
    } else {
      under = false;
    }
  }
  return kept;
}

/**
 * A file's result from its first run and, when that failed, its second (`again`): the run
 * whose steps are shown (the second, if it passed), its flaky steps, and the other try's
 * failures, indented under a heading.
 */
export function combine(first, again) {
  if (!again) return { ...first, flaky: [], otherTry: [] };
  if (again.failed.length === 0) {
    return { ...again, flaky: first.failed, otherTry: ["  First try:", ...failureLines(first.text).map((line) => `  ${line}`)] };
  }
  return { ...first, flaky: [], otherTry: ["  Second try:", ...failureLines(again.text).map((line) => `  ${line}`)] };
}

/** What GitHub annotations call a smoke step that failed both tries, and one that was flaky. */
export const FAILED_TITLE = "Smoke step failed";
export const FLAKY_TITLE = "Flaky smoke step";

/**
 * GitHub Actions annotations for the file `name`'s result: an error for each step that failed
 * both tries, a warning for each flaky one. They show on the run's summary, and flakes.mjs
 * counts them across runs.
 */
export function annotations(name, { failed, flaky }, browserName) {
  const line = (step) => `${name}: ${step.replace(/\r?\n/g, " ")}`;
  return [
    ...failed.map((step) => `::error title=${FAILED_TITLE} (${browserName})::${line(step)}`),
    ...flaky.map((step) => `::warning title=${FLAKY_TITLE} (${browserName})::${line(step)}`),
  ];
}
