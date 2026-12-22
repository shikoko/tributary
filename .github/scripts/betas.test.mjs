// How a beta comes out: for Windows and Linux once they're built, and for Macs once theirs is,
// however late. The jobs of build.yml that publish it are run as they are, against a stand-in
// for GitHub (betas.test-helper.mjs), and each system's copies are offered what they'd read.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { gitHub } from "./betas.test-helper.mjs";

/** The channels each copy reads, in order (src-tauri/src/updates.rs). */
const MAC = ["darwin-aarch64", ["latest"]];
const INTEL_MAC = ["darwin-x86_64", ["latest"]];
const WINDOWS = ["windows-x86_64", ["windows-linux", "latest"]];
const LINUX = ["linux-aarch64", ["windows-linux", "latest"]];
/** Copies from before Windows and Linux had a channel of their own. */
const OLDER = [["windows-x86_64", ["latest"]], ["windows-aarch64", ["latest"]], ["linux-x86_64", ["latest"]], ["darwin-aarch64", ["latest"]]];

describe.skipIf(process.platform === "win32")("a beta", { timeout: 60_000 }, () => {
  let first;
  let github;
  const beta = (number) => `0.3.0-beta.${number}`;
  /** Runs a job, which passes. */
  const run = (id, number, build) => {
    const result = github.job(id, beta(number), build);
    expect(result.passed, result.output).toBe(true);
    return result.output;
  };
  const offered = ([system, channels]) => github.offered(system, channels);
  /** What everyone is offered: on Windows, on Linux, and on both kinds of Mac. */
  const everyone = () => {
    expect(offered(INTEL_MAC)).toBe(offered(MAC));
    // Older copies read what Macs do, and never find a version without their files.
    for (const copy of OLDER) expect(offered(copy), copy[0]).toBe(offered(MAC));
    return { windows: offered(WINDOWS), linux: offered(LINUX), mac: offered(MAC) };
  };
  const all = (number) => ({ windows: beta(number), linux: beta(number), mac: beta(number) });

  // Each starts with a beta that's out on every system.
  beforeAll(() => {
    github = first = gitHub();
    run("beta", 1);
    run("beta-mac", 1);
    expect(everyone()).toEqual(all(1));
  });
  afterAll(() => first.remove());
  beforeEach(() => {
    github = gitHub(first);
  });
  afterEach(() => github.remove());

  it("comes out for Windows and Linux without the Mac, which gets it when it's built", () => {
    run("beta", 2);
    expect(github.release(beta(2))).toMatchObject({ draft: false, prerelease: true, target_commitish: "a-commit" });
    expect(github.release(beta(2)).assets.map(({ name }) => name).filter((name) => /dmg|\.app\./.test(name))).toEqual([]);
    expect(everyone()).toEqual({ windows: beta(2), linux: beta(2), mac: beta(1) });

    run("beta-mac", 2);
    expect(github.release(beta(2)).assets).toHaveLength(15);
    expect(everyone()).toEqual(all(2));
  });

  it("has the portable version for Windows beside each setup, where Tributary looks for it", () => {
    run("beta", 2);
    for (const arch of ["x86_64", "aarch64"]) {
      const { url } = github.channel("windows-linux").platforms[`windows-${arch}`];
      // As src-tauri/src/updates/portable.rs makes its address.
      const [, tag, name] = url.replace(/-setup\.exe$/, "-portable.zip").match(/\/releases\/download\/([^/]+)\/([^/]+)$/);
      expect(github.read(`files/${tag}/${name}`)).toBe(`${name} of the first build of ${beta(2)}`);
    }
  });

  it("isn't offered to Macs again once a newer one is, when its Mac build ends after that", () => {
    run("beta", 2);
    run("beta", 3);
    run("beta-mac", 3);
    expect(run("beta-mac", 2)).toContain(`beta/latest.json offers ${beta(3)}, which isn't older than ${beta(2)}`);
    expect(everyone()).toEqual(all(3));
  });

  it("is offered to Macs even when Windows and Linux are ahead", () => {
    run("beta", 2);
    run("beta", 3);
    run("beta-mac", 2);
    expect(everyone()).toEqual({ windows: beta(3), linux: beta(3), mac: beta(2) });
  });

  it("says what was merged since the one each system had", () => {
    run("beta", 2);
    run("beta", 3);
    run("beta-mac", 3);
    const introduction = /^A beta of what's coming, .* if something's wrong\.\n/;
    for (const [channel, before] of [["windows-linux", 2], ["latest", 1]]) {
      const { notes } = github.channel(channel);
      expect(notes).toMatch(introduction);
      expect(notes.replace(introduction, "")).toBe(`## What's Changed\n* since v${beta(before)}`);
    }
  });

  it("still comes out when what was merged can't be listed", () => {
    github.write("errors.json", { "generate-notes -f": 503 });
    expect(run("beta", 2)).toContain("::warning::Couldn't list what was merged since");
    expect(offered(WINDOWS)).toBe(beta(2));
    expect(github.channel("windows-linux").notes).toBe(github.release(beta(2)).body);
  });

  it("keeps the files people have when its build is run again", () => {
    run("beta", 2);
    run("beta-mac", 2);
    const before = github.release(beta(2));
    expect(run("beta", 2, "second")).toContain("is out already");
    expect(run("beta-mac", 2, "second")).toContain("has the Mac's files already");
    expect(github.release(beta(2))).toEqual(before);
    // Which their signatures are still of (offered checks).
    expect(everyone()).toEqual(all(2));
  });

  it("is offered when it's run again, if it was published but not offered", () => {
    github.write("errors.json", { "PUT repos/o/r/contents": 503 });
    for (const [id, step] of [["beta", "Offer it on Windows and Linux"], ["beta-mac", "Offer it on Macs"]]) {
      expect(github.job(id, beta(2))).toMatchObject({ passed: false, step });
    }
    expect(everyone()).toEqual(all(1));
    github.write("errors.json", {});
    // Built again too, so with other signatures than the files that are out.
    run("beta", 2, "second");
    run("beta-mac", 2, "second");
    expect(everyone()).toEqual(all(2));
  });

  it("gets all the Mac's files again, from one build, when adding them was cut short", () => {
    run("beta", 2);
    github.write("errors.json", { "Tributary.app.tar.gz.sig": 503 });
    expect(github.job("beta-mac", beta(2))).toMatchObject({ passed: false, step: "Add them to the beta" });
    expect(everyone()).toEqual({ windows: beta(2), linux: beta(2), mac: beta(1) });
    github.write("errors.json", {});
    run("beta-mac", 2, "second");
    expect(everyone()).toEqual(all(2));
    expect(github.read(`files/v${beta(2)}/Tributary_${beta(2)}_universal.dmg`)).toContain("second build");
  });

  it("is replaced when an earlier try left it as a draft", () => {
    github.write("releases.json", [...github.json("releases.json"), { id: 99, tag_name: `v${beta(2)}`, draft: true, prerelease: true, created_at: "2026-12-02T00:00:00Z", body: "", assets: [] }]);
    expect(run("beta", 2)).toContain(`Replacing the earlier draft of v${beta(2)}`);
    expect(github.json("releases.json").filter(({ tag_name }) => tag_name === `v${beta(2)}`)).toHaveLength(1);
    expect(offered(LINUX)).toBe(beta(2));
  });

  it("is removed after five newer ones, but not the one Macs are still offered", () => {
    github.addBetas([2, 3, 4, 5, 6, 7].map(beta));
    run("beta", 8);
    // The newest five, and the last with a Mac app.
    expect(github.json("releases.json").map(({ tag_name }) => tag_name)).toEqual([1, 4, 5, 6, 7, 8].map((number) => `v${beta(number)}`));
    expect(everyone()).toEqual({ windows: beta(8), linux: beta(8), mac: beta(1) });
    // Which goes once Macs are offered a newer one.
    run("beta-mac", 8);
    run("beta", 9);
    expect(github.json("releases.json").map(({ tag_name }) => tag_name)).toEqual([5, 6, 7, 8, 9].map((number) => `v${beta(number)}`));
  });

  it("removes nothing when what Macs are offered can't be read", () => {
    github.addBetas([2, 3, 4, 5, 6].map(beta));
    github.write("updates/beta/windows-linux.json", { version: beta(6), platforms: {} });
    const before = github.json("releases.json");
    github.write("errors.json", { "contents/beta/latest.json": 503 });
    expect(github.script(".github/scripts/remove-old-betas.sh").passed).toBe(false);
    expect(github.json("releases.json")).toEqual(before);
  });

  it("says so when it's gone by the time its Mac build ends", () => {
    github.addBetas([3, 4, 5, 6, 7].map(beta));
    const result = github.job("beta-mac", beta(2));
    expect(result).toMatchObject({ passed: false, step: "Add them to the beta" });
    expect(result.output).toContain("newer betas have replaced it");
    expect(everyone().mac).toBe(beta(1));
  });

  it("is never offered to Macs without its Mac app", () => {
    run("beta", 2);
    const result = github.script(`.github/scripts/offer-beta.sh v${beta(2)} beta/latest.json`);
    expect(result.passed).toBe(false);
    expect(result.output).toContain(`::error::v${beta(2)} has nothing for darwin-x86_64`);
    expect(everyone().mac).toBe(beta(1));
  });

  it("isn't published without its update signatures", () => {
    for (const script of ["publish-beta", "add-mac-to-beta"]) {
      const result = github.script(`mkdir installers; touch installers/Tributary.app.tar.gz; .github/scripts/${script}.sh v${beta(2)} installers`);
      expect(result.passed, script).toBe(false);
      expect(result.output, script).toMatch(/::error::.*signed for updates/);
    }
    expect(github.release(beta(2))).toBeUndefined();
  });
});
