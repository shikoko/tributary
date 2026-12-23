// How a release comes out: the release job of build.yml, run as it is against a stand-in for
// GitHub (betas.test-helper.mjs), to its own check of what was published. It only runs on
// main, so it's tried here.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gitHub } from "./betas.test-helper.mjs";

const VERSION = "0.3.0";
const TAG = `v${VERSION}`;
const NOTES = "## New\n- **Portable version**\n\n<!-- release page only -->\n## Installing\n";

describe.skipIf(process.platform === "win32")("a release", { timeout: 60_000 }, () => {
  let github;
  beforeEach(() => {
    github = gitHub();
  });
  afterEach(() => github.remove());
  const names = () => github.release(VERSION).assets.map(({ name }) => name).sort();
  const earlier = (release) =>
    github.write("releases.json", [{ id: 7, tag_name: TAG, draft: false, prerelease: false, created_at: "2026-12-02T00:00:00Z", body: "", assets: [], ...release }]);

  it("has every system's files, and is offered to everyone", () => {
    const result = github.job("release", VERSION);
    expect(result.passed, result.output).toBe(true);
    expect(github.release(VERSION)).toMatchObject({ draft: false, prerelease: false, target_commitish: "a-commit" });
    expect(names()).toEqual(
      [
        `Tributary-${VERSION}-1.aarch64.rpm`,
        `Tributary-${VERSION}-1.x86_64.rpm`,
        "Tributary.app.tar.gz",
        "Tributary.app.tar.gz.sig",
        `Tributary_${VERSION}_aarch64.AppImage`,
        `Tributary_${VERSION}_aarch64.AppImage.sig`,
        `Tributary_${VERSION}_amd64.AppImage`,
        `Tributary_${VERSION}_amd64.AppImage.sig`,
        `Tributary_${VERSION}_arm64-portable.zip`,
        `Tributary_${VERSION}_arm64-setup.exe`,
        `Tributary_${VERSION}_arm64-setup.exe.sig`,
        `Tributary_${VERSION}_universal.dmg`,
        `Tributary_${VERSION}_x64-portable.zip`,
        `Tributary_${VERSION}_x64-setup.exe`,
        `Tributary_${VERSION}_x64-setup.exe.sig`,
        "latest.json",
      ].sort(),
    );
    // The copies that get betas are offered it too.
    for (const channel of ["windows-linux", "latest"]) expect(github.channel(channel).version, channel).toBe(VERSION);
    expect(github.offered("windows-x86_64", ["windows-linux"])).toBe(VERSION);
    expect(result.output).toContain(`::notice::${TAG} is the latest release`);
  });

  it("shows the notes written for it, or else what was merged", () => {
    expect(github.job("release", VERSION).passed).toBe(true);
    expect(github.release(VERSION).body).toContain("## What's Changed");

    github.write("releases.json", []);
    const result = github.job("release", VERSION, "first", { [`docs/release-notes/${TAG}.md`]: NOTES });
    expect(result.passed, result.output).toBe(true);
    expect(github.release(VERSION).body).toContain("## New\n- **Portable version**");
    expect(github.release(VERSION).body).toContain("## Installing");
    expect(github.release(VERSION).body).not.toContain("What's Changed");
    // The update window leaves out what's only for the release page.
    expect(github.channel("latest").notes).not.toContain("Installing");
  });

  it("replaces the draft an earlier try left", () => {
    earlier({ draft: true });
    const result = github.job("release", VERSION);
    expect(result.passed, result.output).toBe(true);
    expect(result.output).toContain(`Replacing the earlier draft of ${TAG}`);
    expect(github.json("releases.json").map(({ id, draft }) => ({ id, draft }))).toEqual([{ id: 1, draft: false }]);
  });

  it("leaves alone a version that's out already", () => {
    earlier({ body: "What people have" });
    expect(github.job("release", VERSION)).toMatchObject({ passed: false, step: "Create draft release" });
    expect(github.json("releases.json")).toHaveLength(1);
    expect(github.release(VERSION)).toMatchObject({ id: 7, body: "What people have", assets: [] });
  });

  it("stays a draft when its installers aren't signed for updates", () => {
    const script = 'mkdir installers; touch "installers/Tributary_0.3.0_x64-setup.exe"; .github/scripts/draft-release.sh v0.3.0 installers; .github/scripts/add-latest-json.sh v0.3.0 installers latest.json';
    const result = github.script(script);
    expect(result.passed).toBe(false);
    expect(result.output).toContain(`${TAG} is left as a draft`);
    expect(github.release(VERSION).draft).toBe(true);
    expect(github.channel("latest")).toBeUndefined();
  });

  it("is found wanting without a portable version beside each Windows setup", () => {
    expect(github.job("release", VERSION).passed).toBe(true);
    const { url } = github.channel("latest").platforms["windows-aarch64"];
    const portable = url.split("/").at(-1).replace("-setup.exe", "-portable.zip");
    const result = github.script(`rm "$STATE/files/${TAG}/${portable}"; .github/scripts/check-release.sh ${TAG}`);
    expect(result.passed).toBe(false);
    expect(result.output).toContain(`::error::windows-aarch64's portable version doesn't download: https://github.com/o/r/releases/download/${TAG}/${portable}`);
    expect(result.output).not.toContain("windows-x86_64");
  });
});
