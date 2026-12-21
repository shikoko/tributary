//! Reading a Bitbucket pull request in full: its reviewers, builds, what its changes come to,
//! and whether it can be merged.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{LazyLock, Mutex};

use serde::Deserialize;
use serde_json::Value;

use crate::bitbucket::{
    Page, RawEnd, RawPullLinks, RawUser, Repo, client, explain, get, get_json, name_of,
};
use crate::error::Result;
use crate::git::{Credential, Git};
use crate::github::Forge;
use crate::requests::{Mergeable, RequestDetails, RequestState, Review, ReviewState};

#[derive(Deserialize)]
pub(super) struct RawParticipant {
    #[serde(default)]
    pub(super) user: Option<RawUser>,
    /// "PARTICIPANT" or "REVIEWER".
    #[serde(default)]
    role: String,
    #[serde(default)]
    approved: bool,
    /// "approved", "changes_requested", or none.
    #[serde(default)]
    state: Option<String>,
    /// For someone who approved or asked for changes, when.
    #[serde(default)]
    pub(super) participated_on: Option<String>,
}

impl RawParticipant {
    /// Their say: an approval, a request for changes, or (asked to review) none yet.
    pub(super) fn verdict(&self) -> Option<ReviewState> {
        match self.state.as_deref() {
            Some("approved") => Some(ReviewState::Approved),
            Some("changes_requested") => Some(ReviewState::ChangesRequested),
            _ if self.approved => Some(ReviewState::Approved),
            _ if self.role == "REVIEWER" => Some(ReviewState::Requested),
            _ => None,
        }
    }
}

#[derive(Deserialize)]
pub(super) struct RawDetails {
    id: u64,
    title: String,
    #[serde(default)]
    description: Option<String>,
    /// "OPEN", "MERGED", "DECLINED" or "SUPERSEDED".
    state: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    author: Option<RawUser>,
    source: RawEnd,
    destination: RawEnd,
    created_on: String,
    #[serde(default)]
    comment_count: u64,
    #[serde(default)]
    pub(super) participants: Vec<RawParticipant>,
    links: RawPullLinks,
}

impl RawDetails {
    fn state(&self) -> RequestState {
        match self.state.as_str() {
            "MERGED" => RequestState::Merged,
            "DECLINED" | "SUPERSEDED" => RequestState::Closed,
            _ if self.draft => RequestState::Draft,
            _ => RequestState::Open,
        }
    }
}

/// Each reviewer's say: those who answered first, then those asked who haven't.
fn latest_reviews(participants: &[RawParticipant]) -> Vec<Review> {
    let mut reviews: Vec<Review> = participants
        .iter()
        .filter_map(|participant| {
            let state = participant.verdict()?;
            let author = name_of(participant.user.as_ref());
            (!author.is_empty()).then_some(Review { author, state })
        })
        .collect();
    reviews.sort_by_key(|review| review.state == ReviewState::Requested);
    reviews
}

#[derive(Deserialize)]
struct RawMergeCheck {
    #[serde(rename = "type", default)]
    kind: String,
    /// "PASSED", "FAILED", "PENDING" or "UNKNOWN".
    #[serde(default)]
    status: String,
    #[serde(default)]
    blocking: bool,
}

/// What Bitbucket's mergeability checks say: whether its branch conflicts, or something
/// required is missing (approvals, passing builds, resolved tasks). Without a sign-in,
/// whether you may merge it says nothing.
fn mergeable(checks: &[RawMergeCheck], signed_in: bool) -> Option<Mergeable> {
    let git = checks
        .iter()
        .find(|check| check.kind == "git_mergeability_check");
    if git.is_some_and(|check| check.status == "FAILED") {
        return Some(Mergeable::Conflicts);
    }
    let blocked = checks.iter().any(|check| {
        check.blocking
            && check.status == "FAILED"
            && (signed_in || check.kind != "current_user_permission_check")
    });
    if blocked {
        return Some(Mergeable::Blocked);
    }
    if checks.iter().any(|check| check.status == "PENDING") {
        return Some(Mergeable::Checking);
    }
    (!checks.is_empty()).then_some(Mergeable::Ready)
}

#[derive(Deserialize)]
struct RawDiffStat {
    #[serde(default)]
    lines_added: u64,
    #[serde(default)]
    lines_removed: u64,
    #[serde(default)]
    old: Option<RawDiffFile>,
    #[serde(default)]
    new: Option<RawDiffFile>,
}

#[derive(Deserialize)]
struct RawDiffFile {
    #[serde(default)]
    links: Option<RawSelf>,
}

#[derive(Deserialize)]
struct RawSelf {
    #[serde(rename = "self")]
    this: crate::bitbucket::RawHref,
}

/// The commit in a file's address, like `…/src/{commit}/path`.
fn commit_in(href: &str) -> Option<String> {
    let (_, rest) = href.split_once("/src/")?;
    let commit = rest.split('/').next()?;
    (commit.len() == 40 && commit.chars().all(|c| c.is_ascii_hexdigit())).then(|| commit.to_owned())
}

/// What a pull request's changes come to: files, lines added and removed (when all the
/// files were listed), and the whole ids of the commits it's between, from the files'
/// addresses.
#[derive(Clone, Default)]
struct Changes {
    files: Option<u64>,
    additions: Option<u64>,
    deletions: Option<u64>,
    base: Option<String>,
    head: Option<String>,
}

fn changes(page: Page<RawDiffStat>) -> Changes {
    let complete = page.next.is_none();
    let files = page.size.or(Some(page.values.len() as u64));
    let additions = complete.then(|| page.values.iter().map(|stat| stat.lines_added).sum());
    let deletions = complete.then(|| page.values.iter().map(|stat| stat.lines_removed).sum());
    let side = |pick: fn(&RawDiffStat) -> Option<&RawDiffFile>| {
        page.values.iter().find_map(|stat| {
            let file = pick(stat)?;
            commit_in(&file.links.as_ref()?.this.href)
        })
    };
    Changes {
        files,
        additions,
        deletions,
        base: side(|stat| stat.old.as_ref()),
        head: side(|stat| stat.new.as_ref()),
    }
}

/// What a pull request's changes came to, by repository, number and the commits it was
/// between: they stay the same until its branch moves.
static CHANGES: LazyLock<Mutex<HashMap<String, Changes>>> = LazyLock::new(Default::default);

async fn changes_of(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    pull: &RawDetails,
) -> Changes {
    let source = pull
        .source
        .commit
        .as_ref()
        .map(|commit| commit.hash.as_str());
    let destination = pull
        .destination
        .commit
        .as_ref()
        .map(|commit| commit.hash.as_str());
    let key = format!(
        "{}#{}:{source:?}:{destination:?}",
        repo.full_name(),
        pull.id
    );
    if let Some(kept) = CHANGES.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
        return kept.clone();
    }
    let url = format!(
        "{}/pullrequests/{}/diffstat?pagelen=500&fields=next,size,values.lines_added,values.lines_removed,values.old.links.self.href,values.new.links.self.href",
        repo.api(),
        pull.id
    );
    let Some(page) = get_json::<Page<RawDiffStat>>(client, &url, sign_in).await else {
        return Changes::default();
    };
    let found = changes(page);
    CHANGES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(key, found.clone());
    found
}

/// The whole id of commit `short` (the first 12 characters, as Bitbucket gives it), when
/// it's in the repository at `local`.
fn whole_id(local: &Path, short: &str) -> Option<String> {
    if short.is_empty() || !short.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let id = Git::find(local.to_owned())
        .ok()?
        .run(&[
            "rev-parse",
            "--verify",
            "--quiet",
            &format!("{short}^{{commit}}"),
        ])
        .ok()?;
    let id = id.trim();
    (id.len() >= 40).then(|| id.to_owned())
}

/// Pull request `number` in full. `local` is the repository, to find the whole ids of the
/// commits it's between.
pub(crate) async fn details(
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
    local: &Path,
) -> Result<RequestDetails> {
    let client = client()?;
    let response = get(
        &client,
        &format!("{}/pullrequests/{number}", repo.api()),
        sign_in,
    )
    .await?;
    let status = response.status();
    if !status.is_success() {
        let body: Value = response.json().await.unwrap_or_default();
        return Err(match status.as_u16() {
            401 | 403 | 404 => format!("Bitbucket didn't show pull request #{number}: it isn't there, or this repository is private and you aren't signed in to Bitbucket.").into(),
            _ => explain(status, &body, &format!("show pull request #{number}"), sign_in.is_some()),
        });
    }
    let pull: RawDetails = response
        .json()
        .await
        .map_err(|e| format!("Couldn't read pull request #{number} ({e})"))?;
    let state = pull.state();
    let head_short = pull
        .source
        .commit
        .as_ref()
        .map(|commit| commit.hash.clone());
    let checks = match &head_short {
        Some(sha) => crate::bitbucket::ci::commit_checks(&client, repo, sign_in, sha).await,
        None => Vec::new(),
    };
    let found = changes_of(&client, repo, sign_in, &pull).await;
    let mergeable = if state == RequestState::Open {
        let url = format!(
            "{}/pullrequests/{number}/mergeability/checks?fields=values.type,values.status,values.blocking",
            repo.api()
        );
        match get_json::<Page<RawMergeCheck>>(&client, &url, sign_in).await {
            Some(page) => mergeable(&page.values, sign_in.is_some()),
            None => None,
        }
    } else {
        None
    };
    // The commits' whole ids: from here when they're fetched, else from the changes' files.
    let local = local.to_owned();
    let base_short = pull
        .destination
        .commit
        .as_ref()
        .map(|commit| commit.hash.clone());
    let (base_here, head_here) = {
        let (base, head) = (base_short.clone(), head_short.clone());
        tauri::async_runtime::spawn_blocking(move || {
            (
                base.and_then(|base| whole_id(&local, &base)),
                head.and_then(|head| whole_id(&local, &head)),
            )
        })
        .await
        .unwrap_or((None, None))
    };
    let whole = |here: Option<String>, from_files: Option<String>, short: Option<String>| {
        here.or_else(|| {
            from_files.filter(|id| {
                short
                    .as_ref()
                    .is_none_or(|short| id.starts_with(short.as_str()))
            })
        })
        .or(short)
    };
    Ok(RequestDetails {
        number: pull.id,
        title: pull.title.clone(),
        url: pull.links.html.href.clone(),
        body: pull.description.clone().unwrap_or_default(),
        author: name_of(pull.author.as_ref()),
        state,
        base: pull.destination.branch.name.clone(),
        branch: pull.source.branch.name.clone(),
        created: pull.created_on.clone(),
        additions: found.additions,
        deletions: found.deletions,
        files: found.files,
        comments: pull.comment_count,
        mergeable: mergeable.filter(|_| state == RequestState::Open),
        reviews: latest_reviews(&pull.participants),
        checks,
        forge: Forge::Bitbucket,
        base_sha: whole(base_here, found.base, base_short),
        head_sha: whole(head_here, found.head, head_short),
        auto_merge: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bitbucket::pulls::fixture;
    use serde_json::json;

    #[test]
    fn reads_an_open_pull_request() {
        // Recorded from Bitbucket: an open pull request with two reviewers and an approval.
        let pull: RawDetails = fixture(include_str!(
            "../../../tests/bitbucket/pullrequest-open.json"
        ));
        assert_eq!(pull.state(), RequestState::Open);
        assert_eq!(pull.source.branch.name, "issue/ATLAS-212-reviewers");
        assert_eq!(pull.destination.branch.name, "master");
        let reviews: Vec<(String, ReviewState)> = latest_reviews(&pull.participants)
            .into_iter()
            .map(|review| (review.author, review.state))
            .collect();
        assert_eq!(
            reviews,
            [
                ("Maya Chen".into(), ReviewState::Approved),
                ("Lena Ortiz".into(), ReviewState::Requested),
                ("Sam Okafor".into(), ReviewState::Requested),
            ]
        );
        // Merged, and declined.
        let merged: RawDetails = fixture(include_str!(
            "../../../tests/bitbucket/pullrequest-merged.json"
        ));
        assert_eq!(merged.state(), RequestState::Merged);
        let declined: RawDetails = fixture(include_str!(
            "../../../tests/bitbucket/pullrequest-declined.json"
        ));
        assert_eq!(declined.state(), RequestState::Closed);
    }

    #[test]
    fn reads_requests_for_changes_and_drafts() {
        let mut pull: Value = fixture(include_str!(
            "../../../tests/bitbucket/pullrequest-open.json"
        ));
        pull["participants"][2]["state"] = json!("changes_requested");
        pull["participants"][2]["participated_on"] = json!("2026-12-08T09:00:00+00:00");
        pull["draft"] = json!(true);
        let pull: RawDetails = serde_json::from_value(pull).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(pull.state(), RequestState::Draft);
        let reviews = latest_reviews(&pull.participants);
        assert_eq!(reviews[1].author, "Lena Ortiz");
        assert_eq!(reviews[1].state, ReviewState::ChangesRequested);
    }

    #[test]
    fn says_whether_it_can_be_merged() {
        // Recorded from Bitbucket, without signing in: one task isn't resolved yet.
        let page: Page<RawMergeCheck> = fixture(include_str!(
            "../../../tests/bitbucket/mergeability-checks.json"
        ));
        assert_eq!(mergeable(&page.values, false), Some(Mergeable::Blocked));
        let check = |kind: &str, status: &str, blocking: bool| RawMergeCheck {
            kind: kind.into(),
            status: status.into(),
            blocking,
        };
        // Not signed in, you may not merge it: that's no reason it can't be.
        let mut checks = vec![
            check("pullrequest_state_check", "PASSED", false),
            check("current_user_permission_check", "FAILED", true),
            check("git_mergeability_check", "PASSED", false),
        ];
        assert_eq!(mergeable(&checks, false), Some(Mergeable::Ready));
        assert_eq!(mergeable(&checks, true), Some(Mergeable::Blocked));
        checks[2] = check("git_mergeability_check", "FAILED", true);
        assert_eq!(mergeable(&checks, false), Some(Mergeable::Conflicts));
        checks[2] = check("git_mergeability_check", "PENDING", false);
        assert_eq!(mergeable(&checks, false), Some(Mergeable::Checking));
        assert_eq!(mergeable(&[], false), None);
    }

    #[test]
    fn reads_what_the_changes_come_to() {
        // Recorded from Bitbucket: one file changed, a line added and one removed.
        let page: Page<RawDiffStat> =
            fixture(include_str!("../../../tests/bitbucket/diffstat.json"));
        let found = changes(page);
        assert_eq!(
            (found.files, found.additions, found.deletions),
            (Some(1), Some(1), Some(1))
        );
        assert_eq!(
            found.base.as_deref(),
            Some("d3d92ee74d85d920f1e62cb915e6ae29f876a425")
        );
        assert_eq!(
            found.head.as_deref(),
            Some("019117301360bbffee9f4560adbc56d7026e6246")
        );
        // More files than one page: the lines can't be counted.
        let partial: Page<RawDiffStat> = serde_json::from_value(json!({
            "values": [{"lines_added": 3, "lines_removed": 0}], "size": 812, "next": "https://api.bitbucket.org/2.0/…?page=2"
        }))
        .unwrap_or_else(|e| panic!("{e}"));
        let found = changes(partial);
        assert_eq!((found.files, found.additions), (Some(812), None));
        assert_eq!(
            commit_in("https://api.bitbucket.org/2.0/repositories/a/b/src/abc/x"),
            None
        );
    }
}
