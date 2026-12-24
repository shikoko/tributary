// beta-channel.sh and channel-version.sh against a stand-in for GitHub (stand-in-gh.mjs).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gitHub } from "./betas.test-helper.mjs";

const LATEST = "beta/latest.json";
const WINDOWS_LINUX = "beta/windows-linux.json";

describe.skipIf(process.platform === "win32")("the beta channels", { timeout: 30_000 }, () => {
  let github;

  beforeEach(() => {
    github = gitHub();
  });
  afterEach(() => github.remove());

  /** Points the channels at `version`; what it printed, and whether it passed. */
  const point = (version, ...channels) =>
    github.script(`echo '${JSON.stringify({ version, platforms: {} })}' > latest.json; .github/scripts/beta-channel.sh latest.json ${channels.join(" ")}`);
  /** Channels that are there already, by the version each offers. */
  const channels = (versions) => {
    mkdirSync(join(github.state, "updates", "beta"), { recursive: true });
    for (const [path, version] of Object.entries(versions)) writeFileSync(join(github.state, "updates", path), JSON.stringify({ version, platforms: {} }));
  };
  const offered = (path) => github.json(`updates/${path}`)?.version;

  it("makes the branch the first time, with only the channel on it", () => {
    expect(point("0.17.1-beta.1", LATEST).output).toContain("beta/latest.json offers 0.17.1-beta.1 now.");
    expect(offered(LATEST)).toBe("0.17.1-beta.1");
    expect(github.json("trees.json").tree).toEqual([{ path: LATEST, mode: "100644", type: "blob", sha: "blob-sha" }]);
    expect(github.json("commits.json")).toMatchObject({ message: "Beta channel: 0.17.1-beta.1 (macOS)", parents: [] });
    expect(github.json("refs.json")).toEqual({ ref: "refs/heads/updates", sha: "commits-sha" });
  });

  it("adds a channel to the branch, beside the one that's there", () => {
    channels({ [LATEST]: "0.27.0-beta.85" });
    expect(point("0.27.0-beta.86", WINDOWS_LINUX).passed).toBe(true);
    expect([offered(WINDOWS_LINUX), offered(LATEST)]).toEqual(["0.27.0-beta.86", "0.27.0-beta.85"]);
  });

  it("points one at a newer version, and leaves it for an older one", () => {
    channels({ [LATEST]: "0.17.1-beta.9" });
    expect(point("0.17.1-beta.10", LATEST).output).toContain("offers 0.17.1-beta.10 now (it offered 0.17.1-beta.9)");
    expect(github.read("commits")).toBe("Beta channel: 0.17.1-beta.10 (macOS)\n");
    expect(point("0.17.1-beta.9", LATEST).output).toContain("offers 0.17.1-beta.10, which isn't older than 0.17.1-beta.9");
    expect(offered(LATEST)).toBe("0.17.1-beta.10");
  });

  it("points both at a release, wherever each was", () => {
    channels({ [LATEST]: "0.17.1-beta.7", [WINDOWS_LINUX]: "0.17.1-beta.9" });
    expect(point("0.17.1", WINDOWS_LINUX, LATEST).passed).toBe(true);
    expect([offered(WINDOWS_LINUX), offered(LATEST)]).toEqual(["0.17.1", "0.17.1"]);
  });

  it("names each commit for the systems it brings the version to", () => {
    channels({ [LATEST]: "0.17.1-beta.7", [WINDOWS_LINUX]: "0.17.1-beta.7" });
    point("0.17.1-beta.8", WINDOWS_LINUX);
    point("0.17.1-beta.8", LATEST);
    point("0.17.1", WINDOWS_LINUX, LATEST);
    expect(github.read("commits").trim().split("\n")).toEqual([
      "Beta channel: 0.17.1-beta.8 (Windows and Linux)",
      "Beta channel: 0.17.1-beta.8 (macOS)",
      "Beta channel: 0.17.1 (Windows and Linux)",
      "Beta channel: 0.17.1 (macOS)",
    ]);
  });

  it("only points a channel it knows", () => {
    const result = point("0.17.1-beta.8", "beta/lastest.json");
    expect(result.passed).toBe(false);
    expect(result.output).toContain("::error::beta/lastest.json isn't a beta channel.");
    expect(offered("beta/lastest.json")).toBeUndefined();
  });

  it("points the one that's behind when the other is ahead already", () => {
    channels({ [LATEST]: "0.17.1-beta.7", [WINDOWS_LINUX]: "0.18.0-beta.1" });
    expect(point("0.17.1", WINDOWS_LINUX, LATEST).passed).toBe(true);
    expect([offered(WINDOWS_LINUX), offered(LATEST)]).toEqual(["0.18.0-beta.1", "0.17.1"]);
  });

  it("doesn't take a channel it can't read for an empty one", () => {
    channels({ [LATEST]: "0.17.1-beta.9" });
    github.write("errors.json", { "contents/beta/latest.json": 503 });
    const result = point("0.17.1-beta.8", LATEST);
    expect(result.passed).toBe(false);
    expect(result.output).toContain("Couldn't read what the beta channel beta/latest.json offers");
    expect(offered(LATEST)).toBe("0.17.1-beta.9");
  });

  it("asks again when GitHub has a temporary error", () => {
    channels({ [LATEST]: "0.17.1-beta.7" });
    github.write("errors.json", { "application/vnd.github.raw": [503, 502] });
    expect(point("0.17.1-beta.8", LATEST).passed).toBe(true);
    expect(offered(LATEST)).toBe("0.17.1-beta.8");
  });

  it("doesn't undo what another build did at the same time", () => {
    channels({ [LATEST]: "0.17.1-beta.7" });
    // Changed after its sha is read, whichever version is read then.
    for (const version of ["0.17.1-beta.9", "0.17.1-beta.7"]) {
      github.write("meanwhile.json", { path: LATEST, version });
      point("0.17.1-beta.8", LATEST);
      expect(offered(LATEST)).toBe(version);
    }
  });

  it("points the release tagged beta with beta/latest.json, for copies of 0.17.0 and earlier", () => {
    github.write("releases.json", [{ id: 1, tag_name: "beta", draft: false, prerelease: true, created_at: "2026-11-01T00:00:00Z", assets: [] }]);
    point("0.17.1-beta.1", LATEST);
    point("0.17.1-beta.2", WINDOWS_LINUX);
    expect(github.json("files/beta/latest.json").version).toBe("0.17.1-beta.1");
    // And goes on when it can't change any more.
    github.write("errors.json", { "release upload beta": 422 });
    const result = point("0.17.1-beta.2", LATEST);
    expect(result.passed).toBe(true);
    expect(result.output).toContain("::warning::The release tagged beta couldn't be pointed at 0.17.1-beta.2");
    expect(offered(LATEST)).toBe("0.17.1-beta.2");
  });

  it("read as nothing only when they aren't there", () => {
    const read = () => github.script(`.github/scripts/channel-version.sh ${LATEST}`);
    expect(read()).toEqual({ passed: true, output: "" });
    channels({ [LATEST]: "0.17.1-beta.9" });
    expect(read()).toEqual({ passed: true, output: "0.17.1-beta.9\n" });
    writeFileSync(join(github.state, "updates", LATEST), "<html>Unicorn!</html>");
    expect(read().passed).toBe(false);
  });
});
