// The preview shim's (shim.js) stand-in sign-ins for GitHub, GitLab, Forgejo and Bitbucket, and
// your forks on them. The preview server puts this before shim.js, which calls it.
/* exported shimAccounts */

/** The fake sign-ins and forks, steered by `preview` (window.__PREVIEW__); `server` runs a command on the preview server. */
function shimAccounts({ preview, server }) {
  /** Any token but "bad" signs in, as a made-up user, after a moment. */
  // Signed in already: the token is another account's (Maya's work one), which joins `others`.
  const fakeSignIn = (token) =>
    new Promise((resolve, reject) =>
      setTimeout(() => {
        if (token === "bad") return reject("GitHub didn't accept that token. Check that it was copied whole and hasn't expired.");
        if (preview.github.account && preview.github.account.login !== "maya-acme") {
          const work = { login: "maya-acme", name: "Maya Chen" };
          preview.github.others = { ...preview.github.others, [work.login]: work };
          return resolve(work);
        }
        preview.github.account = { login: "maya-chen", name: "Maya Chen" };
        resolve(preview.github.account);
      }, 400),
    );
  /** One of your GitHub accounts, when faked: `login`'s (one of `others`), else the default one. */
  const fakeGitHubAccount = (login) => (login && login !== preview.github.account?.login ? (preview.github.others?.[login] ?? null) : (preview.github.account ?? null));
  /** Signing out of one: when it's the default, another becomes it. */
  const fakeGitHubSignOut = (login) => {
    const others = { ...preview.github.others };
    if (!login || login === preview.github.account?.login) {
      const [next] = Object.keys(others);
      preview.github.account = next ? others[next] : null;
      if (next) delete others[next];
    } else delete others[login];
    preview.github.others = others;
    return null;
  };
  /** The account a repository signs in as, when faked (`repoAccount`: a RepoAccount, with `access` by user). */
  const fakeRepoAccount = () => {
    const { access: _access, chosen: _chosen, ...account } = preview.repoAccount;
    return structuredClone(account);
  };

  /** Your forks, when faked: one by its name, its comparison, and syncing it (which changes it). */
  const allFakeForks = () => [...(preview.github?.forks ?? []), ...(preview.gitlab?.forks ?? []), ...(preview.forgejo?.forks ?? []), ...(preview.bitbucket?.forks ?? [])];
  const fakeFork = (fork) => allFakeForks().find((each) => each.fork.server === fork.server && each.fork.owner === fork.owner && each.fork.name === fork.name);
  /** Your forks on each server, as the backend lists them: GitHub, your GitLab server, your Forgejo ones, then Bitbucket. */
  const fakeForks = ({ gitlab, forgejo }) => {
    const on = (forge, server, site, signedIn, entries) => ({
      forge,
      server,
      site,
      signedIn,
      forks: signedIn ? (entries ?? []).filter((each) => each.fork.server === server).map((each) => structuredClone(each.fork)) : [],
      error: null,
    });
    return {
      servers: [
        on("gitHub", "github.com", "GitHub", Boolean(preview.github.account), preview.github.forks),
        on("gitLab", gitlab, "GitLab", Boolean(preview.gitlab?.account), preview.gitlab?.forks),
        ...forgejo.map((host) => on("forgejo", host, forgejoName(host), Boolean(preview.forgejo?.accounts?.[host]), preview.forgejo?.forks)),
        on("bitbucket", "bitbucket.org", "Bitbucket", Boolean(preview.bitbucket?.account), preview.bitbucket?.forks),
      ],
    };
  };
  const fakeForkStatus = (fork) =>
    new Promise((resolve, reject) =>
      setTimeout(() => {
        const entry = fakeFork(fork);
        if (!entry) return reject(`${fork.site} didn't compare it with ${fork.parent.owner}/${fork.parent.name} (Not Found).`);
        resolve(structuredClone(entry.status));
      }, 150),
    );
  const fakeSyncFork = (fork) =>
    new Promise((resolve) =>
      setTimeout(() => {
        const entry = fakeFork(fork);
        (preview.syncedForks ??= []).push(fork.server === "github.com" ? `${fork.owner}/${fork.name}` : `${fork.server}/${fork.owner}/${fork.name}`);
        const merges = fork.forge === "gitHub";
        const outcome = entry.sync ?? (entry.status.new === 0 ? "upToDate" : entry.status.own > 0 ? (merges ? "merged" : "refused") : "fastForward");
        if (outcome === "fastForward" || outcome === "merged") entry.status = { new: 0, own: entry.status.own + (outcome === "merged" ? 1 : 0), commits: [] };
        const message =
          outcome === "conflict"
            ? "There are merge conflicts"
            : outcome === "refused"
              ? `It has commits of its own, so it can't move straight on to the original's, and ${fork.site} can't merge them by itself. Merge ${fork.parent.owner}/${fork.parent.name} into it in a clone.`
              : fork.syncBy === "git"
                ? `Pushed ${fork.parent.owner}/${fork.parent.name}'s ${fork.parent.branch} to ${fork.branch}.`
                : `Successfully fetched and ${outcome === "merged" ? "merged" : "fast-forwarded"} from upstream ${fork.parent.owner}:${fork.parent.branch}.`;
        resolve({ outcome, message });
      }, 400),
    );

  /** The same for GitLab. */
  const fakeGitLabSignIn = (token) =>
    new Promise((resolve, reject) =>
      setTimeout(() => {
        if (token === "bad") return reject("GitLab didn't accept that token. Check that it was copied whole and hasn't expired.");
        preview.gitlab.account = { username: "maya.chen", name: "Maya Chen" };
        resolve(preview.gitlab.account);
      }, 400),
    );

  /**
   * Forgejo servers, when they're faked: preview.forgejo is { accounts: { host: account },
   * repos: { host: [AccountRepo] } }. The token "bad" isn't accepted, and a server named
   * like "nothing.example" doesn't run Forgejo.
   */
  const forgejoName = (host) => (host === "codeberg.org" ? "Codeberg" : host);
  const fakeForgejoSignIn = ({ host, token }) =>
    new Promise((resolve, reject) =>
      setTimeout(() => {
        if (host.startsWith("nothing.")) return reject(`${host} doesn't answer as a Forgejo or Gitea server does: check its name.`);
        if (token === "bad") return reject(`${forgejoName(host)} didn't accept that token. Check that it was copied whole and hasn't expired.`);
        const account = { username: "maya", name: "Maya Chen" };
        (preview.forgejo.accounts ??= {})[host] = account;
        (preview.forgejoSignIns ??= []).push(host);
        resolve(account);
      }, 400),
    );

  /** Bitbucket, when it's faked: an email and any token but "bad" sign in, as a made-up user. */
  const fakeBitbucketSignIn = ({ email, token }) =>
    new Promise((resolve, reject) =>
      setTimeout(() => {
        if (token === "bad")
          return reject(
            "Bitbucket didn't accept that email and token. Check that the email is your Atlassian account's, and that the token was copied whole, is for Bitbucket, and hasn't expired.",
          );
        const gitNote = token.endsWith("-gcm")
          ? "Git Credential Manager didn't keep the token for git: it checks Bitbucket sign-ins in a way API tokens don't pass. Run git config --global credential.bitbucketValidateStoredCredentials false, then sign in again."
          : null;
        preview.bitbucket.account = { username: "maya-chen", name: "Maya Chen", email: email.trim(), picture: null, gitNote };
        resolve(preview.bitbucket.account);
      }, 400),
    );

  return { fakeBitbucketSignIn, fakeForgejoSignIn, fakeForkStatus, fakeForks, fakeGitHubAccount, fakeGitHubSignOut, fakeGitLabSignIn, fakeRepoAccount, fakeSignIn, fakeSyncFork };
}
