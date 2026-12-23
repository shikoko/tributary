// A stand-in for Tauri in an ordinary browser, loaded before the app by the preview server.
// The app's own commands go to the server, which runs them with the app's Rust code; the
// rest (dialogs, links, notifications, the window, updates) is faked here.
//
// Scripts can set `window.__PREVIEW__` before the page loads to steer the fakes:
//   pick           what the file / folder picker returns (a path, a list of them, or null);
//                  without it, the picker asks with a prompt
//   pullRequests   the pull requests to show, instead of asking GitHub; with it, opening
//                  one is faked too, and their details come from pullRequestDetails (by
//                  number), their comments from conversations (by number), and the new
//                  pull request dialog from newRequest; commenting, reviewing and merging
//                  change those
//   update         an update to offer, like { version: "0.2.0", notes: "…", date: null };
//                  with portable (its .zip's address), as the portable version is offered it
//   updatedBy      how this copy gets new versions (an UpdatedBy): "itself", unless it's
//                  "dnf", "dnfWithoutRepository" or "nothing", as About Tributary shows them
//   github         a stand-in GitHub sign-in, like { account: null, browserSignIn: true },
//                  instead of git's real credential helper; with forks, your forks too, as
//                  [{ fork, status, sync }] (demo.mjs's demoForks), syncing changes them.
//                  gitlab and forgejo take forks the same way (demoForksElsewhere), shown
//                  when they're signed in
//   bitbucket      a stand-in Bitbucket sign-in, like { account: null, repos: [AccountRepo] };
//                  the token "bad" isn't accepted, one ending in "-gcm" signs in with a
//                  note that Git Credential Manager didn't keep it for git; with forks, its
//                  forks too, as github's (shown when GitHub's are faked)
//   issues         a stand-in issue tracker: { all: [issues], mine: [their keys], user },
//                  instead of asking Jira, Linear, GitHub or GitLab
//   recentRequests the pull requests Team activity counts, instead of asking GitHub
//   checkLog       why a failed check failed (a CheckLog), instead of the demo's loudness log
//   wsl            where repositories are inside WSL, as their snapshots say it (a
//                  WslRepository, like { distro: "Debian", path: "/home/sam/notebook",
//                  git: "2.47.3" }), as if they were there
// and read what happened from it afterwards: opened (links and revealed files), notified.
/* global shimAccounts, shimRequests */
(() => {
  const preview = (window.__PREVIEW__ = {
    pick: undefined,
    pullRequests: undefined,
    update: null,
    updatedBy: "itself",
    opened: [],
    notified: [],
    ...(window.__PREVIEW__ || {}),
  });

  // Events: Tauri calls back through functions registered with transformCallback.
  const callbacks = new Map();
  const listeners = new Map();
  let nextCallback = 1;
  const emit = (event, payload) => {
    for (const id of listeners.get(event) || []) callbacks.get(id)?.({ event, id, payload });
  };
  preview.emit = emit;
  new EventSource("/__preview/events").onmessage = (message) => {
    const { event, payload } = JSON.parse(message.data);
    emit(event, payload);
  };

  // Leaving the page (choosing a language reloads the window) cancels the requests still
  // under way. WebKit rejects them, and the page reports those as unhandled errors on its way
  // out, though nothing is left to care. The cancelling can come seconds after beforeunload,
  // while the preview server is busy answering the new page, so it isn't told by the time:
  // a request that gets no answer at all (a TypeError, where the server, on this computer,
  // would otherwise have answered with a status) was cut off by the page going, and never
  // answers.
  const server = async (command, args) => {
    let reply;
    try {
      const response = await fetch("/__preview/invoke", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Tributary-Preview": "1" },
        body: JSON.stringify({ command, args }),
      });
      if (!response.ok) throw `The preview server said ${response.status}`;
      reply = await response.json();
    } catch (error) {
      if (error instanceof TypeError) return new Promise(() => {});
      throw error;
    }
    if ("err" in reply) throw reply.err;
    return reply.ok;
  };

  const pick = (options = {}) => {
    if (preview.pick !== undefined) return preview.pick;
    const answer = window.prompt(options.title || (options.directory ? "Folder" : "File"), options.defaultPath || "");
    if (!answer) return null;
    return options.multiple ? answer.split(",").map((path) => path.trim()) : answer;
  };

  // Downloading an update: progress, then ready. Restarting waits while preview.gitBusy is
  // set, as the app waits for git, and is stopped by stop_update_restart.
  const downloadUpdate = () =>
    new Promise((resolve) => {
      const total = 18_000_000;
      let downloaded = 0;
      const timer = setInterval(() => {
        downloaded = Math.min(total, downloaded + 3_000_000);
        emit("update-progress", { downloaded, total });
        if (downloaded >= total) {
          clearInterval(timer);
          preview.downloaded = true;
          resolve(null);
        }
      }, 300);
    });
  const restartToUpdate = () =>
    new Promise((resolve) => {
      preview.stopRestart = false;
      const timer = setInterval(() => {
        if (preview.stopRestart) {
          clearInterval(timer);
          resolve(false);
        } else if (!preview.gitBusy) {
          clearInterval(timer);
          preview.installed = true;
        }
      }, 100);
    });

  // Signing in to each site, and your forks there (shim/accounts.js).
  const { fakeBitbucketSignIn, fakeForgejoSignIn, fakeForkStatus, fakeForks, fakeGitHubAccount, fakeGitHubSignOut, fakeGitLabSignIn, fakeRepoAccount, fakeSignIn, fakeSyncFork } = shimAccounts({ preview, server });

  // Pull requests, when they're faked (shim/requests.js).
  const { DEMO_CHECK_LOG, conversationOf, fakeChange, fakeComment, fakeCreate, fakeDetails, fakeMerge, fakeRequestChanges, fakeRequestInfo, fakeReview, fakeSetTask, faking } = shimRequests({ preview, server });

  /** Commands that don't need the server, by name. */
  const local = {
    "plugin:event|listen": ({ event, handler }) => {
      listeners.set(event, [...(listeners.get(event) || []), handler]);
      return handler;
    },
    "plugin:event|unlisten": ({ event, eventId }) => {
      listeners.set(event, (listeners.get(event) || []).filter((id) => id !== eventId));
      return null;
    },
    "plugin:app|version": () => window.__PREVIEW_VERSION__ || "preview",
    "plugin:dialog|open": ({ options }) => pick(options),
    "plugin:dialog|save": ({ options }) => pick(options),
    "plugin:opener|open_url": ({ url }) => {
      preview.opened.push(url);
      window.open(url, "_blank", "noopener");
      return null;
    },
    "plugin:opener|reveal_item_in_dir": (args) => {
      preview.opened.push(`reveal:${JSON.stringify(args)}`);
      console.info("Reveal in the file manager:", args);
      return null;
    },
    "plugin:notification|is_permission_granted": () => true,
    "plugin:notification|request_permission": () => "granted",
    "plugin:notification|notify": ({ options }) => {
      preview.notified.push(options);
      console.info("Notification:", options);
      return null;
    },
    "plugin:window|is_maximized": () => false,
    "plugin:window|set_progress_bar": ({ value }) => {
      preview.taskbar = value;
    },
    "plugin:webview|set_webview_zoom": ({ value }) => {
      document.documentElement.style.zoom = String(value);
      return null;
    },
    // Loaded again after its page's process stopped, once, when a step sets this and reloads.
    take_loaded_again: () => {
      const again = sessionStorage.getItem("preview.loadedAgain") !== null;
      sessionStorage.removeItem("preview.loadedAgain");
      return again;
    },
    check_for_update: () => (preview.update ? { ...preview.update, ready: Boolean(preview.downloaded) } : null),
    updated_by: () => preview.updatedBy,
    download_update: downloadUpdate,
    restart_to_update: restartToUpdate,
    stop_update_restart: () => {
      preview.stopRestart = true;
      return null;
    },
    issues: (args) => (preview.issues ? preview.issues.all.filter((issue) => args.keys.includes(issue.key)) : server("issues", args)),
    my_issues: (args) => (preview.issues ? preview.issues.all.filter((issue) => preview.issues.mine.includes(issue.key)) : server("my_issues", args)),
    tracker_status: (args) => (preview.issues ? { signedIn: Boolean(preview.issues.user), user: preview.issues.user ?? null } : server("tracker_status", args)),
    tracker_sign_in: (args) => (preview.issues ? ((preview.issues.user = "Maya Chen"), { signedIn: true, user: "Maya Chen" }) : server("tracker_sign_in", args)),
    // `signOutFails`: what git's credential helper says when it can't forget the key.
    tracker_sign_out: (args) =>
      preview.issues ? (preview.issues.signOutFails ? Promise.reject(preview.issues.signOutFails) : ((preview.issues.user = null), null)) : server("tracker_sign_out", args),
    // Writing commit messages with AI: steered by ai ({ key, models, written, delay }) when it's
    // set, for pictures; else the app's own backend (the smoke test runs a stand-in model server).
    ai_key: (args) => (preview.ai ? { kept: Boolean(preview.ai.key), ends: preview.ai.key ? preview.ai.key.slice(-4) : null } : server("ai_key", args)),
    ai_save_key: (args) => (preview.ai ? ((preview.ai.key = args.key), { kept: true, ends: args.key.slice(-4) }) : server("ai_save_key", args)),
    // `forgetFails`: what git's credential helper says when it can't forget the key.
    ai_forget_key: (args) => (preview.ai ? (preview.ai.forgetFails ? Promise.reject(preview.ai.forgetFails) : ((preview.ai.key = null), null)) : server("ai_forget_key", args)),
    ai_models: (args) => (preview.ai?.models ? structuredClone(preview.ai.models) : server("ai_models", args)),
    write_commit_message: (args) =>
      preview.ai?.written
        ? new Promise((resolve) => setTimeout(() => resolve(structuredClone(preview.ai.written)), preview.ai.delay ?? 600))
        : server("write_commit_message", args),
    pull_requests: (args) => (faking() ? structuredClone(preview.pullRequests) : server("pull_requests", args)),
    recent_requests: (args) => (preview.recentRequests !== undefined ? structuredClone(preview.recentRequests) : server("recent_requests", args)),
    pull_request_details: (args) => (faking() ? fakeDetails(args) : server("pull_request_details", args)),
    request_conversation: (args) => (faking() ? structuredClone(conversationOf(args.number)) : server("request_conversation", args)),
    comment_on_request: (args) => (faking() ? fakeComment(args) : server("comment_on_request", args)),
    set_request_task: (args) => (faking() ? fakeSetTask(args) : server("set_request_task", args)),
    review_request: (args) => (faking() ? fakeReview(args) : server("review_request", args)),
    merge_request: (args) => (faking() ? fakeMerge(args) : server("merge_request", args)),
    create_pull_request: (args) => (faking() ? fakeCreate(args) : server("create_pull_request", args)),
    new_request_info: (args) => (faking() ? fakeRequestInfo(args) : server("new_request_info", args)),
    request_changes: (args) => (faking() ? fakeRequestChanges(args) : server("request_changes", args)),
    // CI for every commit: steered by ciStates ({ "<id prefix>": "success" | "failure" | "pending" })
    // and commitChecks (what a commit's details show).
    commit_states: ({ ids }) =>
      Object.fromEntries(
        ids.flatMap((id) => {
          const state = Object.entries(preview.ciStates || {}).find(([prefix]) => id.startsWith(prefix))?.[1];
          return state ? [[id, state]] : [];
        }),
      ),
    commit_checks: () => preview.commitChecks || { checks: [], canRerun: false, site: "GitHub", forge: "github", url: null },
    // A commit's checks run by run, as graphs: steered by commitRuns.
    commit_runs: () => preview.commitRuns || { runs: [], others: [], canRerun: false, signedIn: false, site: "GitHub", forge: "github", url: null },
    change_request: (args) => (faking() ? fakeChange(args) : server("change_request", args)),
    // Running a commit's failed and cancelled checks again: what it says is steered by rerunSaid.
    rerun_failed_checks: ({ id }) => ((preview.reranChecks ??= []).push(id), preview.rerunSaid ?? "Running the failed jobs again"),
    // Why a check failed: steered by checkLog (a CheckLog), or the demo's loudness check.
    check_log: ({ url }) => ((preview.askedLogs ??= []).push(url), preview.checkLog || DEMO_CHECK_LOG),
    rerun_job: ({ url }) => ((preview.reranJobs ??= []).push(url), "Running the job again"),
    // Repositories as if they were inside WSL, when faked.
    open_repository: async (args) => {
      const snapshot = await server("open_repository", args);
      return preview.wsl ? { ...snapshot, wsl: structuredClone(preview.wsl) } : snapshot;
    },
    // A computer without git, or with an old one, when faked.
    git_install: () => preview.gitInstall ?? server("git_install", {}),
    look_for_git: () => preview.gitInstall ?? server("look_for_git", {}),
    install_command_line_tools: () => ((preview.opened ??= []).push("xcode-select --install"), null),
    github_status: (args) =>
      preview.github
        ? { account: fakeGitHubAccount(args.login), tokenRejected: false, canKeepToken: true, browserSignIn: Boolean(preview.github.browserSignIn) }
        : server("github_status", args),
    github_sign_in: (args) => (preview.github ? fakeSignIn(args.token) : server("github_sign_in", args)),
    github_sign_in_with_browser: () => (preview.github ? fakeSignIn("browser") : server("github_sign_in_with_browser", {})),
    github_sign_out: (args) => (preview.github ? fakeGitHubSignOut(args.login) : server("github_sign_out", args)),
    github_repositories: (args) =>
      preview.github
        ? fakeGitHubAccount(args.login)
          ? structuredClone(args.login && args.login !== preview.github.account?.login ? (preview.github.reposOf?.[args.login] ?? []) : (preview.github.repos ?? []))
          : []
        : server("github_repositories", args),
    // The account a repository signs in as, when faked; else the backend's (which asks no site with one account).
    repo_account: (args) => (preview.repoAccount ? fakeRepoAccount() : server("repo_account", args)),
    choose_repo_account: (args) =>
      preview.repoAccount ? { account: fakeRepoAccount(), chosen: Boolean(preview.repoAccount.chosen), access: [] } : server("choose_repo_account", args),
    repo_account_access: (args) =>
      preview.repoAccount
        ? new Promise((resolve) =>
            setTimeout(() => resolve(Object.entries(preview.repoAccount.access ?? {}).map(([user, access]) => ({ user, access }))), 300),
          )
        : server("repo_account_access", args),
    set_repo_account: (args) =>
      preview.repoAccount
        ? (Object.assign(preview.repoAccount, { user: args.account.user, chosenBy: "repository" }), fakeRepoAccount())
        : server("set_repo_account", args),
    your_forks: (args) => (preview.github ? fakeForks(args) : server("your_forks", args)),
    fork_status: ({ fork }) => (preview.github ? fakeForkStatus(fork) : server("fork_status", { fork })),
    sync_fork: ({ fork }) => (preview.github ? fakeSyncFork(fork) : server("sync_fork", { fork })),
    gitlab_status: (args) =>
      preview.gitlab
        ? { host: args.host, account: preview.gitlab.account ?? null, tokenRejected: false, canKeepToken: true, browserSignIn: Boolean(preview.gitlab.browserSignIn) }
        : server("gitlab_status", args),
    gitlab_sign_in: (args) => (preview.gitlab ? fakeGitLabSignIn(args.token) : server("gitlab_sign_in", args)),
    gitlab_sign_in_with_browser: (args) => (preview.gitlab ? fakeGitLabSignIn("browser") : server("gitlab_sign_in_with_browser", args)),
    gitlab_sign_out: (args) => (preview.gitlab ? ((preview.gitlab.account = null), null) : server("gitlab_sign_out", args)),
    gitlab_repositories: (args) => (preview.gitlab ? (preview.gitlab.account ? structuredClone(preview.gitlab.repos ?? []) : []) : server("gitlab_repositories", args)),
    forgejo_status: (args) =>
      preview.forgejo
        ? { host: args.host, account: preview.forgejo.accounts?.[args.host] ?? null, tokenRejected: false, canKeepToken: true }
        : server("forgejo_status", args),
    forgejo_sign_in: (args) => (preview.forgejo ? fakeForgejoSignIn(args) : server("forgejo_sign_in", args)),
    forgejo_sign_out: (args) => (preview.forgejo ? (delete preview.forgejo.accounts?.[args.host], null) : server("forgejo_sign_out", args)),
    bitbucket_status: () =>
      preview.bitbucket
        ? { account: preview.bitbucket.account ?? null, tokenRejected: Boolean(preview.bitbucket.tokenRejected), canKeepToken: true }
        : server("bitbucket_status", {}),
    bitbucket_sign_in: (args) => (preview.bitbucket ? fakeBitbucketSignIn(args) : server("bitbucket_sign_in", args)),
    bitbucket_sign_out: () => (preview.bitbucket ? ((preview.bitbucket.account = null), null) : server("bitbucket_sign_out", {})),
    bitbucket_repositories: () =>
      preview.bitbucket ? (preview.bitbucket.account ? structuredClone(preview.bitbucket.repos ?? []) : []) : server("bitbucket_repositories", {}),
    forgejo_repositories: (args) =>
      preview.forgejo
        ? preview.forgejo.accounts?.[args.host]
          ? structuredClone(preview.forgejo.repos?.[args.host] ?? [])
          : []
        : server("forgejo_repositories", args),
  };

  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: (callback) => {
      const id = nextCallback++;
      callbacks.set(id, callback);
      return id;
    },
    unregisterCallback: (id) => callbacks.delete(id),
    invoke: async (command, args = {}) => {
      if (local[command]) return local[command](args);
      // Menus, window buttons and the like: nothing to do in a browser.
      if (command.startsWith("plugin:")) return null;
      return server(command, args);
    },
  };
})();
