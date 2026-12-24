// The preview shim's (shim.js) stand-in pull requests: their details, comments, reviews and
// tasks, merging them, and opening new ones. The preview server puts this before shim.js, which calls it.
/* exported shimRequests */

/** The fake pull requests, steered by `preview` (window.__PREVIEW__); `server` runs a command on the preview server. */
function shimRequests({ preview, server }) {
  /** Pull requests, when they're faked: their details, and opening new ones. */
  const faking = () => preview.pullRequests !== undefined;
  const fakeDetails = ({ path, number }) => {
    const known = preview.pullRequestDetails?.[number];
    if (known) return withCommits(path, structuredClone(known));
    const pr = (preview.pullRequests || []).find((each) => each.number === number);
    if (!pr) return Promise.reject(`GitHub didn't show pull request #${number}: it isn't there.`);
    return {
      number,
      title: pr.title,
      url: pr.url,
      body: "",
      author: pr.author,
      state: pr.draft ? "draft" : "open",
      base: "main",
      branch: pr.branch,
      created: new Date().toISOString(),
      additions: null,
      deletions: null,
      files: null,
      comments: 0,
      mergeable: pr.draft ? null : "checking",
      reviews: [],
      checks: [],
      forge: pr.forge || "github",
    };
  };
  /**
   * A faked request's two commits, when the script didn't give them: as its site would say
   * them, the branch it goes into and its own branch, on its remote, as they are here. The
   * app reads its files from them.
   */
  const withCommits = async (path, details) => {
    if (details.baseSha && details.headSha) return details;
    const remote = (preview.pullRequests || []).find((pr) => pr.number === details.number)?.remote ?? "origin";
    const find = (name) => server("find_commit", { path, query: `${remote}/${name}` }).catch(() => null);
    const [baseSha, headSha] = await Promise.all([details.baseSha ?? find(details.base), details.headSha ?? find(details.branch)]);
    return { ...details, baseSha, headSha };
  };
  /** A request's conversation, made up when the script didn't give one. */
  const conversationOf = (number) => {
    preview.conversations = preview.conversations || {};
    preview.conversations[number] = preview.conversations[number] || { comments: [], you: "maya-chen", mergeMethods: ["merge", "squash", "rebase"], canRequestChanges: true, tasks: [] };
    return preview.conversations[number];
  };
  const later = (value) => new Promise((resolve) => setTimeout(() => resolve(value), 300));

  // Why the demo's audio loudness check failed: its job's steps, and the end of its log.
  const DEMO_CHECK_LOG = {
    steps: [
      { name: "Set up job", state: "success", startedAt: null, finishedAt: null },
      { name: "Check out", state: "success", startedAt: null, finishedAt: null },
      { name: "Install ffmpeg", state: "success", startedAt: null, finishedAt: null },
      { name: "Check loudness", state: "failure", startedAt: null, finishedAt: null },
      { name: "Post Check out", state: null, startedAt: null, finishedAt: null },
    ],
    step: "Check loudness",
    lines: [
      ["command", "Run python tools/check_loudness.py --max -14"],
      ["plain", "Checking 214 sound files in Content/Audio"],
      ["plain", "  ok        Tavern/fire_crackle.wav      -18.2 LUFS"],
      ["plain", "  ok        Tavern/door_creak.wav        -16.9 LUFS"],
      ["plain", "  TOO LOUD  Tavern/door_slam.wav          -9.4 LUFS"],
      ["plain", "  TOO LOUD  Music/tavern_theme.ogg       -11.8 LUFS"],
      ["warning", "warning: Music/tavern_theme.ogg has no loudness tag"],
      ["plain", "212 of 214 files are at -14 LUFS or quieter"],
      ["error", "2 files are louder than -14 LUFS"],
      ["error", "Process completed with exit code 1."],
    ].map(([kind, text]) => ({ kind, text })),
    cut: true,
    missing: null,
    canRerun: true,
    signedIn: true,
  };
  const say = (number, body, more = {}) => {
    const conversation = conversationOf(number);
    const id = `fake${conversation.comments.length + 1}`;
    conversation.comments.push({ id, author: conversation.you, body, created: new Date().toISOString(), review: null, path: null, line: null, side: null, outdated: false, hunk: null, thread: null, reply: false, ...more });
  };
  const fakeComment = ({ number, body, thread }) => {
    if (thread) {
      // After the thread's last comment.
      const comments = conversationOf(number).comments;
      const at = comments.map((comment) => comment.thread).lastIndexOf(thread) + 1;
      // On the line its thread is on, as GitHub says a reply is.
      const first = comments.find((comment) => comment.thread === thread);
      const where = { path: first?.path ?? null, line: first?.line ?? null, side: first?.side ?? null, outdated: first?.outdated ?? false };
      comments.splice(at, 0, { id: `fake${comments.length + 1}`, author: conversationOf(number).you, body, created: new Date().toISOString(), review: null, ...where, hunk: null, thread, reply: true });
    } else say(number, body);
    return later(thread ? "Replied" : "Commented");
  };
  /** A task ticked off, or not done again, by you. */
  const fakeSetTask = ({ number, task, done }) => {
    const found = conversationOf(number).tasks.find((each) => each.id === task);
    if (!found) return Promise.reject("Bitbucket couldn't tick the task off: it isn't there, or you can't see it.");
    Object.assign(found, { done, doneBy: done ? "Maya Chen" : null });
    return later(structuredClone(found));
  };
  const fakeReview = ({ number, verdict, body }) => {
    const state = { approve: "approved", requestChanges: "changesRequested", comment: "commented" }[verdict];
    say(number, body, { review: state });
    const details = preview.pullRequestDetails?.[number];
    if (details) {
      const you = conversationOf(number).you;
      details.reviews = [...details.reviews.filter((review) => review.author !== you), { author: you, state }];
    }
    return later({ approve: `Approved #${number}`, requestChanges: `Asked for changes to #${number}`, comment: `Reviewed #${number}` }[verdict]);
  };
  const fakeChange = ({ number, change }) => {
    const details = preview.pullRequestDetails?.[number];
    if (change.kind === "draft") {
      if (details) details.state = change.draft ? "draft" : "open";
      return later(change.draft ? `#${number} is a draft again` : `#${number} is ready for review`);
    }
    if (change.kind === "autoMerge") {
      if (details) details.autoMerge = change.on;
      return later(change.on ? `#${number} merges by itself once its checks pass` : `#${number} won't merge by itself`);
    }
    if (details) details.reviews = [...details.reviews, ...change.reviewers.map((name) => ({ author: name.replace(/^@/, ""), state: "requested" }))];
    return later(`Asked ${change.reviewers.join(", ")} to review #${number}`);
  };
  const fakeMerge = ({ number, options }) => {
    const details = preview.pullRequestDetails?.[number];
    if (details) Object.assign(details, { state: "merged", mergeable: null });
    preview.merged = { number, ...options };
    return later(`Merged #${number}${options.deleteBranch && details ? ` and deleted ${details.branch}` : ""}`);
  };
  const fakeCreate = ({ request }) =>
    new Promise((resolve, reject) =>
      setTimeout(() => {
        const list = preview.pullRequests || [];
        if (list.some((pr) => pr.branch === request.branch)) return reject(`GitHub didn't open it: A pull request already exists for example:${request.branch}.`);
        const number = Math.max(14, ...list.map((pr) => pr.number)) + 1;
        const pr = { number, title: request.title, url: `https://github.com/example/feast/pull/${number}`, remote: "origin", branch: request.branch, draft: request.draft, author: "maya-chen", checks: null, forge: "github" };
        preview.pullRequests = [...list, pr];
        preview.created = request;
        resolve(pr);
      }, 300),
    );
  // Opening a pull request: steered by newRequest (a NewRequestInfo's fields), and its into
  // ({ "<branch>": a RequestChanges' fields }) for what it brings into another branch picked.
  const fakeRequestInfo = ({ branch }) => {
    const { into, ...info } = preview.newRequest || {};
    return {
      forge: "github",
      remote: "origin",
      bases: ["main"],
      base: "main",
      signedIn: true,
      onRemote: true,
      unpushed: 0,
      commits: [{ summary: `Work on ${branch}`, body: "" }],
      owners: [],
      ...info,
    };
  };
  const fakeRequestChanges = ({ base }) => ({ unpushed: 0, commits: [], owners: [], ...(preview.newRequest?.into?.[base] || {}) });

  return { DEMO_CHECK_LOG, conversationOf, fakeChange, fakeComment, fakeCreate, fakeDetails, fakeMerge, fakeRequestChanges, fakeRequestInfo, fakeReview, fakeSetTask, faking };
}
