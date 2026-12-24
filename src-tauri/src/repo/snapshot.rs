//! Loading a repository: its history laid out as a graph, its refs, and (optionally) its
//! uncommitted changes, as one snapshot for the frontend.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use gix::ObjectId;
use gix::bstr::ByteSlice;

use super::open;
use super::operation::operation;
use super::refs::{RefKind, RefLabel, gone_branches, last_fetched, upstream, web_remotes};
use super::status::worktree_status;
use crate::error::{Error, Result};
use crate::graph;
use crate::graph::{GraphRow, Node};

mod labels;
mod only;
mod paths;
mod types;
mod walking;

use labels::labelled_refs;
pub use types::{
    CommitRow, Identity, LoadOptions, RepoSnapshot, RowKind, WORKTREE_ID, WslRepository,
};
pub(crate) use walking::stashes;
use walking::{Walked, nearest_loaded, topo_sort, walk_history};

/// Upper bound for a single load, to keep the UI responsive on huge repositories.
pub const MAX_LIMIT: usize = 200_000;

/// Load up to `limit` of the most recent commits reachable from any branch, tag or HEAD,
/// plus stashes, and optionally uncommitted changes.
pub fn load(path: &Path, limit: usize, include_status: bool) -> Result<RepoSnapshot, Error> {
    load_with(
        path,
        LoadOptions {
            limit,
            include_status,
            ..LoadOptions::default()
        },
    )
}

pub fn load_with(path: &Path, options: LoadOptions) -> Result<RepoSnapshot, Error> {
    let LoadOptions {
        limit,
        include_status,
        first_parent,
        hidden,
        solo,
        paths,
        only,
    } = options;
    let repo = open(path)?;
    let limit = limit.clamp(1, MAX_LIMIT);

    let location = repo.workdir().unwrap_or_else(|| repo.git_dir());
    let name = location
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| location.display().to_string());

    let head_branch = repo.head_name().ok().flatten().and_then(|name| {
        name.as_bstr()
            .to_str()
            .ok()?
            .strip_prefix("refs/heads/")
            .map(str::to_owned)
    });
    let head_commit = repo.head_id().ok().map(|id| id.detach());

    let (mut refs, hidden_refs) = labelled_refs(
        &repo,
        location,
        head_branch.as_deref(),
        head_commit,
        &hidden,
        &solo,
    );

    let mut tips: Vec<ObjectId> = if first_parent {
        Vec::new()
    } else {
        refs.keys().copied().collect()
    };
    tips.extend(head_commit);
    tips.sort();
    tips.dedup();

    // Some commits on their own (a search's matches), or a file's or folder's history.
    let filtered = !paths.is_empty() || !only.is_empty();
    let (mut walked, mut drawn, truncated) =
        walk_history(&repo, location, tips, &paths, &only, first_parent, limit)?;

    // Stashes and uncommitted changes are drawn as extra rows on top of the commit
    // they belong to. A stash whose commit isn't loaded because it's on no branch anymore
    // (the branch was rebased or deleted) is drawn joined to the newest commit before it
    // that is. A file's history on its own, a search's matches and the first-parent view
    // have no stash rows, and a stash too far back has none either: they're listed (as
    // unlisted) instead, so every stash can still be found.
    let loaded: HashSet<ObjectId> = walked.iter().map(|c| c.id).collect();
    let oldest_loaded = walked.iter().map(|c| c.commit_time).min();
    let mut unlisted_stashes = Vec::new();
    // The stashes drawn joined to another commit: the one each was made from.
    let mut made_from: HashMap<ObjectId, ObjectId> = HashMap::new();
    for (index, mut stash) in stashes(&repo) {
        refs.entry(stash.id).or_default().push(RefLabel {
            name: format!("stash@{{{index}}}"),
            kind: RefKind::Stash,
            current: false,
            upstream: None,
            target: None,
            ahead: None,
            behind: None,
            ahead_commits: None,
            behind_commits: None,
            rebased: None,
        });
        let base = stash.parents[0];
        let drawn_on = if filtered || first_parent {
            None
        } else if loaded.contains(&base) {
            Some(base)
        } else {
            nearest_loaded(&repo, base, &loaded, oldest_loaded)
        };
        match drawn_on {
            Some(parent) => {
                if parent != base {
                    made_from.insert(stash.id, base);
                    stash.parents = vec![parent];
                }
                walked.push(stash);
            }
            None => unlisted_stashes.push(stash),
        }
    }
    let worktree = if include_status {
        worktree_status(&repo)
    } else {
        None
    };
    // A file's history on its own has the row only when the file has uncommitted
    // changes, joined to the newest commit that changed it. A search's matches don't.
    let worktree_row = only.is_empty()
        && worktree.as_ref().is_some_and(|status| {
            paths.is_empty()
                || status
                    .staged
                    .iter()
                    .chain(&status.unstaged)
                    .any(|change| paths::touches(change, &paths))
        });
    if worktree_row && !paths.is_empty() {
        let null = ObjectId::null(repo.object_hash());
        let newest = head_commit
            .and_then(|head| paths::newest_change(location, head, &paths, first_parent))
            .filter(|id| loaded.contains(id));
        drawn.insert(null, newest.into_iter().collect());
    }
    if worktree_row {
        walked.push(Walked {
            id: ObjectId::null(repo.object_hash()),
            kind: RowKind::Worktree,
            parents: head_commit.into_iter().collect(),
            // Newer than everything else, so it ends up in the first row.
            commit_time: i64::MAX,
            summary: String::new(),
            author_name: String::new(),
            author_email: String::new(),
            time: now(),
        });
    }

    let walked = topo_sort(walked);
    let nodes: Vec<Node<ObjectId>> = walked
        .iter()
        .map(|c| Node {
            id: c.id,
            parents: if let Some(drawn) = drawn.get(&c.id) {
                drawn.clone()
            } else if first_parent {
                // In the first-parent view, merged branches aren't loaded: draw a straight line.
                c.parents.iter().take(1).copied().collect()
            } else {
                c.parents.clone()
            },
            dashed: c.kind != RowKind::Commit,
        })
        .collect();
    let layout = graph::layout(&nodes);

    let commits = walked
        .into_iter()
        .zip(layout.rows)
        .map(|(mut c, graph)| {
            // Drawn joined to another commit, but made from this one.
            if let Some(base) = made_from.remove(&c.id) {
                c.parents = vec![base];
            }
            let labels = refs.remove(&c.id).unwrap_or_default();
            c.into_row(labels, graph)
        })
        .collect();
    // A file's history or a search's matches on their own: what the other branches, tags
    // and stashes point to. Otherwise: the stashes that aren't rows.
    let mut unlisted = Vec::new();
    let nowhere = || GraphRow {
        column: 0,
        lines: Vec::new(),
    };
    if filtered {
        for (id, labels) in refs.drain() {
            let walked = match unlisted_stashes.iter().position(|stash| stash.id == id) {
                Some(index) => unlisted_stashes.swap_remove(index),
                None => match repo.find_commit(id) {
                    Ok(commit) => Walked::read(id, &commit, RowKind::Commit),
                    Err(_) => continue,
                },
            };
            unlisted.push(walked.into_row(labels, nowhere()));
        }
    } else {
        for stash in unlisted_stashes {
            let labels = refs.remove(&stash.id).unwrap_or_default();
            unlisted.push(stash.into_row(labels, nowhere()));
        }
    }
    unlisted.sort_by_key(|row: &CommitRow| std::cmp::Reverse(row.commit_time));

    let operation = operation(&repo);
    let bisect = super::bisect::bisect(&repo, location);
    let config = repo.config_snapshot();
    let identity = Identity {
        name: config
            .string("user.name")
            .map(|v| v.to_str_lossy().into_owned()),
        email: config
            .string("user.email")
            .map(|v| v.to_str_lossy().into_owned()),
    };
    let user = (identity.name.is_some() || identity.email.is_some()).then_some(identity);
    let wsl = WslRepository::of(location);
    // Inside WSL, git there has its own settings, not Windows'.
    let user = match &wsl {
        Some(WslRepository { git: Some(_), .. }) => identity_in_wsl(location),
        _ => user,
    };
    let gone = gone_branches(&repo, head_branch.as_deref());
    // After `git merge --squash`, the changes wait to be committed with this message.
    let squash_message = std::fs::read_to_string(repo.git_dir().join("SQUASH_MSG"))
        .ok()
        .map(|text| {
            text.lines()
                .filter(|line| !line.starts_with('#'))
                .collect::<Vec<_>>()
                .join("\n")
                .trim()
                .to_owned()
        })
        .filter(|message| !message.is_empty());
    Ok(RepoSnapshot {
        path: location.display().to_string(),
        name,
        bare: repo.workdir().is_none(),
        upstream: head_branch
            .as_deref()
            .and_then(|branch| upstream(&repo, branch)),
        operation,
        bisect,
        first_parent,
        remotes: repo
            .remote_names()
            .iter()
            .map(|name| name.to_str_lossy().into_owned())
            .collect(),
        push_remotes: super::refs::push_remotes(&repo),
        head_branch,
        head_commit: head_commit.map(|id| id.to_string()),
        commits,
        worktree,
        lane_count: layout.width,
        truncated,
        hidden_refs,
        web_remotes: web_remotes(&repo),
        user,
        last_fetched: last_fetched(&repo),
        gone_branches: gone,
        squash_message,
        wsl,
        paths,
        only,
        unlisted,
    })
}

pub(crate) fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Who commits in the repository at `location`, inside WSL, as the git there has it. Asked
/// at most once a minute, as each load would otherwise start WSL's git.
fn identity_in_wsl(location: &Path) -> Option<Identity> {
    use std::sync::{LazyLock, Mutex};
    use std::time::{Duration, Instant};
    type Known = HashMap<std::path::PathBuf, (Instant, Option<Identity>)>;
    static KNOWN: LazyLock<Mutex<Known>> = LazyLock::new(Default::default);
    if let Some((asked, identity)) = KNOWN
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(location)
        && asked.elapsed() < Duration::from_secs(60)
    {
        return identity.clone();
    }
    let git = crate::git::Git::find(location.to_owned())
        .ok()?
        .in_background();
    let listing = git
        .run(&["config", "--get-regexp", r"^user\.(name|email)$"])
        .unwrap_or_default();
    let value = |key: &str| {
        listing
            .lines()
            .find_map(|line| line.strip_prefix(key)?.strip_prefix(' '))
            .map(|value| value.trim().to_owned())
    };
    let identity = Identity {
        name: value("user.name"),
        email: value("user.email"),
    };
    let identity = (identity.name.is_some() || identity.email.is_some()).then_some(identity);
    KNOWN
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(location.to_owned(), (Instant::now(), identity.clone()));
    identity
}
