// github-api.mjs, asking a stand-in for GitHub's API that has the errors GitHub has.
import { createServer } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFromGitHub, GitHubError, LONGEST, TOO_MANY_WAIT, WAITS } from "./github-api.mjs";

let server;
let api;
let requests;
/** How the stand-in answers each request in turn, the last one again for any after it. */
let answers;
let waits;

const json = (value) => (response) => response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(value));
const status = (code) => (response) => response.writeHead(code).end("<html>Unicorn!</html>");
/** An error as GitHub's API says it: a message, and headers for the limits on requests. */
const refusal = (code, message, headers = {}) => (response) =>
  response.writeHead(code, { "Content-Type": "application/json", ...headers }).end(JSON.stringify({ message }));
const hangUp = (response) => response.destroy();
const cutOff = (response) => {
  response.writeHead(200, { "Content-Type": "application/json", "Content-Length": "100" });
  response.write('{"half":', () => response.destroy());
};

const get = (path) => getFromGitHub(path, { token: "token", api, wait: async (seconds) => void waits.push(seconds) });

beforeEach(async () => {
  requests = [];
  waits = [];
  server = createServer((request, response) => {
    requests.push({ url: request.url, auth: request.headers.authorization });
    answers[Math.min(requests.length, answers.length) - 1](response);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  api = `http://127.0.0.1:${server.address().port}`;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise((resolve) => server.close(resolve));
});

describe("an answer", () => {
  it("is given back as it is, asked for once, with the token", async () => {
    answers = [json({ stars: 3 })];
    expect(await get("/repos/o/r?page=1")).toEqual({ stars: 3 });
    expect(requests).toEqual([{ url: "/repos/o/r?page=1", auth: "Bearer token" }]);
    expect(waits).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("a temporary error", () => {
  it.each([500, 502, 503, 504])("%i is asked again", async (code) => {
    answers = [status(code), json("fine")];
    expect(await get("/repos/o/r")).toBe("fine");
    expect(requests).toHaveLength(2);
    expect(console.error).toHaveBeenCalledWith(`GitHub answered ${code} for /repos/o/r: asking again in 1 s.`);
  });

  it.each([
    ["no answer", hangUp],
    ["an answer cut off halfway", cutOff],
  ])("%s is asked again", async (_, answer) => {
    answers = [answer, json("fine")];
    expect(await get("/repos/o/r")).toBe("fine");
    expect(requests).toHaveLength(2);
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/^GitHub didn't answer for \/repos\/o\/r \(.+\): asking again in 1 s\.$/));
  });

  it("is waited for longer each time", async () => {
    answers = [status(503), hangUp, status(502), json("fine")];
    expect(await get("/repos/o/r")).toBe("fine");
    expect(waits).toEqual(WAITS.slice(0, 3));
    expect(WAITS).toEqual([...WAITS].sort((a, b) => a - b));
  });

  it("is given up on after the last try", async () => {
    answers = [status(503)];
    await expect(get("/repos/o/r")).rejects.toMatchObject({ message: "GitHub answered 503 for /repos/o/r", status: 503 });
    expect(requests).toHaveLength(WAITS.length + 1);
    expect(waits).toEqual(WAITS);
  });

  it("is given up on when GitHub never answers", async () => {
    answers = [hangUp];
    await expect(get("/repos/o/r")).rejects.toThrow("GitHub didn't answer for /repos/o/r");
    expect(requests).toHaveLength(WAITS.length + 1);
  });
});

describe("too many requests", () => {
  const SECONDARY = "You have exceeded a secondary rate limit.";
  const PRIMARY = "API rate limit exceeded for installation.";

  it.each([
    ["a 403 that says so", refusal(403, SECONDARY)],
    ["a 403 that says so, with requests left this hour", refusal(403, SECONDARY, { "x-ratelimit-remaining": "900", "x-ratelimit-reset": "9999999999" })],
    ["a 429", refusal(429, SECONDARY)],
    ["a 429 without a message", status(429)],
  ])("%s is asked again after a minute", async (_, answer) => {
    answers = [answer, json("fine")];
    expect(await get("/repos/o/r")).toBe("fine");
    expect(requests).toHaveLength(2);
    expect(waits).toEqual([TOO_MANY_WAIT]);
  });

  it.each([403, 429])("a %i is asked again after as long as GitHub says", async (code) => {
    answers = [refusal(code, SECONDARY, { "retry-after": "90" }), json("fine")];
    expect(await get("/repos/o/r")).toBe("fine");
    expect(waits).toEqual([90]);
    expect(console.error).toHaveBeenCalledWith(`GitHub answered ${code} for /repos/o/r (${SECONDARY}): asking again in 90 s.`);
  });

  it("is asked again no sooner than after any other error", async () => {
    answers = [status(503), status(503), refusal(403, SECONDARY, { "retry-after": "2" }), json("fine")];
    expect(await get("/repos/o/r")).toBe("fine");
    expect(waits).toEqual(WAITS.slice(0, 3));
  });

  it("is asked again once the hour's requests are back", async () => {
    const reset = Math.floor(Date.now() / 1000) + 120;
    answers = [refusal(403, PRIMARY, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) }), json("fine")];
    expect(await get("/repos/o/r")).toBe("fine");
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(110);
    expect(waits[0]).toBeLessThanOrEqual(122);
  });

  it("is given up on when the hour's requests are back too late", async () => {
    const reset = Math.floor(Date.now() / 1000) + 3000;
    answers = [refusal(403, PRIMARY, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) }), json("too late")];
    await expect(get("/repos/o/r")).rejects.toMatchObject({ status: 403, message: `GitHub answered 403 for /repos/o/r (${PRIMARY})` });
    expect(requests).toHaveLength(1);
    expect(waits).toEqual([]);
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/^GitHub can be asked again in \d+ s, which is too long to wait\.$/));
  });

  it("is given up on before the jobs that ask are stopped", async () => {
    answers = [refusal(403, SECONDARY, { "retry-after": "100" })];
    await expect(get("/repos/o/r")).rejects.toMatchObject({ status: 403 });
    expect(waits).toEqual([100, 100, 100]);
    expect(waits.reduce((sum, seconds) => sum + seconds)).toBeLessThanOrEqual(LONGEST);
  });
});

describe("any other error", () => {
  it.each([401, 403, 404, 422])("%i is final", async (code) => {
    answers = [status(code), json("too late")];
    const error = await get("/repos/o/r").catch((thrown) => thrown);
    expect(error).toBeInstanceOf(GitHubError);
    expect(error).toMatchObject({ message: `GitHub answered ${code} for /repos/o/r`, status: code });
    expect(requests).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it("is final when it's a 403 for something the token may not read, and says why", async () => {
    const why = "Resource not accessible by integration";
    answers = [refusal(403, why, { "x-ratelimit-remaining": "900", "x-ratelimit-reset": "9999999999" }), json("too late")];
    await expect(get("/repos/o/r")).rejects.toMatchObject({ status: 403, message: `GitHub answered 403 for /repos/o/r (${why})` });
    expect(requests).toHaveLength(1);
  });

  it("is final after a temporary one too", async () => {
    answers = [status(503), status(404), json("too late")];
    await expect(get("/repos/o/r")).rejects.toMatchObject({ status: 404 });
    expect(requests).toHaveLength(2);
  });
});
