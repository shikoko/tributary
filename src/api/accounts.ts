// Your repositories on GitHub, GitLab, Forgejo servers like Codeberg and Bitbucket, and
// signing in to GitLab, Forgejo servers and Bitbucket (GitHub's sign-in is in ./github).
// Tokens are git's: its credential helper keeps them, never Tributary.
import { invoke } from "./invoke";
import type { AccountRepo, BitbucketAccount, BitbucketStatus, ForgejoAccount, ForgejoStatus, Fork, ForkCommit, ForkForge, ForkParent, Forks, ForkStatus, ForkSync, GitLabAccount, GitLabStatus, ServerForks, SyncBy, SyncOutcome } from "./generated";
export type { AccountRepo, BitbucketAccount, BitbucketStatus, ForgejoAccount, ForgejoStatus, Fork, ForkCommit, ForkForge, ForkParent, Forks, ForkStatus, ForkSync, GitLabAccount, GitLabStatus, ServerForks, SyncBy, SyncOutcome };

/** Your repositories on GitHub, the most recently pushed first (none when you aren't signed in). */
export function gitHubRepositories(): Promise<AccountRepo[]> {
  return invoke("github_repositories");
}

/** Your forks on GitHub, on the GitLab server `gitlab` and on the Forgejo servers `forgejo`, by server (none where you aren't signed in). */
export function yourForks(gitlab: string, forgejo: string[]): Promise<Forks> {
  return invoke("your_forks", { gitlab, forgejo });
}

/** How a fork's branch compares with its original's: the original's new commits, and its own. */
export function forkStatus(fork: Fork): Promise<ForkStatus> {
  return invoke("fork_status", { fork });
}

/** Sync a fork's branch with its original: on its server when it can (GitHub, Forgejo), else with git. */
export function syncFork(fork: Fork): Promise<ForkSync> {
  return invoke("sync_fork", { fork });
}

export function gitLabStatus(host: string): Promise<GitLabStatus> {
  return invoke("gitlab_status", { host });
}

export function signInToGitLab(host: string, token: string): Promise<GitLabAccount> {
  return invoke("gitlab_sign_in", { host, token });
}

export function signInToGitLabWithBrowser(host: string): Promise<GitLabAccount> {
  return invoke("gitlab_sign_in_with_browser", { host });
}

export function signOutOfGitLab(host: string): Promise<void> {
  return invoke("gitlab_sign_out", { host });
}

/** Your projects on a GitLab server, the most recently active first (none when you aren't signed in). */
export function gitLabRepositories(host: string): Promise<AccountRepo[]> {
  return invoke("gitlab_repositories", { host });
}

/** Who's signed in to a Forgejo server, like codeberg.org. */
export function forgejoStatus(host: string): Promise<ForgejoStatus> {
  return invoke("forgejo_status", { host });
}

export function signInToForgejo(host: string, token: string): Promise<ForgejoAccount> {
  return invoke("forgejo_sign_in", { host, token });
}

export function signOutOfForgejo(host: string): Promise<void> {
  return invoke("forgejo_sign_out", { host });
}

/** Your repositories on a Forgejo server, the most recently changed first (none when you aren't signed in). */
export function forgejoRepositories(host: string): Promise<AccountRepo[]> {
  return invoke("forgejo_repositories", { host });
}

/** Who's signed in to Bitbucket. */
export function bitbucketStatus(): Promise<BitbucketStatus> {
  return invoke("bitbucket_status");
}

/** Sign in to Bitbucket with your Atlassian account's email and an API token. */
export function signInToBitbucket(email: string, token: string): Promise<BitbucketAccount> {
  return invoke("bitbucket_sign_in", { email, token });
}

export function signOutOfBitbucket(): Promise<void> {
  return invoke("bitbucket_sign_out");
}

/** Your repositories in your Bitbucket workspaces, the most recently changed first (none when you aren't signed in). */
export function bitbucketRepositories(): Promise<AccountRepo[]> {
  return invoke("bitbucket_repositories");
}
