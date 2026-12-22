// github-api.mjs, asking a stand-in for GitHub's API that has the errors GitHub has.
import { createServer } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFromGitHub, GitHubError, WAITS } from "./github-api.mjs";

let server;
let api;
let requests;
/** How the stand-in answers each request in turn, the last one again for any after it. */
let answers;
let waits;

const json = (value) => (response) => response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(value));
const status = (code) => (response) => response.writeHead(code).end("<html>Unicorn!</html>");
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
  it.each([500, 502, 503, 504, 429])("%i is asked again", async (code) => {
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

describe("any other error", () => {
  it.each([401, 403, 404, 422])("%i is final", async (code) => {
    answers = [status(code), json("too late")];
    const error = await get("/repos/o/r").catch((thrown) => thrown);
    expect(error).toBeInstanceOf(GitHubError);
    expect(error).toMatchObject({ message: `GitHub answered ${code} for /repos/o/r`, status: code });
    expect(requests).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it("is final after a temporary one too", async () => {
    answers = [status(503), status(404), json("too late")];
    await expect(get("/repos/o/r")).rejects.toMatchObject({ status: 404 });
    expect(requests).toHaveLength(2);
  });
});
