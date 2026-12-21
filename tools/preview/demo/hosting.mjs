// What the preview's stand-in for GitHub says about the demos: the studio's pull requests, their checks and conversations, and the forks.

/** The pull requests the studio's branches would have on GitHub, for the preview's fakes. */
export const STUDIO_PULL_REQUESTS = [
  { number: 12, title: "Barber v2: new hair and apron", url: "https://github.com/example/feast/pull/12", remote: "origin", branch: "art/barber-v2", draft: false, author: "rosa-bell", checks: "success", forge: "github" },
  { number: 14, title: "Make the door creak", url: "https://github.com/example/feast/pull/14", remote: "origin", branch: "fix/door", draft: false, author: "theo-park", checks: "failure", forge: "github" },
];

/**
 * A pull request from Priya's fork, whose commit is only on origin under refs/pull/21/head
 * (as GitHub keeps it), for the preview's fakes. Its head commit is read from there when
 * it's shown: it's made anew with the demo.
 */
export const STUDIO_FORK_REQUEST = { number: 21, title: "Lanterns that flicker by the fire", url: "https://github.com/example/feast/pull/21", remote: "origin", branch: "lanterns", draft: false, author: "priya-nair", checks: null, forge: "github" };
export const STUDIO_FORK_REQUEST_DETAILS = {
  number: 21,
  title: STUDIO_FORK_REQUEST.title,
  url: STUDIO_FORK_REQUEST.url,
  body: "Lanterns near the fireplace flicker a little, so the room feels warmer.",
  author: "priya-nair",
  state: "open",
  base: "main",
  branch: "lanterns",
  created: new Date().toISOString(),
  additions: 3,
  deletions: 0,
  files: 2,
  comments: 0,
  mergeable: "ready",
  reviews: [],
  checks: [],
  forge: "github",
  baseSha: null,
  headSha: null,
  autoMerge: false,
};

// The workflow runs the studio's checks are part of, and what started them.
const BUILD_RUN = { workflow: "Build", trigger: "on the pull request" };
const ASSETS_RUN = { workflow: "Asset checks", trigger: "on the pull request" };
const PREVIEW_RUN = { workflow: "Preview", trigger: "on the pull request" };

/** The studio's pull requests in full, as the preview shows them (window.__PREVIEW__.pullRequestDetails). */
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
/** A check's times: started `from` seconds ago, finished `to` seconds ago (or still running). */
const ran = (from, to = null) => ({
  startedAt: new Date(Date.now() - from * 1000).toISOString(),
  finishedAt: to === null ? null : new Date(Date.now() - to * 1000).toISOString(),
});
export const STUDIO_PULL_REQUEST_DETAILS = {
  12: {
    number: 12,
    title: "Barber v2: new hair and apron",
    url: "https://github.com/example/feast/pull/12",
    body: "The barber's second pass, from the art review:\n\n- New hair cards and a leather apron\n- Scissors moved to their own socket, so the cutting animation can swap them\n\nTextures stay at 2K. Tested in the tavern level on a low-end laptop.",
    author: "rosa-bell",
    state: "open",
    base: "main",
    branch: "art/barber-v2",
    created: daysAgo(2),
    additions: 412,
    deletions: 37,
    files: 9,
    comments: 5,
    mergeable: "ready",
    reviews: [
      { author: "maya-chen", state: "approved" },
      { author: "lena-fischer", state: "commented" },
      { author: "sam-okafor", state: "requested" },
    ],
    checks: [
      { name: "Build (Windows)", state: "success", url: "https://github.com/example/feast/actions/runs/1", detail: null, ...ran(7400, 6920), ...BUILD_RUN },
      { name: "Build (macOS)", state: "success", url: "https://github.com/example/feast/actions/runs/2", detail: null, ...ran(7400, 6977), ...BUILD_RUN },
      { name: "Asset sizes", state: "success", url: "https://github.com/example/feast/actions/runs/3", detail: null, ...ran(7400, 7352), ...ASSETS_RUN },
      { name: "Deploy preview", state: null, url: null, detail: "Skipped", ...PREVIEW_RUN },
    ],
    forge: "github",
    baseSha: null,
    headSha: null,
    autoMerge: false,
  },
  14: {
    number: 14,
    title: "Make the door creak",
    url: "https://github.com/example/feast/pull/14",
    body: "Plays door_creak.wav when the tavern door swings open.",
    author: "theo-park",
    state: "open",
    base: "main",
    branch: "fix/door",
    created: daysAgo(1),
    additions: 18,
    deletions: 2,
    files: 3,
    comments: 2,
    mergeable: "blocked",
    reviews: [
      { author: "diego-ramos", state: "changesRequested" },
      { author: "maya-chen", state: "requested" },
    ],
    checks: [
      { name: "Audio loudness", state: "failure", url: "https://github.com/example/feast/actions/runs/7", detail: "door_creak.wav peaks at -0.4 dB", ...ran(300, 262), ...ASSETS_RUN },
      { name: "Build (Windows)", state: "pending", url: "https://github.com/example/feast/actions/runs/8", detail: null, ...ran(252), ...BUILD_RUN },
      { name: "Build (Linux)", state: "pending", url: "https://github.com/example/feast/actions/runs/10", detail: "Queued", startedAt: null, finishedAt: null, ...BUILD_RUN },
      { name: "Build (macOS)", state: "success", url: "https://github.com/example/feast/actions/runs/9", detail: null, ...ran(300, 103), ...BUILD_RUN },
      { name: "Asset sizes", state: "success", url: "https://github.com/example/feast/actions/runs/11", detail: null, ...ran(300, 281), ...ASSETS_RUN },
      { name: "Lint", state: "success", url: "https://github.com/example/feast/actions/runs/12", detail: null, ...ran(298, 262), ...ASSETS_RUN },
      { name: "Deploy preview", state: null, url: "https://github.com/example/feast/actions/runs/13", detail: null, ...ran(250, 250), ...PREVIEW_RUN },
    ],
    forge: "github",
    baseSha: null,
    headSha: null,
    autoMerge: false,
  },
};

/**
 * A commit's workflow runs as the checks view shows them (window.__PREVIEW__.commitRuns): the
 * studio's Build, still going, with its platforms as a matrix and two jobs still waiting, and
 * its asset checks, one of which failed. Built when asked, so the times are recent.
 */
export function studioCommitRuns() {
  const actions = "https://github.com/example/feast/actions/runs";
  const job = (name, id, times, state = "success", steps = {}) => ({ name, state, url: `${actions}/41/job/${id}`, ...times, stepsDone: 0, steps: 0, step: null, why: null, ...steps });
  const build = {
    name: "Build",
    trigger: "on push to main",
    url: `${actions}/41`,
    state: "pending",
    ...ran(412),
    groups: [
      { key: "version", name: "Version", needs: [], matrix: false, jobs: [job("Version", 1, ran(412, 398))] },
      { key: "lint", name: "Lint scripts", needs: [], matrix: false, jobs: [job("Lint scripts", 2, ran(412, 371))] },
      {
        key: "build",
        name: "Build",
        needs: ["version", "lint"],
        matrix: true,
        jobs: [
          job("Build (Windows)", 3, ran(365), "pending", { stepsDone: 7, steps: 12, step: "Cook the tavern level" }),
          job("Build (macOS)", 4, ran(365, 61)),
          job("Build (Linux)", 5, ran(365, 102)),
        ],
      },
      { key: "package", name: "Package", needs: ["build"], matrix: false, jobs: [] },
      { key: "upload", name: "Upload to the playtest", needs: ["package"], matrix: false, jobs: [] },
    ],
  };
  const assets = {
    name: "Asset checks",
    trigger: "on push to main",
    url: `${actions}/42`,
    state: "failure",
    ...ran(410, 290),
    groups: [
      { key: "sizes", name: "Texture sizes", needs: [], matrix: false, jobs: [{ ...job("Texture sizes", 6, ran(410, 352)), url: `${actions}/42/job/6` }] },
      { key: "audio", name: "Audio loudness", needs: [], matrix: false, jobs: [{ ...job("Audio loudness", 7, ran(410, 290), "failure"), url: `${actions}/42/job/7` }] },
      { key: "report", name: "Report", needs: ["sizes", "audio"], matrix: false, jobs: [{ ...job("Report", 8, ran(288, 280), null), url: `${actions}/42/job/8` }] },
    ],
  };
  // Its smoke tests: one ran, and one was stopped with no machine free to run it, which
  // GitHub calls a failure; here it's cancelled, saying why.
  const smoke = {
    name: "Smoke tests",
    trigger: "on push to main",
    url: `${actions}/43`,
    state: "cancelled",
    ...ran(410, 300),
    groups: [
      {
        key: "smoke",
        name: "Smoke",
        needs: [],
        matrix: true,
        jobs: [
          { ...job("Smoke (Windows)", 9, ran(410, 330)), url: `${actions}/43/job/9` },
          { ...job("Smoke (macOS)", 10, ran(410, 300), "cancelled", { why: "GitHub had no machine free to run it" }), url: `${actions}/43/job/10` },
        ],
      },
    ],
  };
  return {
    runs: [build, assets, smoke],
    others: [{ name: "Playtest sign-off", state: "success", url: "https://playtest.example.com/feast/sign-off", detail: "Approved by the design team", startedAt: null, finishedAt: null, workflow: null, trigger: null }],
    canRerun: true,
    signedIn: true,
    site: "GitHub",
    forge: "github",
    url: "https://github.com/example/feast/commit/main/checks",
  };
}

/** What was said on the studio's pull requests, for the preview's fakes. */
const comment = (id, author, body, created, more = {}) => ({ id, author, body, created, review: null, path: null, line: null, side: null, outdated: false, hunk: null, thread: null, reply: false, ...more });
export const STUDIO_PULL_REQUEST_CONVERSATIONS = {
  12: {
    comments: [
      comment("l1", "lena-fischer", "Should the version bump go in with the art? Fine by me, just checking.", daysAgo(1.6), {
        path: "Config/DefaultGame.ini",
        line: 3,
        side: "after",
        hunk: " [/Script/EngineSettings.GeneralProjectSettings]\n ProjectName=Feast of the Forgotten\n+ProjectVersion=0.3",
        thread: "1",
      }),
      comment("l2", "rosa-bell", "Yes: the build script reads it for the patch notes.", daysAgo(1.5), { thread: "1", reply: true, path: "Config/DefaultGame.ini", line: 3, side: "after" }),
      comment("c1", "sam-okafor", "I'll check the scissors socket against the cutting animation tomorrow.", daysAgo(1.2)),
      comment("r1", "maya-chen", "Looks great in the tavern. The apron reads well from across the room.", daysAgo(0.4), { review: "approved" }),
    ],
    you: "maya-chen",
    mergeMethods: ["squash", "merge", "rebase"],
    canRequestChanges: true,
    tasks: [],
  },
  14: {
    comments: [
      comment("r2", "diego-ramos", "The creak peaks at -0.4 dB: please bring it down to -3 dB like the other door sounds.", daysAgo(0.8), { review: "changesRequested" }),
      comment("c2", "theo-park", "Will do, re-exporting it tonight.", daysAgo(0.6)),
    ],
    you: "maya-chen",
    mergeMethods: ["squash", "merge", "rebase"],
    canRequestChanges: true,
    tasks: [],
  },
};

/** What to run the preview's git with on these demos (see DEMO_ENV and writeDemoGlobalConfig). */
/**
 * Your forks on GitHub, for the preview's stand-in sign-in (window.__PREVIEW__.github.forks):
 * each fork, how it compares with its original, and how syncing it goes when that isn't by
 * its commits (a clash). Made up, like the rest.
 */
export function demoForks() {
  const people = [
    ["Sam Okafor", "sam@example.com"],
    ["Priya Nair", "priya@example.com"],
    ["Lena Fischer", "lena@example.com"],
  ];
  const commits = (subjects, daysAgo = 1) =>
    subjects.map((summary, i) => ({
      id: (i + 1).toString(16).padStart(40, "a"),
      summary,
      author: people[i % people.length][0],
      email: people[i % people.length][1],
      date: new Date(Date.now() - (daysAgo + i) * 86_400_000).toISOString(),
    }));
  const fork = (name, parentOwner, branch = "main", pushedDaysAgo = 20) => demoFork("github.com", "maya-chen", name, parentOwner, branch, pushedDaysAgo);
  return [
    {
      fork: fork("lantern-ui", "lanternkit", "main", 60),
      status: { new: 41, own: 2, commits: commits(["Soften the lantern glow on dark themes", "Keyboard focus rings for every control", "Fix a flicker when the window regains focus", "Smaller bundles for the icon set"]) },
      sync: "conflict",
    },
    {
      fork: fork("pixel-fonts", "typeforge", "trunk", 30),
      status: { new: 7, own: 0, commits: commits(["Add the tavern sign typeface", "Kerning for the small sizes", "Fix the ligature for fi", "Export the fonts as WOFF2", "Bolder punctuation", "A wider space", "Build on the new toolchain"]) },
    },
    { fork: fork("quill-docs", "quillworks", "main", 14), status: { new: 0, own: 3, commits: [] } },
    {
      fork: fork("tavern-assets", "riverstone-games", "main", 5),
      status: { new: 3, own: 0, commits: commits(["Paint a mug of ale next to the sign", "Lighter textures for the bar stools", "Name the door hinge sounds"]) },
    },
  ];
}

/**
 * A made-up fork on `server` (github.com, gitlab.com, codeberg.org…), as the backend lists one:
 * GitHub and Forgejo sync on their side when they can, GitLab's are synced with git.
 */
export function demoFork(server, owner, name, parentOwner, branch = "main", pushedDaysAgo = 20) {
  const forge = server === "github.com" ? "gitHub" : server.includes("gitlab") ? "gitLab" : server === "bitbucket.org" ? "bitbucket" : "forgejo";
  const site = { gitHub: "GitHub", gitLab: "GitLab", bitbucket: "Bitbucket" }[forge] ?? (server === "codeberg.org" ? "Codeberg" : server);
  const url = `https://${server}/${owner}/${name}`;
  const parentUrl = `https://${server}/${parentOwner}/${name}`;
  return {
    forge,
    server,
    site,
    id: forge === "bitbucket" ? 0 : name.length * 7 + owner.length,
    owner,
    name,
    branch,
    private: false,
    url,
    gitUrl: `${url}.git`,
    pushed: new Date(Date.now() - pushedDaysAgo * 86_400_000).toISOString(),
    compareUrl:
      forge === "gitLab"
        ? `${parentUrl}/-/compare/${branch}...${branch}`
        : forge === "bitbucket"
          ? `${url}/branches/compare/${parentOwner}/${name}:${branch}%0D${owner}/${name}:${branch}#commits`
          : `${url}/compare/${branch}...${parentOwner}:${branch}`,
    syncBy: forge === "gitLab" || forge === "bitbucket" ? "git" : "server",
    parent: { id: forge === "bitbucket" ? 0 : name.length * 7, owner: parentOwner, name, branch, url: parentUrl, gitUrl: `${parentUrl}.git` },
  };
}

/** Your forks on GitLab, Codeberg and Bitbucket, beside demoForks' on GitHub: one behind, one with commits of its own, one up to date. */
export function demoForksElsewhere() {
  const commit = (summary, author, email, daysAgo) => ({ id: summary.length.toString(16).padStart(40, "b"), summary, author, email, date: new Date(Date.now() - daysAgo * 86_400_000).toISOString() });
  return {
    gitlab: [
      {
        fork: demoFork("gitlab.com", "maya.chen", "pixel-fonts", "typeforge", "trunk", 40),
        status: { new: 2, own: 0, commits: [commit("Add the tavern sign typeface", "Sam Okafor", "sam@example.com", 2), commit("Kerning for the small sizes", "Priya Nair", "priya@example.com", 3)] },
      },
      {
        fork: demoFork("gitlab.com", "maya.chen", "river-shaders", "riverstone-games", "main", 75),
        status: { new: 12, own: 4, commits: [commit("Foam on the river's edge", "Lena Fischer", "lena@example.com", 1)] },
      },
    ],
    forgejo: [
      {
        fork: demoFork("codeberg.org", "maya", "glyph-maps", "ferns", "main", 9),
        status: { new: 1, own: 0, commits: [commit("Map the old runes to their glyphs", "Priya Nair", "priya@example.com", 1)] },
      },
      { fork: demoFork("codeberg.org", "maya", "quill-docs", "quillworks", "main", 3), status: { new: 0, own: 0, commits: [] } },
    ],
    bitbucket: [
      {
        fork: demoFork("bitbucket.org", "maya-chen", "lantern-pipes", "northwind", "main", 6),
        status: { new: 3, own: 0, commits: [commit("Cache the build images between steps", "Lena Fischer", "lena@example.com", 1), commit("Run the asset checks in parallel", "Sam Okafor", "sam@example.com", 2), commit("Pin the deploy pipe", "Priya Nair", "priya@example.com", 4)] },
      },
    ],
  };
}
