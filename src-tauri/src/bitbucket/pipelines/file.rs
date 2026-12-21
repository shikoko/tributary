//! Reading a commit's `bitbucket-pipelines.yml`, for how its steps are grouped: one after
//! another, or side by side in a `parallel` block (see `pipelines`).

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use yaml_rust2::{Yaml, YamlLoader};

use crate::bitbucket::{Repo, get};
use crate::git::Credential;

/// A mapping's own keys, with those of what it takes in with `<<: *anchor` (which the YAML
/// reader leaves as a key of its own).
fn merged(item: &Yaml) -> HashMap<String, Yaml> {
    let mut found = HashMap::new();
    let Yaml::Hash(hash) = item else {
        return found;
    };
    for (key, value) in hash {
        let Some(key) = key.as_str() else { continue };
        if key == "<<" {
            let taken: Vec<&Yaml> = match value {
                Yaml::Array(items) => items.iter().collect(),
                other => vec![other],
            };
            for taken in taken {
                for (key, value) in merged(taken) {
                    found.entry(key).or_insert(value);
                }
            }
        } else {
            found.insert(key.to_owned(), value.clone());
        }
    }
    found
}

/// How many steps a `parallel` block runs: `parallel: [- step]` or `parallel: {steps: […]}`.
fn parallel_steps(block: &Yaml) -> usize {
    let steps = match block {
        Yaml::Array(items) => items,
        other => match &merged(other).get("steps") {
            Some(Yaml::Array(items)) => return count_steps(items),
            _ => return 0,
        },
    };
    count_steps(steps)
}

fn count_steps(items: &[Yaml]) -> usize {
    items
        .iter()
        .filter(|item| merged(item).contains_key("step"))
        .count()
}

/// The sizes of the groups a pipeline of `yml` runs its steps in, for the pipeline
/// `selector` names (`("branches", "main")`, `("default", "")`…), or None when the file
/// can't be read for it.
pub(crate) fn file_sizes(yml: &str, selector: &(String, String)) -> Option<Vec<usize>> {
    let documents = YamlLoader::load_from_str(yml).ok()?;
    let pipelines = merged(documents.first()?).get("pipelines")?.clone();
    let pipelines = merged(&pipelines);
    let (kind, pattern) = selector;
    let items = match kind.as_str() {
        "default" => pipelines.get("default")?.clone(),
        "branches" | "tags" | "bookmarks" | "custom" | "pull-requests" => {
            merged(pipelines.get(kind.as_str())?)
                .get(pattern.as_str())?
                .clone()
        }
        _ => return None,
    };
    let Yaml::Array(items) = items else {
        return None;
    };
    let mut sizes = Vec::new();
    for item in &items {
        let item = merged(item);
        if item.contains_key("step") {
            sizes.push(1);
        } else if let Some(block) = item.get("parallel") {
            let count = parallel_steps(block);
            if count > 0 {
                sizes.push(count);
            }
        } else if let Some(stage) = item.get("stage") {
            // A stage's steps run one after another.
            if let Some(Yaml::Array(steps)) = merged(stage).get("steps") {
                sizes.extend(std::iter::repeat_n(1, count_steps(steps)));
            }
        }
        // `variables` for a custom pipeline, and anything else, run nothing.
    }
    Some(sizes)
}

/// Each commit's `bitbucket-pipelines.yml`, as read (None when it has none), by repository
/// and commit: a commit's file doesn't change.
static FILES: LazyLock<Mutex<HashMap<RepoCommit, Option<String>>>> =
    LazyLock::new(Default::default);

/// A repository's full name, in lower case, and a commit in it.
type RepoCommit = (String, String);

/// Commit `id`'s `bitbucket-pipelines.yml`, if it has one.
pub(super) async fn pipelines_file(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    id: &str,
) -> Option<String> {
    let key = (repo.full_name().to_lowercase(), id.to_owned());
    if let Some(known) = FILES.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
        return known.clone();
    }
    let url = format!("{}/src/{id}/bitbucket-pipelines.yml", repo.api());
    let answer = get(client, &url, sign_in).await.ok()?;
    let text = if answer.status().is_success() {
        Some(answer.text().await.ok()?)
    } else if answer.status() == reqwest::StatusCode::NOT_FOUND {
        None
    } else {
        // Not told (Bitbucket busy, say): asked again next time.
        return None;
    };
    FILES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(key, text.clone());
    text
}
