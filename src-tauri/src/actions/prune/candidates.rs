//! The branches that could be pruned, here and on the remote.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use gix::bstr::ByteSlice;
use serde::Serialize;
use ts_rs::TS;

use super::prune_base;
use crate::actions::remote::default_remote;
use crate::actions::support::now_millis;
use crate::actions::validate::current_branch;
use crate::error::{Error, Result};
use crate::git::Git;
use crate::repo::is_long_lived_branch;

/// A branch where it is: here, or on the remote.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BranchCopy {
    pub id: String,
    /// Its last commit's summary, commit time and author.
    pub summary: String,
    pub time: i64,
    pub author: String,
    /// The last commit's author is who you commit as here.
    pub mine: bool,
    /// All its commits are in the branch chosen. On the remote: in what the remote has of it,
    /// as what's only merged here is still nowhere else.
    pub merged: bool,
    /// How many of its commits aren't (0 when merged).
    pub unmerged: u32,
    /// It's at the chosen branch's own last commit: merged just now, or only just made.
    pub at_tip: bool,
    /// Its last commit is older than the time asked for: an old branch nobody works on.
    pub idle: bool,
}

/// A branch that could be pruned, here, on the remote, or in both places.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PruneCandidate {
    pub name: String,
    /// The local branch, if there is one.
    pub here: Option<BranchCopy>,
    /// The remote's branch of the same name, if it has one.
    pub there: Option<BranchCopy>,
    /// The local branch's remote branch was deleted (usually: its pull request was merged).
    pub gone: bool,
    /// The local branch's upstream configuration, to put back if the prune is undone.
    pub remote: Option<String>,
    pub merge: Option<String>,
}

/// What [`prune_candidates`] found.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PruneInfo {
    /// The branch "merged" is measured against, like `main`.
    pub into: Option<String>,
    /// The branches it could be measured against, by name: the usual ones first, then the
    /// others, the last worked on first.
    pub choices: Vec<String>,
    /// The remote whose branches are listed too, like `origin`.
    pub remote: Option<String>,
    /// The remote has the branch chosen, so its branches can be measured against it.
    pub shared: bool,
    pub candidates: Vec<PruneCandidate>,
}

/// Branches that could be pruned. Here: those whose remote branch was deleted, those merged
/// into `into` (the main branch when none is given), and with `idle_days`, those whose last
/// commit is older than that. On the default remote: its copies of those, and the branches
/// that are only there and merged, or idle. Never the checked-out branch, one checked out in
/// another worktree, or long-lived ones like main, and not the remote's copy of a branch
/// that's still being worked on here. Reads only; nothing is changed.
pub fn prune_candidates(
    path: &Path,
    idle_days: Option<u32>,
    into: Option<&str>,
) -> Result<PruneInfo, Error> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let branches = Branches::read(&repo)?;
    let into = match into {
        Some(name) if !branches.has(name) => {
            return Err(format!("There is no branch {name}.").into());
        }
        Some(name) => Some(name.to_owned()),
        None => branches.usual.clone(),
    };
    let targets = branches.targets(into.as_deref());
    let merged = branches.merged(&targets)?;
    let kept = |name: &str| branches.kept(name) || into.as_deref() == Some(name);
    // Last committed to before this (in seconds since 1970): idle.
    let idle_before = idle_days.map(|days| now_millis() / 1000 - i64::from(days) * 86_400);
    let is_idle = |tip: &Tip| idle_before.is_some_and(|before| tip.time < before);

    // Each branch by name, with what it is in each place.
    let mut found: Vec<(&str, Option<&Tip>, Option<&Tip>)> = branches
        .here
        .iter()
        .filter(|tip| !kept(&tip.name))
        .filter(|tip| tip.gone || merged.here.contains(&tip.name) || is_idle(tip))
        .map(|tip| (tip.name.as_str(), Some(tip), branches.on_remote(&tip.name)))
        .collect();
    let here: HashSet<&str> = branches.here.iter().map(|tip| tip.name.as_str()).collect();
    found.extend(
        branches
            .there
            .iter()
            .filter(|tip| !kept(&tip.name) && !here.contains(tip.name.as_str()))
            .filter(|tip| merged.there.contains(&tip.name) || is_idle(tip))
            .map(|tip| (tip.name.as_str(), None, Some(tip))),
    );

    // The commits not in the chosen branch, counted for those that aren't merged.
    let mut to_count: Vec<(&str, &[String])> = Vec::new();
    for (name, local, remote) in &found {
        if let Some(tip) = local.filter(|_| !merged.here.contains(*name)) {
            to_count.push((&tip.id, &targets.all));
        }
        if let Some(tip) = remote.filter(|_| !merged.there.contains(*name)) {
            to_count.push((&tip.id, &targets.shared));
        }
    }
    let counts = count_missing(&branches.git, &to_count);
    let copy = |tip: &Tip, merged: &HashSet<String>, targets: &[String]| BranchCopy {
        id: tip.id.clone(),
        summary: tip.summary.clone(),
        time: tip.time,
        author: tip.author.clone(),
        mine: branches.is_mine(tip),
        merged: merged.contains(&tip.name),
        unmerged: counts
            .get(&(tip.id.as_str(), targets.len()))
            .copied()
            .unwrap_or(0),
        at_tip: branches.tips_of(targets).any(|id| id == tip.id),
        idle: is_idle(tip),
    };
    let config = repo.config_snapshot();
    let mut candidates: Vec<PruneCandidate> = found
        .iter()
        .map(|(name, local, remote)| {
            let setting = |key: &str| {
                local.and_then(|_| {
                    config
                        .string(format!("branch.{name}.{key}").as_str())
                        .map(|value| value.to_str_lossy().into_owned())
                })
            };
            PruneCandidate {
                name: (*name).to_owned(),
                here: local.map(|tip| copy(tip, &merged.here, &targets.all)),
                there: remote.map(|tip| copy(tip, &merged.there, &targets.shared)),
                gone: local.is_some_and(|tip| tip.gone),
                remote: setting("remote"),
                merge: setting("merge"),
            }
        })
        .collect();
    // Gone ones first, then the most recently worked on.
    let time = |candidate: &PruneCandidate| {
        [&candidate.here, &candidate.there]
            .into_iter()
            .flatten()
            .map(|copy| copy.time)
            .max()
    };
    candidates.sort_by(|a, b| b.gone.cmp(&a.gone).then_with(|| time(b).cmp(&time(a))));
    Ok(PruneInfo {
        into,
        choices: branches.choices(),
        remote: branches.remote.clone(),
        shared: !targets.shared.is_empty(),
        candidates,
    })
}

/// How many branches, here or on the default remote, are merged into each of `into`, of those
/// that could be pruned; `without` are never counted (the protected and pinned ones).
pub fn merged_counts(path: &Path, into: &[String], without: &[String]) -> Result<Vec<u32>, Error> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let branches = Branches::read(&repo)?;
    let here: HashSet<&str> = branches.here.iter().map(|tip| tip.name.as_str()).collect();
    into.iter()
        .map(|target| {
            let merged = branches.merged(&branches.targets(Some(target)))?;
            // Only on the remote, or merged here too: another is still being worked on.
            let on_remote = merged
                .there
                .iter()
                .filter(|name| !here.contains(name.as_str()));
            let names =
                merged.here.iter().chain(on_remote).filter(|name| {
                    !branches.kept(name) && *name != target && !without.contains(name)
                });
            Ok(names.count() as u32)
        })
        .collect()
}

/// A branch and its last commit.
struct Tip {
    name: String,
    id: String,
    summary: String,
    time: i64,
    author: String,
    email: String,
    gone: bool,
}

/// The branches here and on the default remote, and which are never pruned.
struct Branches {
    git: Git,
    remote: Option<String>,
    here: Vec<Tip>,
    there: Vec<Tip>,
    /// The main branch, by name.
    usual: Option<String>,
    /// Checked out here or in another worktree: git won't delete those.
    checked_out: HashSet<String>,
    /// What each local branch follows, for those that follow one of the same name, as a full
    /// ref name.
    upstreams: HashMap<String, String>,
    email: Option<String>,
}

/// The refs a branch chosen stands for.
struct Targets {
    /// The remote's branch of that name, and the one the local branch follows.
    shared: Vec<String>,
    /// Those, and the local branch.
    all: Vec<String>,
}

/// The branches merged, by name.
struct Merged {
    here: HashSet<String>,
    there: HashSet<String>,
}

impl Branches {
    fn read(repo: &gix::Repository) -> Result<Self> {
        let workdir = repo
            .workdir()
            .ok_or("This repository has no working tree, so this can't be done here.")?
            .to_owned();
        let git = Git::find(workdir)?;
        let remote = default_remote(repo).ok();
        // In a fork, main follows the original repository's, where pull requests land. Only
        // one of the same name: a branch made from origin/main can follow that instead.
        let remotes = repo.remote_names();
        let mut upstreams = HashMap::new();
        let here = read_tips(&git, "refs/heads/", |name, upstream| {
            let same_name = remotes
                .iter()
                .any(|remote| upstream == format!("refs/remotes/{}/{name}", remote.to_str_lossy()));
            if same_name {
                upstreams.insert(name.to_owned(), upstream.to_owned());
            }
        })?;
        let there = match &remote {
            Some(remote) => read_tips(&git, &format!("refs/remotes/{remote}/"), |_, _| {})?,
            None => Vec::new(),
        };
        let usual = prune_base(repo).map(|(display, _)| {
            remote
                .as_ref()
                .and_then(|remote| display.strip_prefix(&format!("{remote}/")))
                .unwrap_or(&display)
                .to_owned()
        });
        let mut checked_out: HashSet<String> = git
            .run(&["worktree", "list", "--porcelain"])
            .unwrap_or_default()
            .lines()
            .filter_map(|line| line.strip_prefix("branch refs/heads/"))
            .map(str::to_owned)
            .collect();
        checked_out.extend(current_branch(repo).ok());
        let email = repo
            .config_snapshot()
            .string("user.email")
            .map(|email| email.to_str_lossy().trim().to_lowercase())
            .filter(|email| !email.is_empty());
        Ok(Branches {
            git,
            remote,
            here,
            there,
            usual,
            checked_out,
            upstreams,
            email,
        })
    }

    fn has(&self, name: &str) -> bool {
        self.here
            .iter()
            .chain(&self.there)
            .any(|tip| tip.name == name)
    }

    fn on_remote(&self, name: &str) -> Option<&Tip> {
        self.there.iter().find(|tip| tip.name == name)
    }

    /// Never offered: checked out, long-lived, or the main branch.
    fn kept(&self, name: &str) -> bool {
        self.checked_out.contains(name)
            || is_long_lived_branch(name)
            || self.usual.as_deref() == Some(name)
    }

    fn is_mine(&self, tip: &Tip) -> bool {
        self.email.as_deref() == Some(tip.email.to_lowercase().as_str())
    }

    fn targets(&self, into: Option<&str>) -> Targets {
        let Some(name) = into else {
            return Targets {
                shared: Vec::new(),
                all: Vec::new(),
            };
        };
        let mut shared: Vec<String> = self
            .remote
            .iter()
            .filter(|_| self.on_remote(name).is_some())
            .map(|remote| format!("refs/remotes/{remote}/{name}"))
            .collect();
        shared.extend(
            self.upstreams
                .get(name)
                .filter(|upstream| Some(*upstream) != shared.first())
                .cloned(),
        );
        let mut all = shared.clone();
        if self.here.iter().any(|tip| tip.name == name) {
            all.push(format!("refs/heads/{name}"));
        }
        Targets { shared, all }
    }

    /// The branches whose commits are all in one of the targets: here, in any of them; on the
    /// remote, in a shared one.
    fn merged(&self, targets: &Targets) -> Result<Merged> {
        let mut merged = Merged {
            here: HashSet::new(),
            there: HashSet::new(),
        };
        let there = self
            .remote
            .as_ref()
            .map(|remote| format!("refs/remotes/{remote}/"));
        for target in &targets.all {
            let mut args = vec![
                "for-each-ref".to_owned(),
                format!("--merged={target}"),
                "--format=%(symref)%00%(refname)".to_owned(),
                "refs/heads/".to_owned(),
            ];
            let shared = targets.shared.contains(target);
            args.extend(there.clone().filter(|_| shared));
            let args: Vec<&str> = args.iter().map(String::as_str).collect();
            // One with a symref, like origin/HEAD, only points at another.
            let listing = self.git.run(&args)?;
            for name in listing.lines().filter_map(|line| line.strip_prefix('\0')) {
                if let Some(name) = name.strip_prefix("refs/heads/") {
                    merged.here.insert(name.to_owned());
                } else if let Some(name) = there.as_ref().and_then(|there| name.strip_prefix(there))
                {
                    merged.there.insert(name.to_owned());
                }
            }
        }
        Ok(merged)
    }

    /// The commits the targets are at.
    fn tips_of<'a>(&'a self, targets: &'a [String]) -> impl Iterator<Item = &'a str> {
        let at = |full: &str| {
            if let Some(name) = full.strip_prefix("refs/heads/") {
                return self.here.iter().find(|tip| tip.name == name);
            }
            let remote = self.remote.as_ref()?;
            self.on_remote(full.strip_prefix(&format!("refs/remotes/{remote}/"))?)
        };
        targets
            .iter()
            .filter_map(move |full| at(full).map(|tip| tip.id.as_str()))
    }

    fn choices(&self) -> Vec<String> {
        let mut tips: Vec<&Tip> = self.here.iter().chain(&self.there).collect();
        tips.sort_by_key(|tip| {
            (
                self.usual.as_deref() != Some(tip.name.as_str()),
                !is_long_lived_branch(&tip.name),
                std::cmp::Reverse(tip.time),
            )
        });
        let mut seen = HashSet::new();
        tips.into_iter()
            .filter(|tip| seen.insert(tip.name.as_str()))
            .map(|tip| tip.name.clone())
            .collect()
    }
}

/// The branches under `prefix`, named without it, each also given to `with_upstream` with the
/// full name of what it follows, unless that's gone.
fn read_tips(
    git: &Git,
    prefix: &str,
    mut with_upstream: impl FnMut(&str, &str),
) -> Result<Vec<Tip>> {
    let listing = git.run(&[
        "for-each-ref",
        "--format=%(refname)%00%(symref)%00%(objectname)%00%(upstream)%00%(upstream:track)%00%(committerdate:unix)%00%(authorname)%00%(authoremail)%00%(contents:subject)",
        prefix,
    ])?;
    let mut tips = Vec::new();
    for line in listing.lines() {
        let fields: Vec<&str> = line.split('\0').collect();
        let [
            full,
            symref,
            id,
            upstream,
            track,
            time,
            author,
            email,
            summary,
        ] = fields[..]
        else {
            continue;
        };
        // origin/HEAD only points at another.
        let Some(name) = full.strip_prefix(prefix).filter(|_| symref.is_empty()) else {
            continue;
        };
        let gone = track == "[gone]";
        if !gone {
            with_upstream(name, upstream);
        }
        tips.push(Tip {
            name: name.to_owned(),
            id: id.to_owned(),
            summary: summary.to_owned(),
            time: time.parse().unwrap_or(0),
            author: author.to_owned(),
            email: email.trim_matches(['<', '>']).to_owned(),
            gone,
        });
    }
    Ok(tips)
}

/// How many commits of each tip aren't in its targets, by the tip and how many targets it was
/// counted against. A git command each, several at a time: there can be hundreds of old ones.
fn count_missing<'a>(
    git: &Git,
    to_count: &[(&'a str, &[String])],
) -> HashMap<(&'a str, usize), u32> {
    const AT_ONCE: usize = 8;
    let count = |(id, targets): &(&'a str, &[String])| {
        if targets.is_empty() {
            return None;
        }
        let mut args = vec!["rev-list", "--count", id, "--not"];
        args.extend(targets.iter().map(String::as_str));
        let count = git.run(&args).ok()?.trim().parse().ok()?;
        Some(((*id, targets.len()), count))
    };
    let each = to_count.len().div_ceil(AT_ONCE).max(1);
    std::thread::scope(|scope| {
        let running: Vec<_> = to_count
            .chunks(each)
            .map(|some| scope.spawn(move || some.iter().filter_map(count).collect::<Vec<_>>()))
            .collect();
        running
            .into_iter()
            .flat_map(|thread| thread.join().unwrap_or_default())
            .collect()
    })
}
