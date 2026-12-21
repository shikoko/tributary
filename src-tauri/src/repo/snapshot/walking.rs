//! Walking the history to load: the commits, stashes and their order (see `snapshot`).

use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::path::Path;

use gix::ObjectId;
use gix::bstr::ByteSlice;
use gix::revision::walk::Sorting;
use gix::traverse::commit::simple::CommitTimeOrder;

use super::{CommitRow, RowKind, WORKTREE_ID};
use crate::error::{Error, Result};
use crate::graph::GraphRow;
use crate::repo::refs::RefLabel;

/// The commits walked, the parents each is drawn with when they aren't its own, and whether
/// there were more.
type Walk = (Vec<Walked>, HashMap<ObjectId, Vec<ObjectId>>, bool);

/// The commits to draw, newest first by commit time: up to `limit` from `tips`, and with
/// `paths` or `only` (see `LoadOptions`) only those, with the parents each is drawn with.
/// Also whether there were more than `limit`.
pub(super) fn walk_history(
    repo: &gix::Repository,
    location: &Path,
    tips: Vec<ObjectId>,
    paths: &[String],
    only: &[String],
    first_parent: bool,
    limit: usize,
) -> Result<Walk, Error> {
    let mut walked = Vec::new();
    let mut truncated = false;
    // With paths, or only some commits: the parents each row is drawn with, from git's
    // simplified history, or the nearest of the commits wanted.
    let mut drawn = HashMap::new();
    let wanted: HashSet<ObjectId> = only
        .iter()
        .filter_map(|id| ObjectId::from_hex(id.as_bytes()).ok())
        .collect();
    if !paths.is_empty() {
        let history =
            super::paths::path_history(repo, location, &tips, paths, first_parent, limit)?;
        walked = history.walked;
        drawn = history.drawn;
        truncated = history.truncated;
        if !only.is_empty() {
            // The wanted ones among them, joined through the others.
            let mut joiner = super::only::Joiner::new(wanted);
            walked.retain(|commit| joiner.visit(commit.id, &drawn[&commit.id]));
            drawn = joiner.drawn;
        }
    } else if !only.is_empty() {
        if !tips.is_empty() {
            let mut platform = repo
                .rev_walk(tips)
                .sorting(Sorting::ByCommitTime(CommitTimeOrder::NewestFirst));
            if first_parent {
                platform = platform.first_parent_only();
            }
            let walk = platform
                .all()
                .map_err(|e| format!("Could not read history: {e}"))?;
            let mut joiner = super::only::Joiner::new(wanted);
            // Only the commits wanted are read, and the walk stops once they're all found.
            for info in walk {
                if joiner.done() {
                    break;
                }
                let info = info.map_err(|e| format!("Could not read history: {e}"))?;
                if !joiner.visit(info.id, &info.parent_ids) {
                    continue;
                }
                if walked.len() == limit {
                    truncated = true;
                    break;
                }
                let commit = info
                    .object()
                    .map_err(|e| format!("Could not read commit {}: {e}", info.id))?;
                walked.push(Walked::read(info.id, &commit, RowKind::Commit));
            }
            drawn = joiner.drawn;
        }
    } else if !tips.is_empty() {
        let mut platform = repo
            .rev_walk(tips)
            .sorting(Sorting::ByCommitTime(CommitTimeOrder::NewestFirst));
        if first_parent {
            platform = platform.first_parent_only();
        }
        let walk = platform
            .all()
            .map_err(|e| format!("Could not read history: {e}"))?;
        for info in walk {
            if walked.len() == limit {
                truncated = true;
                break;
            }
            let info = info.map_err(|e| format!("Could not read history: {e}"))?;
            let commit = info
                .object()
                .map_err(|e| format!("Could not read commit {}: {e}", info.id))?;
            let summary = commit
                .message()
                .map(|m| m.summary().to_str_lossy().into_owned())
                .unwrap_or_default();
            let (author_name, author_email, time) = match commit.author() {
                Ok(author) => (
                    author.name.to_str_lossy().trim().to_owned(),
                    author.email.to_str_lossy().trim().to_owned(),
                    author.seconds(),
                ),
                Err(_) => (String::new(), String::new(), 0),
            };
            walked.push(Walked {
                id: info.id,
                kind: RowKind::Commit,
                // From the commit itself: a first-parent walk only reports first parents.
                parents: commit.parent_ids().map(|id| id.detach()).collect(),
                commit_time: info.commit_time.unwrap_or(time),
                summary,
                author_name,
                author_email,
                time,
            });
        }
    }
    Ok((walked, drawn, truncated))
}

pub(in crate::repo) struct Walked {
    pub(super) id: ObjectId,
    pub(super) kind: RowKind,
    pub(super) parents: Vec<ObjectId>,
    pub(super) commit_time: i64,
    pub(super) summary: String,
    pub(super) author_name: String,
    pub(super) author_email: String,
    pub(super) time: i64,
}

impl Walked {
    /// A commit's row, read from the commit.
    pub(super) fn read(id: ObjectId, commit: &gix::Commit<'_>, kind: RowKind) -> Walked {
        let summary = commit
            .message()
            .map(|m| m.summary().to_str_lossy().into_owned())
            .unwrap_or_default();
        let (author_name, author_email, time) = match commit.author() {
            Ok(author) => (
                author.name.to_str_lossy().trim().to_owned(),
                author.email.to_str_lossy().trim().to_owned(),
                author.seconds(),
            ),
            Err(_) => (String::new(), String::new(), 0),
        };
        Walked {
            id,
            kind,
            parents: commit.parent_ids().map(|id| id.detach()).collect(),
            commit_time: commit.time().map(|t| t.seconds).unwrap_or(time),
            summary,
            author_name,
            author_email,
            time,
        }
    }

    pub(super) fn into_row(self, refs: Vec<RefLabel>, graph: GraphRow) -> CommitRow {
        CommitRow {
            id: match self.kind {
                RowKind::Worktree => WORKTREE_ID.to_owned(),
                _ => self.id.to_string(),
            },
            kind: self.kind,
            refs,
            parents: self.parents.iter().map(ToString::to_string).collect(),
            summary: self.summary,
            author_name: self.author_name,
            author_email: self.author_email,
            time: self.time,
            commit_time: if self.kind == RowKind::Worktree {
                self.time
            } else {
                self.commit_time
            },
            graph,
        }
    }
}

/// The stash entries with their number, newest (`stash@{0}`) first. Each one only
/// keeps its first parent, the commit it was made from; the extra commits git uses
/// to store the index and untracked files are left out of the graph.
pub(crate) fn stashes(repo: &gix::Repository) -> Vec<(usize, Walked)> {
    let Ok(reference) = repo.find_reference("refs/stash") else {
        return Vec::new();
    };
    let mut log = reference.log_iter();
    let Ok(Some(lines)) = log.all() else {
        return Vec::new();
    };
    let ids: Vec<ObjectId> = lines.flatten().map(|line| line.new_oid()).collect();

    ids.into_iter()
        .rev()
        .enumerate()
        .filter_map(|(index, id)| {
            let commit = repo.find_commit(id).ok()?;
            let base = commit.parent_ids().next()?.detach();
            let author = commit.author().ok()?;
            let summary = commit
                .message()
                .map(|m| m.summary().to_str_lossy().into_owned())
                .unwrap_or_default();
            Some((
                index,
                Walked {
                    id,
                    kind: RowKind::Stash,
                    parents: vec![base],
                    commit_time: commit
                        .time()
                        .map(|t| t.seconds)
                        .unwrap_or_else(|_| author.seconds()),
                    summary,
                    author_name: author.name.to_str_lossy().trim().to_owned(),
                    author_email: author.email.to_str_lossy().trim().to_owned(),
                    time: author.seconds(),
                },
            ))
        })
        .collect()
}

/// The newest commit loaded that `id` comes from (itself included): where a stash made
/// from a commit that's on no branch anymore is drawn joined to. Only commits as new as the
/// oldest one loaded are looked at, so a stash too far back finds none.
pub(super) fn nearest_loaded(
    repo: &gix::Repository,
    id: ObjectId,
    loaded: &HashSet<ObjectId>,
    oldest: Option<i64>,
) -> Option<ObjectId> {
    let walk = repo
        .rev_walk([id])
        .sorting(Sorting::ByCommitTimeCutoff {
            order: CommitTimeOrder::NewestFirst,
            seconds: oldest?,
        })
        .all()
        .ok()?;
    walk.map_while(Result::ok)
        .map(|info| info.id)
        .find(|id| loaded.contains(id))
}

/// Order commits so that every commit comes before its parents, preferring newer
/// commits first (like `git log --date-order`). The walk is already in commit-time
/// order; this only fixes up history with skewed clocks.
pub(super) fn topo_sort(commits: Vec<Walked>) -> Vec<Walked> {
    let index: HashMap<ObjectId, usize> =
        commits.iter().enumerate().map(|(i, c)| (c.id, i)).collect();
    let mut children = vec![0usize; commits.len()];
    for commit in &commits {
        for parent in &commit.parents {
            if let Some(&p) = index.get(parent) {
                children[p] += 1;
            }
        }
    }

    #[derive(PartialEq, Eq)]
    struct Ready {
        time: i64,
        position: usize,
    }
    impl Ord for Ready {
        fn cmp(&self, other: &Self) -> Ordering {
            // Newest first; ties keep the walk's order.
            self.time
                .cmp(&other.time)
                .then_with(|| other.position.cmp(&self.position))
        }
    }
    impl PartialOrd for Ready {
        fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
            Some(self.cmp(other))
        }
    }

    let mut ready: BinaryHeap<Ready> = commits
        .iter()
        .enumerate()
        .filter(|(i, _)| children[*i] == 0)
        .map(|(position, c)| Ready {
            time: c.commit_time,
            position,
        })
        .collect();

    let mut order = Vec::with_capacity(commits.len());
    while let Some(Ready { position, .. }) = ready.pop() {
        order.push(position);
        for parent in &commits[position].parents {
            if let Some(&p) = index.get(parent) {
                children[p] -= 1;
                if children[p] == 0 {
                    ready.push(Ready {
                        time: commits[p].commit_time,
                        position: p,
                    });
                }
            }
        }
    }

    let mut slots: Vec<Option<Walked>> = commits.into_iter().map(Some).collect();
    order.into_iter().filter_map(|i| slots[i].take()).collect()
}
