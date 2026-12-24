//! How far each local branch is from its upstream, and whether its upstream was rebased (see
//! `refs`).

use std::collections::HashMap;
use std::path::Path;
use std::sync::{LazyLock, Mutex};

use crate::git::Git;

use super::Rebased;

/// How far a local branch is from the branch it tracks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(crate) struct Distance {
    /// Along each branch's own line (first parents only): a merge counts once, however many
    /// commits it brought in.
    pub ahead: u32,
    pub behind: u32,
    /// Every commit, as git counts them.
    pub ahead_commits: u32,
    pub behind_commits: u32,
    /// Diverged, with the upstream rebased elsewhere with some of its commits.
    pub rebased: Option<Rebased>,
}

/// Two branches' tips, and how many commits each has that the other doesn't.
type Tips = (String, String);

/// First-parent distances already worked out, by the two tips' ids: they only change when
/// one of the branches moves.
static FIRST_PARENT: LazyLock<Mutex<HashMap<Tips, (u32, u32)>>> = LazyLock::new(Default::default);

/// Which of a branch's own commits its upstream has as the same changes, by the two tips' ids.
static REBASED: LazyLock<Mutex<HashMap<Tips, Option<Rebased>>>> = LazyLock::new(Default::default);

/// Branches further apart than this aren't compared, which reads every commit's changes.
const MOST_REBASED: (u32, u32) = (100, 500);

/// Each local branch's distance from the branch it tracks. Branches without an upstream (or
/// whose upstream is gone) aren't listed.
pub(crate) fn upstream_counts(workdir: &Path) -> HashMap<String, Distance> {
    let Ok(git) = Git::find(workdir.to_owned()) else {
        return HashMap::new();
    };
    let git = git.in_background();
    let Ok(output) = git.run(&[
        "for-each-ref",
        "--format=%(refname:short)%00%(objectname)%00%(upstream)%00%(upstream:track,nobracket)",
        "refs/heads",
    ]) else {
        return HashMap::new();
    };
    let branches: Vec<Tracking> = output.lines().filter_map(parse_track).collect();
    // Where the upstreams point: only needed for branches that aren't level with theirs.
    let tips: HashMap<String, String> = if branches
        .iter()
        .any(|branch| branch.ahead + branch.behind > 0)
    {
        git.run(&[
            "for-each-ref",
            "--format=%(refname)%00%(objectname)",
            "refs/remotes",
            "refs/heads",
        ])
        .map(|out| {
            out.lines()
                .filter_map(|line| line.split_once('\0'))
                .map(|(name, id)| (name.to_owned(), id.to_owned()))
                .collect()
        })
        .unwrap_or_default()
    } else {
        HashMap::new()
    };
    branches
        .into_iter()
        .map(|branch| {
            let (ahead, behind) = if branch.ahead + branch.behind == 0 {
                (0, 0)
            } else {
                tips.get(&branch.upstream)
                    .and_then(|tip| first_parent_distance(&git, &branch.id, tip))
                    .unwrap_or((branch.ahead, branch.behind))
            };
            let rebased = (branch.ahead > 0
                && branch.behind > 0
                && branch.ahead <= MOST_REBASED.0
                && branch.behind <= MOST_REBASED.1)
                .then(|| tips.get(&branch.upstream))
                .flatten()
                .and_then(|tip| rebased(&git, &branch.id, tip));
            let distance = Distance {
                ahead,
                behind,
                ahead_commits: branch.ahead,
                behind_commits: branch.behind,
                rebased,
            };
            (branch.name, distance)
        })
        .collect()
}

/// How many commits `local` and `upstream` each have that the other doesn't, following
/// first parents only (from the cache when it's known).
fn first_parent_distance(git: &Git, local: &str, upstream: &str) -> Option<(u32, u32)> {
    let key = (local.to_owned(), upstream.to_owned());
    if let Some(&known) = FIRST_PARENT.lock().ok()?.get(&key) {
        return Some(known);
    }
    let output = git
        .run(&[
            "rev-list",
            "--count",
            "--left-right",
            "--first-parent",
            &format!("{local}...{upstream}"),
        ])
        .ok()?;
    let (ahead, behind) = output.trim().split_once('\t')?;
    let found = (ahead.parse().ok()?, behind.parse().ok()?);
    let mut known = FIRST_PARENT.lock().ok()?;
    if known.len() > 2000 {
        known.clear();
    }
    known.insert(key, found);
    Some(found)
}

/// How many of `local`'s own commits `upstream` has as the same changes (by patch id), and
/// how many it hasn't; `None` when it has none of them (from the cache when it's known).
fn rebased(git: &Git, local: &str, upstream: &str) -> Option<Rebased> {
    let key = (local.to_owned(), upstream.to_owned());
    if let Some(&known) = REBASED.lock().ok()?.get(&key) {
        return known;
    }
    // "=" before a commit the other side has as the same changes, "+" before one it hasn't.
    let output = git
        .run(&[
            "rev-list",
            "--left-only",
            "--cherry-mark",
            "--no-merges",
            &format!("{local}...{upstream}"),
        ])
        .ok()?;
    let marked = |mark: char| output.lines().filter(|line| line.starts_with(mark)).count() as u32;
    let found = Some(Rebased {
        in_upstream: marked('='),
        only_here: marked('+'),
    })
    .filter(|rebased| rebased.in_upstream > 0);
    let mut known = REBASED.lock().ok()?;
    if known.len() > 2000 {
        known.clear();
    }
    known.insert(key, found);
    found
}

/// A line of `for-each-ref`: a branch, where it is, what it tracks and git's counts.
#[derive(Debug, PartialEq, Eq)]
struct Tracking {
    name: String,
    id: String,
    /// Like `refs/remotes/origin/main`.
    upstream: String,
    ahead: u32,
    behind: u32,
}

/// "main\0<id>\0refs/remotes/origin/main\0ahead 1, behind 2" → main, 1 ahead, 2 behind.
fn parse_track(line: &str) -> Option<Tracking> {
    let mut parts = line.split('\0');
    let name = parts.next()?;
    let id = parts.next()?;
    let upstream = parts.next()?;
    let track = parts.next().unwrap_or("");
    if upstream.is_empty() || track.contains("gone") {
        return None;
    }
    let count = |word: &str| {
        track
            .split(',')
            .map(str::trim)
            .find_map(|part| part.strip_prefix(word)?.trim().parse::<u32>().ok())
            .unwrap_or(0)
    };
    Some(Tracking {
        name: name.to_owned(),
        id: id.to_owned(),
        upstream: upstream.to_owned(),
        ahead: count("ahead"),
        behind: count("behind"),
    })
}

#[cfg(test)]
mod track_tests {
    use super::parse_track;

    #[test]
    fn reads_ahead_and_behind() {
        let read = |line: &str| parse_track(line).map(|t| (t.name, t.upstream, t.ahead, t.behind));
        assert_eq!(
            read("main\0abc\0refs/remotes/origin/main\0ahead 1, behind 2"),
            Some(("main".into(), "refs/remotes/origin/main".into(), 1, 2))
        );
        assert_eq!(
            read("feature\0abc\0refs/remotes/origin/feature\0behind 12"),
            Some((
                "feature".into(),
                "refs/remotes/origin/feature".into(),
                0,
                12
            ))
        );
        assert_eq!(
            read("level\0abc\0refs/remotes/origin/level\0"),
            Some(("level".into(), "refs/remotes/origin/level".into(), 0, 0))
        );
        assert_eq!(read("old\0abc\0refs/remotes/origin/old\0gone"), None);
        assert_eq!(read("local\0abc\0\0"), None);
    }
}
