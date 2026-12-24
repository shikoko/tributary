//! Merging a pull request on a Forgejo server, the ways its repository allows.

use serde::Deserialize;
use serde_json::{Value, json};

use super::super::{Repo, send};
use crate::error::Result;
use crate::git::Credential;
use crate::reviews::{MergeMethod, MergeRequestOptions};

#[derive(Deserialize)]
pub(super) struct RawMergeSettings {
    #[serde(default = "yes")]
    allow_merge_commits: bool,
    #[serde(default = "yes")]
    allow_squash_merge: bool,
    #[serde(default = "yes")]
    allow_rebase: bool,
    #[serde(default)]
    default_merge_style: Option<String>,
}

/// When the repository's settings can't be read: every way, and the server says no to the
/// ones it doesn't allow.
impl Default for RawMergeSettings {
    fn default() -> Self {
        Self {
            allow_merge_commits: true,
            allow_squash_merge: true,
            allow_rebase: true,
            default_merge_style: None,
        }
    }
}

fn yes() -> bool {
    true
}

/// The ways the repository lets a pull request be merged, its default first.
pub(super) fn merge_methods(settings: &RawMergeSettings) -> Vec<MergeMethod> {
    let mut methods: Vec<MergeMethod> = [
        (settings.allow_merge_commits, MergeMethod::Merge),
        (settings.allow_squash_merge, MergeMethod::Squash),
        (settings.allow_rebase, MergeMethod::Rebase),
    ]
    .into_iter()
    .filter_map(|(allowed, method)| allowed.then_some(method))
    .collect();
    let default = match settings.default_merge_style.as_deref() {
        Some("squash") => Some(MergeMethod::Squash),
        Some("rebase") => Some(MergeMethod::Rebase),
        Some("merge") => Some(MergeMethod::Merge),
        _ => None,
    };
    if let Some(index) = methods.iter().position(|method| Some(*method) == default) {
        let method = methods.remove(index);
        methods.insert(0, method);
    }
    methods
}

/// What to send to merge a pull request.
fn merge_payload(options: &MergeRequestOptions) -> Value {
    let mut payload = json!({
        "Do": match options.method {
            MergeMethod::Merge => "merge",
            MergeMethod::Squash => "squash",
            MergeMethod::Rebase => "rebase",
            // Turned away before: only Bitbucket has them.
            MergeMethod::FastForward | MergeMethod::SquashFastForward | MergeMethod::RebaseMerge => {
                "merge"
            }
        },
        "delete_branch_after_merge": options.delete_branch,
    });
    if !options.title.trim().is_empty() && options.method != MergeMethod::Rebase {
        payload["MergeTitleField"] = json!(options.title.trim());
        payload["MergeMessageField"] = json!(options.message.trim());
    }
    payload
}

/// Merge pull request `number`, and delete its branch if asked.
pub(crate) async fn merge(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    options: &MergeRequestOptions,
) -> Result<String> {
    send(
        repo,
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pulls/{number}/merge", repo.api()),
        merge_payload(options),
        "merge it",
    )
    .await?;
    Ok(format!(
        "Merged #{number}{}",
        if options.delete_branch {
            " and deleted its branch"
        } else {
            ""
        }
    ))
}

#[cfg(test)]
mod tests;
