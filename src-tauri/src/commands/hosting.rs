//! Commands for the sites repositories are on: signing in, pull requests and their
//! reviews, checks, issues and trackers, forks, releases, and which account a repository
//! uses.

use std::path::PathBuf;

use crate::actions;
use crate::error::Result;
use crate::{accounts, bitbucket, forgejo, forks, github, repo_account};

use super::blocking;

/// Change an open pull (or merge) request: ready or a draft, more reviewers, auto-merge.
#[tauri::command]
pub async fn change_request(
    path: String,
    number: u64,
    change: crate::requests::RequestChange,
) -> Result<String> {
    crate::requests::change_request(&PathBuf::from(path), number, change).await
}

/// The CI state of each of `ids` (on GitHub or GitLab) that has one.
#[tauri::command]
pub async fn commit_states(
    path: String,
    ids: Vec<String>,
) -> Result<std::collections::HashMap<String, crate::github::CheckState>> {
    crate::ci::commit_states(&PathBuf::from(path), ids).await
}

/// A commit's checks (GitHub) or latest pipeline's jobs (GitLab).
#[tauri::command]
pub async fn commit_checks(path: String, id: String) -> Result<crate::ci::CommitChecks> {
    crate::ci::commit_checks(&PathBuf::from(path), id).await
}

/// A commit's CI run by run, with each run's jobs in groups and which waits for which.
#[tauri::command]
pub async fn commit_runs(path: String, id: String) -> Result<crate::ci::CommitRuns> {
    crate::ci::commit_runs(&PathBuf::from(path), id).await
}

/// Run a commit's failed checks again.
#[tauri::command]
pub async fn rerun_failed_checks(path: String, id: String) -> Result<String> {
    crate::ci::rerun_failed(&PathBuf::from(path), id).await
}

/// Why a check failed: its job's steps, and the end of the failed step's log.
#[tauri::command]
pub async fn check_log(path: String, url: String) -> Result<crate::ci_log::CheckLog> {
    crate::ci_log::check_log(&PathBuf::from(path), url).await
}

/// Run a check's job again.
#[tauri::command]
pub async fn rerun_job(path: String, url: String) -> Result<String> {
    crate::ci_log::rerun_job(&PathBuf::from(path), url).await
}

/// What went into `to` since `from` (the tag before it when None).
#[tauri::command]
pub async fn release_notes(
    path: String,
    to: String,
    from: Option<String>,
) -> Result<actions::ReleaseNotes> {
    blocking(move || actions::release_notes(&PathBuf::from(path), &to, from.as_deref())).await
}

/// Publish a release for a tag on the repository's site; returns its page.
#[tauri::command]
pub async fn publish_release(
    path: String,
    tag: String,
    title: String,
    notes: String,
) -> Result<String> {
    crate::requests::publish_release(&PathBuf::from(path), tag, title, notes).await
}

/// Who owns each of `files`, by the repository's CODEOWNERS (empty without one).
#[tauri::command]
pub async fn code_owners(
    path: String,
    files: Vec<String>,
) -> Result<Vec<crate::codeowners::FileOwners>> {
    blocking(move || {
        let path = PathBuf::from(path);
        let top = crate::repo::discover(&path)
            .ok()
            .and_then(|repo| repo.workdir().map(PathBuf::from))
            .unwrap_or(path);
        Ok(crate::codeowners::owners_of(&top, &files))
    })
    .await
}

/// The pull or merge requests opened or updated lately, newest first.
#[tauri::command]
pub async fn recent_requests(path: String) -> Result<Vec<crate::requests::RecentRequest>> {
    crate::requests::recent_requests(&PathBuf::from(path)).await
}

/// The open pull requests on the repository's GitHub remote, or merge requests on its
/// GitLab one.
#[tauri::command]
pub async fn pull_requests(path: String) -> Result<Vec<github::PullRequest>> {
    github::open_requests(&PathBuf::from(path)).await
}

/// What opening a pull request needs: the branches to merge into, and whether git has a token.
#[tauri::command]
pub async fn new_request_info(
    path: String,
    branch: String,
    local: Option<String>,
) -> Result<crate::requests::NewRequestInfo> {
    crate::requests::new_request_info(&PathBuf::from(path), branch, local).await
}

/// What a new pull request would bring into another branch than the one suggested: its
/// commits, and who owns the files they change.
#[tauri::command]
pub async fn request_changes(
    path: String,
    remote: String,
    branch: String,
    local: Option<String>,
    base: String,
) -> Result<crate::requests::RequestChanges> {
    crate::requests::request_changes(&PathBuf::from(path), remote, branch, local, base).await
}

/// Open a pull request (GitHub) or merge request (GitLab).
#[tauri::command]
pub async fn create_pull_request(
    path: String,
    request: crate::requests::NewRequest,
) -> Result<github::PullRequest> {
    crate::requests::create_request(&PathBuf::from(path), request).await
}

/// A pull (or merge) request's description, reviews and checks.
#[tauri::command]
pub async fn pull_request_details(
    path: String,
    number: u64,
) -> Result<crate::requests::RequestDetails> {
    crate::requests::request_details(&PathBuf::from(path), number).await
}

/// A pull (or merge) request's conversation, and how it can be merged.
#[tauri::command]
pub async fn request_conversation(
    path: String,
    number: u64,
) -> Result<crate::reviews::Conversation> {
    crate::reviews::conversation(&PathBuf::from(path), number).await
}

/// Tick a pull request's task off, or mark it not done again (Bitbucket's).
#[tauri::command]
pub async fn set_request_task(
    path: String,
    number: u64,
    task: u64,
    done: bool,
) -> Result<crate::reviews::Task> {
    crate::reviews::set_task(&PathBuf::from(path), number, task, done).await
}

/// Comment on a request, or reply in one of its threads.
#[tauri::command]
pub async fn comment_on_request(
    path: String,
    number: u64,
    body: String,
    thread: Option<String>,
) -> Result<String> {
    crate::reviews::comment(&PathBuf::from(path), number, body, thread).await
}

/// Approve a request, ask for changes, or comment on it as a review.
#[tauri::command]
pub async fn review_request(
    path: String,
    number: u64,
    verdict: crate::reviews::ReviewVerdict,
    body: String,
) -> Result<String> {
    crate::reviews::review(&PathBuf::from(path), number, verdict, body).await
}

/// The issues `keys` mentions (like "FEAST-12", or "#12") in the repository's tracker.
#[tauri::command]
pub async fn issues(
    path: String,
    tracker: crate::issues::Tracker,
    keys: Vec<String>,
) -> Result<Vec<crate::issues::Issue>> {
    crate::issues::issues(&PathBuf::from(path), &tracker, &keys).await
}

/// The open issues assigned to you in the repository's tracker.
#[tauri::command]
pub async fn my_issues(
    path: String,
    tracker: crate::issues::Tracker,
) -> Result<Vec<crate::issues::Issue>> {
    crate::issues::my_issues(&PathBuf::from(path), &tracker).await
}

/// Whether you're signed in to the tracker.
#[tauri::command]
pub async fn tracker_status(
    path: String,
    tracker: crate::issues::Tracker,
) -> Result<crate::issues::TrackerStatus> {
    crate::issues::tracker_status(&PathBuf::from(path), &tracker).await
}

/// Sign in to Jira or Linear: the key is checked, then kept by git's credential helper.
#[tauri::command]
pub async fn tracker_sign_in(
    tracker: crate::issues::Tracker,
    user: String,
    token: String,
) -> Result<crate::issues::TrackerStatus> {
    crate::issues::tracker_sign_in(&tracker, &user, &token).await
}

/// Forget Jira's or Linear's key.
#[tauri::command]
pub async fn tracker_sign_out(tracker: crate::issues::Tracker) -> Result<()> {
    blocking(move || crate::issues::tracker_sign_out(&tracker)).await
}

/// Merge a request on its site.
#[tauri::command]
pub async fn merge_request(
    path: String,
    number: u64,
    options: crate::reviews::MergeRequestOptions,
) -> Result<String> {
    crate::reviews::merge(&PathBuf::from(path), number, options).await
}

/// Who's signed in to GitHub as `login` (or, without one, as the account git uses when
/// nothing else says), going by the token git keeps, and how one can sign in.
#[tauri::command]
pub async fn github_status(login: Option<String>) -> Result<github::account::GitHubStatus> {
    github::account::status(login.as_deref()).await
}

/// Sign in to GitHub with a personal access token, kept by git's credential helper.
#[tauri::command]
pub async fn github_sign_in(token: String) -> Result<github::account::Account> {
    github::account::sign_in_with_token(&token).await
}

/// Sign in to GitHub in the browser, with Git Credential Manager.
#[tauri::command]
pub async fn github_sign_in_with_browser() -> Result<github::account::Account> {
    github::account::sign_in_with_browser().await
}

/// Forget the GitHub token git keeps for `login`, leaving your other accounts.
#[tauri::command]
pub async fn github_sign_out(login: String) -> Result<()> {
    blocking(move || github::account::sign_out(&login)).await
}

/// Your repositories on GitHub, as `login` (or the account git uses when nothing else says),
/// to clone one from a list (none when you aren't signed in).
#[tauri::command]
pub async fn github_repositories(login: Option<String>) -> Result<Vec<accounts::AccountRepo>> {
    accounts::github_repositories(login.as_deref()).await
}

/// Your forks on GitHub, on the GitLab server `gitlab` and on the Forgejo servers
/// `forgejo`, by server (none on one you aren't signed in to).
#[tauri::command]
pub async fn your_forks(gitlab: String, forgejo: Vec<String>) -> Result<forks::Forks> {
    forks::forks(&gitlab, &forgejo).await
}

/// How a fork's branch compares with its original's: the original's new commits, and its own.
#[tauri::command]
pub async fn fork_status(fork: forks::Fork) -> Result<forks::ForkStatus> {
    forks::status(&fork).await
}

/// Sync a fork's branch with its original: on its server when it can, else with git.
#[tauri::command]
pub async fn sync_fork(fork: forks::Fork) -> Result<forks::ForkSync> {
    forks::sync(&fork).await
}

/// Who's signed in to a GitLab server as `user` (or, without one, as the account git uses
/// when nothing else says), going by the token git keeps, and how one can sign in.
#[tauri::command]
pub async fn gitlab_status(host: String, user: Option<String>) -> Result<accounts::GitLabStatus> {
    accounts::gitlab_status(&host, user.as_deref()).await
}

/// Sign in to a GitLab server with a personal access token, kept by git's credential helper.
#[tauri::command]
pub async fn gitlab_sign_in(host: String, token: String) -> Result<accounts::GitLabAccount> {
    accounts::gitlab_sign_in(&host, &token).await
}

/// Sign in to a GitLab server in the browser, with Git Credential Manager.
#[tauri::command]
pub async fn gitlab_sign_in_with_browser(host: String) -> Result<accounts::GitLabAccount> {
    accounts::gitlab_sign_in_with_browser(&host).await
}

/// Forget the token git keeps for a GitLab server as `user`, leaving your other accounts.
#[tauri::command]
pub async fn gitlab_sign_out(host: String, user: String) -> Result<()> {
    blocking(move || accounts::gitlab_sign_out(&host, &user)).await
}

/// Your projects on a GitLab server, as `user` (or the account git uses when nothing else
/// says), to clone one from a list (none when you aren't signed in).
#[tauri::command]
pub async fn gitlab_repositories(
    host: String,
    user: Option<String>,
) -> Result<Vec<accounts::AccountRepo>> {
    accounts::gitlab_repositories(&host, user.as_deref()).await
}

/// Who's signed in to Codeberg or another Forgejo server as `user` (or, without one, as the
/// account git uses when nothing else says), going by what git keeps for it.
#[tauri::command]
pub async fn forgejo_status(
    host: String,
    user: Option<String>,
) -> Result<forgejo::account::ForgejoStatus> {
    forgejo::account::status(&host, user.as_deref()).await
}

/// Sign in to Codeberg or another Forgejo server with an access token, kept by git's
/// credential helper.
#[tauri::command]
pub async fn forgejo_sign_in(
    host: String,
    token: String,
) -> Result<forgejo::account::ForgejoAccount> {
    forgejo::account::sign_in(&host, &token).await
}

/// Forget the sign-in git keeps for a Forgejo server as `user`, leaving your other accounts.
#[tauri::command]
pub async fn forgejo_sign_out(host: String, user: String) -> Result<()> {
    blocking(move || forgejo::account::sign_out(&host, &user)).await
}

/// Your repositories on a Forgejo server, as `user` (or the account git uses when nothing
/// else says), to clone one from a list (none when you aren't signed in).
#[tauri::command]
pub async fn forgejo_repositories(
    host: String,
    user: Option<String>,
) -> Result<Vec<accounts::AccountRepo>> {
    forgejo::account::repositories(&host, user.as_deref()).await
}

/// Who's signed in to Bitbucket as the Atlassian account `email` (or, without one, as the
/// account git uses when nothing else says), going by what git keeps for its API.
#[tauri::command]
pub async fn bitbucket_status(
    email: Option<String>,
) -> Result<bitbucket::account::BitbucketStatus> {
    bitbucket::account::status(email.as_deref()).await
}

/// Sign in to Bitbucket with an Atlassian account's email and an API token, kept by git's
/// credential helper for the API and for git.
#[tauri::command]
pub async fn bitbucket_sign_in(
    email: String,
    token: String,
) -> Result<bitbucket::account::BitbucketAccount> {
    bitbucket::account::sign_in(&email, &token).await
}

/// Forget the sign-ins git keeps for Bitbucket as the Atlassian account `email` (and, for
/// git, as `username`), leaving your other accounts.
#[tauri::command]
pub async fn bitbucket_sign_out(email: String, username: Option<String>) -> Result<()> {
    blocking(move || bitbucket::account::sign_out(&email, username.as_deref())).await
}

/// Your repositories on Bitbucket, in each of your workspaces, as the Atlassian account
/// `email` (or the account git uses when nothing else says), to clone one from a list (none
/// when you aren't signed in).
#[tauri::command]
pub async fn bitbucket_repositories(email: Option<String>) -> Result<Vec<accounts::AccountRepo>> {
    bitbucket::account::repositories(email.as_deref()).await
}

/// Which of your accounts the repository signs in as on its site, and where that's chosen
/// (none when its remotes aren't on a site Tributary knows).
#[tauri::command]
pub async fn repo_account(path: String) -> Result<Option<repo_account::RepoAccount>> {
    blocking(move || repo_account::account(&PathBuf::from(path))).await
}

/// When the repository doesn't choose which account it signs in as, and you're signed in to
/// more than one of `accounts` on its site, choose the one that can push to it, in its
/// settings.
#[tauri::command]
pub async fn choose_repo_account(
    path: String,
    accounts: Vec<repo_account::KnownAccount>,
) -> Result<Option<repo_account::ChosenAccount>> {
    repo_account::choose(&PathBuf::from(path), &accounts).await
}

/// What each of `accounts` on the repository's site may do in it, as the site says.
#[tauri::command]
pub async fn repo_account_access(
    path: String,
    accounts: Vec<repo_account::KnownAccount>,
) -> Result<Vec<repo_account::AccountAccess>> {
    repo_account::access(&PathBuf::from(path), &accounts).await
}

/// Sign in to the repository as `account` from now on (in its settings, and in its remote's
/// address when that names an account).
#[tauri::command]
pub async fn set_repo_account(
    path: String,
    account: repo_account::KnownAccount,
) -> Result<repo_account::RepoAccount> {
    blocking(move || repo_account::set(&PathBuf::from(path), &account)).await
}
