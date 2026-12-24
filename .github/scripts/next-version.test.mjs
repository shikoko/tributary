// next-version.mjs on small repositories laid out as Tributary's (develop, and main with its
// release tags), against a stand-in for GitHub's API that answers with the pull requests'
// labels.
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const script = join(dirname(fileURLToPath(import.meta.url)), "next-version.mjs");

// Each pull request's labels, by number.
let labels = {};
// The statuses GitHub answers the next requests with, before it gives any pull requests.
let errors = [];
// The page of pull requests each request asked for.
let asked = [];
let server;
let api;
const folders = [];

beforeAll(async () => {
  server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url, "http://github");
    const [state, sort, direction] = ["state", "sort", "direction"].map((name) => searchParams.get(name));
    const [size, page] = ["per_page", "page"].map((name) => Number(searchParams.get(name)));
    asked.push(page);
    if (errors.length) {
      response.writeHead(errors.shift()).end();
      return;
    }
    if (pathname !== "/repos/o/r/pulls" || state !== "all" || sort !== "created" || direction !== "desc" || size > 100) {
      response.writeHead(404).end();
      return;
    }
    const newestFirst = Object.keys(labels).map(Number).sort((a, b) => b - a);
    const pulls = newestFirst.slice((page - 1) * size, page * size);
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(pulls.map((number) => ({ number, labels: labels[number].map((name) => ({ name })) }))));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  api = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

afterEach(() => {
  labels = {};
  errors = [];
  asked = [];
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/**
 * A repository whose last release is v1.2.3: main, tagged, and develop from it. main is also
 * origin/main, as in a checkout of every branch.
 */
function repository() {
  const folder = mkdtempSync(join(tmpdir(), "next-version-"));
  folders.push(folder);
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=Someone", "-c", "user.email=someone@example.com", "-c", "commit.gpgsign=false", ...args],
      { cwd: folder, encoding: "utf8" },
    );
  const fetchMain = () => git("update-ref", "refs/remotes/origin/main", "main");
  git("init", "--quiet", "--initial-branch=main");
  writeFileSync(join(folder, "package.json"), JSON.stringify({ version: "1.2.3" }));
  git("add", ".");
  git("commit", "--quiet", "-m", "The first release");
  git("tag", "v1.2.3");
  git("checkout", "--quiet", "-b", "develop");
  fetchMain();

  return {
    git,
    /** A pull request with this label, merged into develop. */
    merge(number, label) {
      labels[number] = [label];
      git("checkout", "--quiet", "-b", `change-${number}`, "develop");
      writeFileSync(join(folder, `${number}.txt`), "");
      git("add", ".");
      git("commit", "--quiet", "-m", `Change ${number}`);
      git("checkout", "--quiet", "develop");
      git("merge", "--quiet", "--no-ff", "-m", `Merge pull request #${number} from o/change-${number}`, `change-${number}`);
    },
    /** The pull request from develop into main merged: a release, not published yet. */
    release(number) {
      git("checkout", "--quiet", "main");
      git("merge", "--quiet", "--no-ff", "-m", `Merge pull request #${number} from o/develop`, "develop");
      git("checkout", "--quiet", "develop");
      fetchMain();
    },
    /** The release published, which tags it. */
    publish(tag) {
      git("tag", tag, "main");
    },
    /** A commit straight on main. */
    commitOnMain() {
      git("checkout", "--quiet", "main");
      git("commit", "--quiet", "--allow-empty", "-m", "Something else");
      git("checkout", "--quiet", "develop");
      fetchMain();
    },
    /** What the script says, on the branch that's checked out. */
    async version(...args) {
      const { stdout } = await promisify(execFile)("node", [script, ...args], {
        cwd: folder,
        env: { ...process.env, GITHUB_REPOSITORY: "o/r", GH_TOKEN: "token", GITHUB_API_URL: api, GITHUB_STEP_SUMMARY: "" },
      });
      return stdout.trim();
    },
  };
}

describe("next-version.mjs", () => {
  it("raises the last release by the biggest change merged since", async () => {
    const repo = repository();
    repo.merge(1, "fix");
    repo.merge(2, "feature");
    repo.merge(3, "fix");
    expect(await repo.version()).toBe("1.3.0");
    expect(await repo.version("--beta")).toBe("1.3.0-beta.3");
  });

  it("numbers a beta after a release that's been published", async () => {
    const repo = repository();
    repo.merge(1, "fix");
    repo.merge(2, "feature");
    repo.release(3);
    repo.publish("v1.3.0");
    repo.merge(4, "feature");
    expect(await repo.version("--beta")).toBe("1.4.0-beta.1");
  });

  it("numbers a beta after a release that's been merged into main and isn't published yet", async () => {
    const repo = repository();
    repo.merge(1, "fix");
    repo.merge(2, "feature");
    repo.release(3);
    repo.merge(4, "feature");
    expect(await repo.version("--beta")).toBe("1.4.0-beta.1");
    repo.merge(5, "breaking");
    expect(await repo.version("--beta")).toBe("2.0.0-beta.2");
    // The same once it's published.
    repo.publish("v1.3.0");
    expect(await repo.version("--beta")).toBe("2.0.0-beta.2");
  });

  it("numbers a beta of develop as it was merged into main before that release", async () => {
    const repo = repository();
    repo.merge(1, "fix");
    repo.merge(2, "feature");
    repo.release(3);
    expect(await repo.version("--beta")).toBe("1.3.0-beta.2");
  });

  it("gives the release being built the version after the tag before", async () => {
    const repo = repository();
    repo.merge(1, "fix");
    repo.merge(2, "feature");
    repo.release(3);
    repo.git("checkout", "--quiet", "main");
    expect(await repo.version()).toBe("1.3.0");
  });

  it("counts from the tag when main's tip isn't a merge of develop", async () => {
    const repo = repository();
    repo.commitOnMain();
    repo.merge(1, "feature");
    expect(await repo.version("--beta")).toBe("1.3.0-beta.1");
  });

  it("asks GitHub again after a 503, and still says only the version", async () => {
    const repo = repository();
    repo.merge(1, "fix");
    repo.merge(2, "feature");
    repo.merge(3, "fix");
    errors = [503];
    expect(await repo.version("--beta")).toBe("1.3.0-beta.3");
    expect(asked).toEqual([1, 1]);
  });

  it("asks for all the labels at once, however many pull requests were merged", async () => {
    const repo = repository();
    for (let number = 1; number <= 12; number++) repo.merge(number, number === 5 ? "feature" : "fix");
    expect(await repo.version("--beta")).toBe("1.3.0-beta.12");
    expect(asked).toEqual([1]);
  });

  it("goes back through GitHub's pages as far as the oldest one merged, and no further", async () => {
    const repo = repository();
    // Pull requests that aren't in develop, before and after.
    for (let number = 1; number <= 450; number++) labels[number] = ["breaking"];
    repo.merge(300, "fix");
    repo.merge(180, "feature");
    repo.merge(449, "fix");
    expect(await repo.version("--beta")).toBe("1.3.0-beta.3");
    expect(asked).toEqual([1, 2, 3]);
  });

  it("finds one that's the last on a full page", async () => {
    const repo = repository();
    for (let number = 1; number <= 200; number++) labels[number] = ["fix"];
    repo.merge(1, "feature");
    expect(await repo.version("--beta")).toBe("1.3.0-beta.1");
    expect(asked).toEqual([1, 2]);
  });

  it("counts a pull request without a label as a fix", async () => {
    const repo = repository();
    repo.merge(1, "fix");
    labels[1] = [];
    expect(await repo.version("--beta")).toBe("1.2.4-beta.1");
  });

  it("asks GitHub nothing when nothing was merged", async () => {
    const repo = repository();
    expect(await repo.version("--beta")).toBe("1.2.4-beta.0");
    expect(asked).toEqual([]);
  });

  it("stops when GitHub refuses", async () => {
    const repo = repository();
    repo.merge(1, "feature");
    errors = [404];
    await expect(repo.version("--beta")).rejects.toThrow("GitHub answered 404 for /repos/o/r/pulls?");
  });

  it("stops when GitHub doesn't list a pull request", async () => {
    const repo = repository();
    repo.merge(1, "feature");
    delete labels[1];
    await expect(repo.version("--beta")).rejects.toThrow("GitHub doesn't list pull request #1");
  });

  it("stops a beta when main isn't fetched", async () => {
    const repo = repository();
    repo.git("update-ref", "-d", "refs/remotes/origin/main");
    repo.merge(1, "fix");
    await expect(repo.version("--beta")).rejects.toThrow(/origin\/main/);
  });
});
