// pages-on.mjs, run as the Website workflow runs it, against a stand-in for GitHub's API.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const script = fileURLToPath(new URL("pages-on.mjs", import.meta.url));
let folder;
let server;
let asked;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "pages-on-"));
  asked = [];
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(folder, { recursive: true, force: true });
});

/** Runs it with GitHub answering each of `statuses` in turn: what it wrote, said and ended with. */
async function run(...statuses) {
  server = createServer((request, response) => {
    asked.push(request.url);
    response.writeHead(statuses[asked.length - 1] ?? 500, { "Content-Type": "application/json" }).end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const output = join(folder, "output");
  writeFileSync(output, "");
  const env = {
    ...process.env,
    GITHUB_REPOSITORY: "o/r",
    GH_TOKEN: "token",
    GITHUB_OUTPUT: output,
    GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
  };
  return new Promise((resolve) => {
    execFile(process.execPath, [script], { env }, (error, stdout, stderr) =>
      resolve({ code: error?.code ?? 0, stdout, stderr, output: readFileSync(output, "utf8") }),
    );
  });
}

it("says Pages is on when GitHub has it", async () => {
  expect(await run(200)).toEqual({ code: 0, stdout: "", stderr: "", output: "on=true\n" });
  expect(asked).toEqual(["/repos/o/r/pages"]);
});

it("says Pages is off, and where to switch it on, when GitHub has none", async () => {
  const { code, stdout, output } = await run(404);
  expect(code).toBe(0);
  expect(stdout).toMatch(/^::notice::GitHub Pages isn't switched on/);
  expect(output).toBe("on=false\n");
});

it("asks again after a 503, rather than taking Pages for off", async () => {
  const { code, stderr, output } = await run(503, 200);
  expect(code).toBe(0);
  expect(stderr).toBe("GitHub answered 503 for /repos/o/r/pages: asking again in 1 s.\n");
  expect(output).toBe("on=true\n");
});

it("fails on any other error, saying neither on nor off", async () => {
  const { code, stderr, output } = await run(403);
  expect(code).toBe(1);
  expect(stderr).toBe("::error::GitHub answered 403 for /repos/o/r/pages\n");
  expect(output).toBe("");
});
