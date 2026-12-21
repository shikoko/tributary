//! Merging a Bitbucket pull request: the ways its branch may merge, and following a merge
//! Bitbucket finishes by itself.

use std::sync::LazyLock;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{Value, json};

use crate::bitbucket::{Kept, Repo, api, client, encode, explain, get, get_json, send};
use crate::error::Result;
use crate::git::Credential;
use crate::reviews::{MergeMethod, MergeRequestOptions};

/// How long a merge that Bitbucket finishes by itself is followed, and how often.
const MERGE_WAIT: Duration = Duration::from_secs(60);
const MERGE_POLL: Duration = Duration::from_secs(2);
/// A branch's merge strategies are asked for again after this long.
const STRATEGIES_HOLD: Duration = Duration::from_secs(10 * 60);

/// Bitbucket's merge strategies, as Tributary names them.
fn method(strategy: &str) -> Option<MergeMethod> {
    match strategy {
        "merge_commit" => Some(MergeMethod::Merge),
        "squash" => Some(MergeMethod::Squash),
        "fast_forward" => Some(MergeMethod::FastForward),
        "squash_fast_forward" => Some(MergeMethod::SquashFastForward),
        "rebase_fast_forward" => Some(MergeMethod::Rebase),
        "rebase_merge" => Some(MergeMethod::RebaseMerge),
        _ => None,
    }
}

fn strategy(method: MergeMethod) -> &'static str {
    match method {
        MergeMethod::Merge => "merge_commit",
        MergeMethod::Squash => "squash",
        MergeMethod::FastForward => "fast_forward",
        MergeMethod::SquashFastForward => "squash_fast_forward",
        MergeMethod::Rebase => "rebase_fast_forward",
        MergeMethod::RebaseMerge => "rebase_merge",
    }
}

#[derive(Deserialize)]
pub(super) struct RawStrategies {
    #[serde(default)]
    merge_strategies: Vec<String>,
    #[serde(default)]
    default_merge_strategy: Option<String>,
}

/// The ways a branch lets pull requests into it be merged, its default first.
pub(super) fn merge_methods(raw: &RawStrategies) -> Vec<MergeMethod> {
    let mut methods: Vec<MergeMethod> = raw
        .merge_strategies
        .iter()
        .filter_map(|each| method(each))
        .collect();
    if methods.is_empty() {
        // Not said: the ones every repository has.
        methods = vec![
            MergeMethod::Merge,
            MergeMethod::Squash,
            MergeMethod::FastForward,
        ];
    }
    let default = raw.default_merge_strategy.as_deref().and_then(method);
    if let Some(index) = methods.iter().position(|each| Some(*each) == default) {
        let first = methods.remove(index);
        methods.insert(0, first);
    }
    methods
}

/// Each branch's merge strategies, by repository and branch, and when they were asked.
static STRATEGIES: Kept<String, Vec<MergeMethod>> = LazyLock::new(Default::default);

pub(super) async fn merge_methods_of(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    branch: &str,
) -> Vec<MergeMethod> {
    let key = format!("{}:{branch}", repo.full_name());
    if let Some((at, kept)) = STRATEGIES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&key)
        && at.elapsed() < STRATEGIES_HOLD
    {
        return kept.clone();
    }
    let url = format!(
        "{}/refs/branches/{}?fields=merge_strategies,default_merge_strategy",
        repo.api(),
        encode(branch)
    );
    let raw = get_json::<RawStrategies>(client, &url, sign_in)
        .await
        .unwrap_or(RawStrategies {
            merge_strategies: Vec::new(),
            default_merge_strategy: None,
        });
    let methods = merge_methods(&raw);
    STRATEGIES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(key, (Instant::now(), methods.clone()));
    methods
}

/// The methods that make no commit of their own, so take no message.
fn takes_message(method: MergeMethod) -> bool {
    !matches!(method, MergeMethod::FastForward | MergeMethod::Rebase)
}

/// What to send to merge a pull request.
fn merge_payload(options: &MergeRequestOptions) -> Value {
    let mut payload = json!({
        "type": "pullrequest",
        "merge_strategy": strategy(options.method),
        "close_source_branch": options.delete_branch,
    });
    let title = options.title.trim();
    if takes_message(options.method) && !title.is_empty() {
        let message = options.message.trim();
        payload["message"] = json!(if message.is_empty() {
            title.to_owned()
        } else {
            format!("{title}\n\n{message}")
        });
    }
    payload
}

#[derive(Deserialize)]
struct RawTask {
    #[serde(default)]
    task_status: String,
    #[serde(default)]
    queued_pullrequest: Option<Value>,
}

/// Merge pull request `number`, and delete its branch if asked. A merge that takes a while,
/// or goes into the branch's merge queue, is followed for a minute.
pub(crate) async fn merge(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    options: &MergeRequestOptions,
) -> Result<String> {
    let sent = send(
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pullrequests/{number}/merge", repo.api()),
        merge_payload(options),
        "merge it",
    )
    .await?;
    let merged = format!(
        "Merged #{number}{}",
        if options.delete_branch {
            " and deleted its branch"
        } else {
            ""
        }
    );
    if sent.status != reqwest::StatusCode::ACCEPTED {
        return Ok(merged);
    }
    let Some(location) = sent.location.filter(|url| url.starts_with(&api().root)) else {
        return Ok(format!("Bitbucket is merging #{number}"));
    };
    let client = client()?;
    let deadline = Instant::now() + MERGE_WAIT;
    let mut queued = false;
    while Instant::now() < deadline {
        tokio_sleep(MERGE_POLL).await;
        let response = get(&client, &location, Some(sign_in)).await?;
        let status = response.status();
        let body: Value = response.json().await.unwrap_or_default();
        if !status.is_success() {
            return Err(explain(status, &body, "merge it", true));
        }
        let task: RawTask = serde_json::from_value(body).unwrap_or(RawTask {
            task_status: String::new(),
            queued_pullrequest: None,
        });
        match task.task_status.as_str() {
            "SUCCESS" => return Ok(merged),
            "PENDING" if task.queued_pullrequest.is_some() => queued = true,
            _ => {}
        }
    }
    Ok(if queued {
        format!("#{number} is in its branch's merge queue on Bitbucket")
    } else {
        format!("Bitbucket is still merging #{number}")
    })
}

/// Wait `time` without holding a thread.
async fn tokio_sleep(time: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(time)).await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bitbucket::pulls::fixture;

    #[test]
    fn offers_the_ways_the_branch_merges() {
        // Recorded from Bitbucket: every strategy, squash by default.
        let raw: RawStrategies = fixture(include_str!("../../../tests/bitbucket/branch.json"));
        assert_eq!(
            merge_methods(&raw),
            [
                MergeMethod::Squash,
                MergeMethod::Merge,
                MergeMethod::FastForward,
                MergeMethod::SquashFastForward,
                MergeMethod::Rebase,
                MergeMethod::RebaseMerge,
            ]
        );
        let unsaid = RawStrategies {
            merge_strategies: vec!["merge_commit".into(), "something_new".into()],
            default_merge_strategy: Some("something_new".into()),
        };
        assert_eq!(merge_methods(&unsaid), [MergeMethod::Merge]);
        for each in [
            MergeMethod::Merge,
            MergeMethod::Squash,
            MergeMethod::FastForward,
            MergeMethod::SquashFastForward,
            MergeMethod::Rebase,
            MergeMethod::RebaseMerge,
        ] {
            assert_eq!(method(strategy(each)), Some(each));
        }
        assert_eq!(encode("feature/tags & more"), "feature/tags%20%26%20more");
    }

    #[test]
    fn merges_as_asked() {
        let options = |method| MergeRequestOptions {
            method,
            title: "Add tags (#12)".into(),
            message: "Tags in the sidebar.".into(),
            delete_branch: true,
        };
        let squash = merge_payload(&options(MergeMethod::Squash));
        assert_eq!(squash["merge_strategy"], "squash");
        assert_eq!(squash["message"], "Add tags (#12)\n\nTags in the sidebar.");
        assert_eq!(squash["close_source_branch"], true);
        // Fast-forwarding makes no commit of its own to name.
        let forward = merge_payload(&options(MergeMethod::FastForward));
        assert_eq!(forward["merge_strategy"], "fast_forward");
        assert!(forward.get("message").is_none());
        let rebase = merge_payload(&options(MergeMethod::Rebase));
        assert_eq!(rebase["merge_strategy"], "rebase_fast_forward");
        assert!(rebase.get("message").is_none());
        // No title: Bitbucket's own message.
        let mut plain = options(MergeMethod::RebaseMerge);
        plain.title = String::new();
        let plain = merge_payload(&plain);
        assert_eq!(plain["merge_strategy"], "rebase_merge");
        assert!(plain.get("message").is_none());
    }
}
