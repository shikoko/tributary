// Which SignPath signing policy a Build run signs the Windows files with, if any:
//
//     node .github/scripts/signing-policy.mjs
//
// prints release-signing, test-signing or nothing, from the run's environment (GITHUB_REF,
// SIGN_RELEASES: the repository variable, SIGN_BY_HAND: Sign ticked on a build started by hand):
// - a release (a build of main), once the SIGN_RELEASES repository variable is true: SignPath
//   Foundation's certificate, whose every signing request the maintainer approves in SignPath;
// - a build started by hand with Sign ticked: SignPath's test certificate, which Windows doesn't
//   trust, to try the signing on a branch. Never on main, which would publish a release signed
//   with it;
// - anything else, betas among them: nothing is signed.
// Used by build.yml's Version job; tested by signing-policy.test.mjs.
import { fileURLToPath } from "node:url";

export const RELEASE = "release-signing";
export const TEST = "test-signing";

/** The signing policy for a run of `ref`, and a line saying why (or null). */
export function signingPolicy({ ref, signReleases, signByHand }) {
  const release = ref === "refs/heads/main";
  if (release && signReleases === "true") {
    return { policy: RELEASE, why: "The Windows files are signed with SignPath Foundation's certificate: approve each signing request in SignPath." };
  }
  if (signByHand === "true") {
    if (release) {
      return { policy: "", why: "A release isn't signed with SignPath's test certificate: the Windows files aren't signed (SIGN_RELEASES isn't true)." };
    }
    return { policy: TEST, why: "The Windows files are signed with SignPath's test certificate, which Windows doesn't trust." };
  }
  return { policy: "", why: null };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { policy, why } = signingPolicy({
    ref: process.env.GITHUB_REF,
    signReleases: process.env.SIGN_RELEASES,
    signByHand: process.env.SIGN_BY_HAND,
  });
  if (why) console.error(`::notice::${why}`);
  console.log(policy);
}
