// Reads from GitHub's API, asking again when GitHub has a temporary error: it answers 500 or
// more (a 503, say), doesn't answer at all, or says there were too many requests. Any other
// answer is final. Used by the Website workflow's scripts (badges.mjs and pages-on.mjs), for
// the version of a beta or a release (next-version.mjs), and by retry-mac-beta.mjs.
//
// Too many requests is a 429, or a 403 like the one for something the token may not read: only
// the headers and the message tell them apart. GitHub allows a workflow's token 1,000 requests
// an hour, and 100 at the same time, so ask for one thing after another, not all at once.
// https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api

/** How long to wait before asking again, in seconds: up to six tries, over about two minutes. */
export const WAITS = [1, 4, 15, 30, 60];
/** How long to wait after too many requests when GitHub doesn't say, in seconds: it asks for a minute at least. */
export const TOO_MANY_WAIT = 60;
/** The longest to wait for one answer in all, in seconds: the jobs that ask are stopped after 10 minutes. */
export const LONGEST = 300;
/** How long GitHub has to answer, in seconds. */
const ANSWER_WITHIN = 30;

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** GitHub's answer when it isn't the one asked for, with its status and what GitHub says about it. */
export class GitHubError extends Error {
  constructor(status, path, message) {
    super(`GitHub answered ${status} for ${path}${message ? ` (${message})` : ""}`);
    this.status = status;
  }
}

/** The message in GitHub's answer to a request that failed, if it has one. */
async function messageOf(response) {
  try {
    return (await response.json()).message;
  } catch {
    return undefined;
  }
}

/** How many seconds GitHub wants to be left alone after too many requests, or undefined when it's another error. */
function tooMany({ status, headers }, message) {
  if (status !== 403 && status !== 429) return undefined;
  const after = Number(headers.get("retry-after"));
  if (after > 0) return after;
  // The hour's requests are used up: there are more from this time on (in seconds since 1970).
  const reset = Number(headers.get("x-ratelimit-reset"));
  if (headers.get("x-ratelimit-remaining") === "0" && reset > 0) return Math.max(1, Math.ceil(reset - Date.now() / 1000) + 1);
  return status === 429 || /rate limit/i.test(message) ? TOO_MANY_WAIT : undefined;
}

/** Asks once: what to give back, or the error, whether it's temporary, and the shortest wait GitHub asks for. */
async function ask(url, path, token) {
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(ANSWER_WITHIN * 1000),
    });
    if (response.ok) return { answer: await response.json() };
    const message = await messageOf(response);
    const atLeast = tooMany(response, message);
    return { error: new GitHubError(response.status, path, message), temporary: response.status >= 500 || atLeast !== undefined, atLeast };
  } catch (error) {
    // No connection, no answer in time, or an answer cut off halfway.
    const why = error.cause?.code ?? error.cause?.message ?? error.message;
    return { error: new Error(`GitHub didn't answer for ${path} (${why})`), temporary: true };
  }
}

/**
 * What GitHub's API has at `path` (like /repos/o/r/releases), as JSON. Each time it asks again
 * is said on stderr, as next-version.mjs's output is the version. Throws a GitHubError for an
 * answer that's an error, once it's final, has come at every try, or would take longer than
 * LONGEST to wait out.
 */
export async function getFromGitHub(path, { token, api = process.env.GITHUB_API_URL ?? "https://api.github.com", wait = sleep }) {
  let waited = 0;
  for (const usual of [...WAITS, undefined]) {
    const { answer, error, temporary, atLeast = 0 } = await ask(`${api}${path}`, path, token);
    if (!error) return answer;
    if (!temporary || usual === undefined) throw error;
    const seconds = Math.max(usual, atLeast);
    if (waited + seconds > LONGEST) {
      console.error(`GitHub can be asked again in ${seconds} s, which is too long to wait.`);
      throw error;
    }
    console.error(`${error.message}: asking again in ${seconds} s.`);
    await wait(seconds);
    waited += seconds;
  }
}
