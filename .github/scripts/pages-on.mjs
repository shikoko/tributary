// Whether GitHub Pages is switched on for the repository, for the Website workflow:
//
//   node .github/scripts/pages-on.mjs
//
// Writes on=true or on=false to GITHUB_OUTPUT. Only GitHub's 404 means it's off: any other
// error, once asking again hasn't helped (github-api.mjs), fails, so a website that wasn't
// published never looks as if Pages were off. Needs GITHUB_REPOSITORY and GH_TOKEN (and
// GITHUB_API_URL for another API, as the tests do).
import { appendFileSync } from "node:fs";
import { getFromGitHub } from "./github-api.mjs";

try {
  const { GITHUB_REPOSITORY: repository, GH_TOKEN: token, GITHUB_OUTPUT: output } = process.env;
  if (!repository || !token || !output) throw new Error("GITHUB_REPOSITORY, GH_TOKEN and GITHUB_OUTPUT are needed");
  const on = await getFromGitHub(`/repos/${repository}/pages`, { token }).then(
    () => true,
    (error) => {
      if (error.status === 404) return false;
      throw error;
    },
  );
  if (!on) {
    console.log(
      "::notice::GitHub Pages isn't switched on for this repository (Settings, Pages, Source: GitHub Actions), so the website wasn't published.",
    );
  }
  appendFileSync(output, `on=${on}\n`);
} catch (error) {
  console.error(`::error::${error.message}`);
  process.exitCode = 1;
}
