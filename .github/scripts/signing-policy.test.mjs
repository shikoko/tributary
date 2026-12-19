import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RELEASE, signingPolicy, TEST } from "./signing-policy.mjs";

const MAIN = "refs/heads/main";
const DEVELOP = "refs/heads/develop";
const BRANCH = "refs/heads/fix/something";

describe("a release", () => {
  it("is signed with SignPath Foundation's certificate once SIGN_RELEASES is true", () => {
    const { policy, why } = signingPolicy({ ref: MAIN, signReleases: "true", signByHand: "false" });
    expect(policy).toBe(RELEASE);
    expect(why).toBe("The Windows files are signed with SignPath Foundation's certificate: approve each signing request in SignPath.");
  });

  it("is signed with it when it's built by hand too, Sign ticked or not", () => {
    expect(signingPolicy({ ref: MAIN, signReleases: "true", signByHand: "true" }).policy).toBe(RELEASE);
    expect(signingPolicy({ ref: MAIN, signReleases: "true", signByHand: "false" }).policy).toBe(RELEASE);
  });

  it("isn't signed while SIGN_RELEASES isn't true", () => {
    for (const signReleases of [undefined, "", "false", "yes", "TRUE"]) {
      expect(signingPolicy({ ref: MAIN, signReleases, signByHand: "false" })).toEqual({ policy: "", why: null });
    }
  });

  it("is never signed with the test certificate", () => {
    const { policy, why } = signingPolicy({ ref: MAIN, signReleases: undefined, signByHand: "true" });
    expect(policy).toBe("");
    expect(why).toBe("A release isn't signed with SignPath's test certificate: the Windows files aren't signed (SIGN_RELEASES isn't true).");
  });
});

describe("a beta", () => {
  it("isn't signed, whatever SIGN_RELEASES says", () => {
    for (const signReleases of [undefined, "false", "true"]) {
      expect(signingPolicy({ ref: DEVELOP, signReleases, signByHand: "false" })).toEqual({ policy: "", why: null });
    }
  });
});

describe("a build started by hand", () => {
  it("is signed with the test certificate when Sign is ticked", () => {
    for (const ref of [BRANCH, DEVELOP]) {
      const { policy, why } = signingPolicy({ ref, signReleases: "true", signByHand: "true" });
      expect(policy).toBe(TEST);
      expect(why).toBe("The Windows files are signed with SignPath's test certificate, which Windows doesn't trust.");
    }
  });

  it("isn't signed when Sign isn't ticked", () => {
    expect(signingPolicy({ ref: BRANCH, signReleases: "true", signByHand: "false" }).policy).toBe("");
  });
});

describe("the command", () => {
  const script = fileURLToPath(new URL("./signing-policy.mjs", import.meta.url));
  const run = (env) => {
    const out = execFileSync(process.execPath, [script], {
      env: { PATH: process.env.PATH, ...env },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return out.trim();
  };

  it("prints the policy from the run's environment", () => {
    expect(run({ GITHUB_REF: MAIN, SIGN_RELEASES: "true", SIGN_BY_HAND: "false" })).toBe(RELEASE);
    expect(run({ GITHUB_REF: BRANCH, SIGN_BY_HAND: "true" })).toBe(TEST);
  });

  it("prints nothing when nothing is signed, as on a push to develop", () => {
    // A push has no Sign box: the workflow passes false.
    expect(run({ GITHUB_REF: DEVELOP, SIGN_RELEASES: "true", SIGN_BY_HAND: "false" })).toBe("");
    expect(run({ GITHUB_REF: MAIN })).toBe("");
  });
});
