// Reads from GitHub's API, asking again when GitHub has a temporary error: it answers 500 or
// more (a 503, say) or 429, or doesn't answer at all. Any other answer is final. Used by the
// Website workflow's scripts (badges.mjs and pages-on.mjs), and for the version of a beta or a
// release (next-version.mjs).

/** How long to wait before asking again, in seconds: up to six tries, over about two minutes. */
export const WAITS = [1, 4, 15, 30, 60];
/** How long GitHub has to answer, in seconds. */
const ANSWER_WITHIN = 30;

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** GitHub's answer when it isn't the one asked for, with its status. */
export class GitHubError extends Error {
  constructor(status, path) {
    super(`GitHub answered ${status} for ${path}`);
    this.status = status;
  }
}

/** Asks once: what to give back, or the error and whether it's temporary. */
async function ask(url, path, token) {
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(ANSWER_WITHIN * 1000),
    });
    if (response.ok) return { answer: await response.json() };
    return { error: new GitHubError(response.status, path), temporary: response.status >= 500 || response.status === 429 };
  } catch (error) {
    // No connection, no answer in time, or an answer cut off halfway.
    const why = error.cause?.code ?? error.cause?.message ?? error.message;
    return { error: new Error(`GitHub didn't answer for ${path} (${why})`), temporary: true };
  }
}

/**
 * What GitHub's API has at `path` (like /repos/o/r/releases), as JSON. Each time it asks again
 * is said on stderr, as next-version.mjs's output is the version. Throws a GitHubError for an
 * answer that's an error, once it's final or has come at every try.
 */
export async function getFromGitHub(path, { token, api = process.env.GITHUB_API_URL ?? "https://api.github.com", wait = sleep }) {
  for (const seconds of [...WAITS, undefined]) {
    const { answer, error, temporary } = await ask(`${api}${path}`, path, token);
    if (!error) return answer;
    if (!temporary || seconds === undefined) throw error;
    console.error(`${error.message}: asking again in ${seconds} s.`);
    await wait(seconds);
  }
}
