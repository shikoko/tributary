//! What changed in a file: line by line for text, before and after for images, and sizes
//! for other files. Also opening a file in the user's own diff or merge tool.

use std::path::Path;

use gix::bstr::ByteSlice;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::support::LITERAL;
use super::validate::{check_file_paths, commit_id};
use crate::error::{Error, Result};
use crate::git::Git;
use crate::repo::sides_swapped;

mod media;
mod parsing;
mod reading;
mod submodules;
mod tools;

pub use media::{Media, MediaKind};
use media::{TEXTURE_LIMIT, also_text, data_url, media_limit, media_type, texture_side};
use parsing::{new_file_diff, parse_into, text_diff};
use reading::{read_side, stored_with_lfs};
pub use submodules::{SubmoduleChange, SubmoduleCommit};
use submodules::{submodule_change, with_commits};
pub(super) use tools::{open_in_diff_tool, open_in_merge_tool};

/// git's empty tree, to compare a repository's first commit with.
const EMPTY_TREE: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
/// Diffs longer than this aren't shown in full.
const MAX_DIFF_BYTES: usize = 4 * 1024 * 1024;
const MAX_LINES: usize = 20_000;
/// Text read in full (Git LFS files) up to this size to compare line by line.
const MAX_TEXT_BYTES: u64 = MAX_DIFF_BYTES as u64;
/// Which change to a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DiffSource {
    /// What a commit changed, compared to its first parent.
    Commit { id: String },
    /// Staged changes, compared to the last commit.
    Staged,
    /// Changes not staged yet, compared to what's staged (new files: to nothing).
    Unstaged,
    /// From one commit to another (comparing two commits or branches).
    Range { from: String, to: String },
    /// Between two of the versions git has of a conflicted file.
    Conflict {
        from: ConflictVersion,
        to: ConflictVersion,
    },
}

/// One of the versions git has of a conflicted file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ConflictVersion {
    /// What it was before either side changed it.
    Base,
    /// The checked-out branch's (for a rebase, the branch being rebased).
    Mine,
    Theirs,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum LineKind {
    Context,
    Added,
    Removed,
}

/// One line of a diff, with its number before and after the change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub kind: LineKind,
    /// Line numbers before and after.
    pub old: Option<u32>,
    pub new: Option<u32>,
    pub text: String,
}

/// A stretch of changed lines with some unchanged ones around them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Hunk {
    /// What git says the lines are in, like a function's name.
    pub section: String,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub path: String,
    /// Not text: shown by its sizes (or as media), not line by line.
    pub binary: bool,
    /// Stored with Git LFS.
    pub lfs: bool,
    /// Too long to show line by line.
    pub too_large: bool,
    pub additions: usize,
    pub deletions: usize,
    pub hunks: Vec<Hunk>,
    /// In bytes, when the content isn't shown line by line. None where the file doesn't exist.
    pub size_before: Option<u64>,
    pub size_after: Option<u64>,
    /// For pictures, sounds, videos and 3D models: both versions, to show as what they are.
    pub media: Option<Media>,
    /// It's a submodule: which commits it moved by.
    pub submodule: Option<SubmoduleChange>,
}

impl ConflictVersion {
    /// Its number in git's index. While rebasing, git's "ours" (2) is the other side.
    fn stage(self, swapped: bool) -> u8 {
        match (self, swapped) {
            (Self::Base, _) => 1,
            (Self::Mine, false) | (Self::Theirs, true) => 2,
            (Self::Theirs, false) | (Self::Mine, true) => 3,
        }
    }
}

/// Where each side of a change is: a blob git can show, a file in the working tree, or
/// nothing (the file was added or deleted).
enum Side {
    Blob(String),
    Worktree,
    Missing,
}

/// What changed in `file` (and, for a rename, from `old_path`).
pub fn file_diff(
    path: &Path,
    source: DiffSource,
    file: &str,
    old_path: Option<&str>,
    ignore_whitespace: bool,
) -> Result<FileDiff, Error> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let workdir = repo
        .workdir()
        .ok_or("This repository has no working tree.")?
        .to_owned();
    let git = Git::find(workdir)?.in_background();
    let paths: Vec<String> = std::iter::once(file)
        .chain(old_path)
        .map(str::to_owned)
        .collect();
    let paths = check_file_paths(&paths)?;
    let before_path = old_path.unwrap_or(file);

    let (untracked, conflicted) = match source {
        DiffSource::Unstaged => in_index(&repo, &git, file),
        _ => (false, false),
    };

    let plan = plan(&repo, &source, file, before_path, conflicted, untracked)?;
    let mut args = vec!["diff", "--no-color", "--no-ext-diff", "-M"];
    if ignore_whitespace {
        args.push("-w");
    }
    args.extend(plan.revisions.iter().map(String::as_str));
    args.push("--");
    args.extend(paths.iter().copied());

    let mut diff = FileDiff {
        path: file.to_owned(),
        lfs: stored_with_lfs(&git, file),
        ..FileDiff::default()
    };
    let output = if untracked {
        new_file_diff(&git.workdir().join(file))
    } else if matches!(source, DiffSource::Conflict { .. }) {
        // git can't compare with a version a side doesn't have: copies of them are compared.
        let limit = Some(MAX_TEXT_BYTES);
        let before = read_side(&git, &plan.before, file, false, limit);
        let after = read_side(&git, &plan.after, file, false, limit);
        text_diff(&git, file, &before, &after, ignore_whitespace).unwrap_or_else(|| {
            diff.binary = true;
            String::new()
        })
    } else {
        git.run_with_env(&args, &LITERAL)?
    };
    if output.len() > MAX_DIFF_BYTES {
        diff.too_large = true;
    } else {
        parse_into(&output, &mut diff);
        if diff
            .hunks
            .iter()
            .map(|hunk| hunk.lines.len())
            .sum::<usize>()
            > MAX_LINES
        {
            diff.hunks.clear();
            diff.too_large = true;
        }
    }
    if let Some(change) = submodule_change(&diff) {
        diff.submodule = Some(with_commits(&git, file, change));
        diff.hunks.clear();
        diff.additions = 0;
        diff.deletions = 0;
        return Ok(diff);
    }
    let media = media_type(file);
    // Git LFS files diff as their small pointer files: compare the real files instead,
    // line by line when they're text, by their sizes (or as media) otherwise.
    if diff.lfs {
        diff.binary = true;
        diff.hunks.clear();
        diff.additions = 0;
        diff.deletions = 0;
        // Pictures, sounds and videos aren't text; SVGs and 3D models can be (OBJ, glTF).
        let binary_media = media.is_some_and(|(kind, mime)| !also_text(kind, mime));
        if !binary_media {
            let before = read_side(&git, &plan.before, file, true, Some(MAX_TEXT_BYTES));
            let after = read_side(&git, &plan.after, file, true, Some(MAX_TEXT_BYTES));
            if let Some(output) = text_diff(&git, file, &before, &after, ignore_whitespace) {
                diff.binary = false;
                if output.len() > MAX_DIFF_BYTES {
                    diff.too_large = true;
                } else {
                    parse_into(&output, &mut diff);
                }
                if diff.binary || diff.too_large {
                    diff.hunks.clear();
                }
            }
            diff.size_before = before.size;
            diff.size_after = after.size;
        }
    }
    // Shown as what they are: pictures, sounds and videos (never text), and SVGs and 3D
    // models (also when they're text, which then shows line by line too).
    if let Some((kind, mime)) = media
        && (diff.binary || diff.lfs || also_text(kind, mime))
    {
        let format = file
            .rsplit_once('.')
            .map(|(_, ext)| ext.to_ascii_lowercase())
            .unwrap_or_default();
        let texture = crate::textures::reads(&format);
        let limit = Some(if texture {
            TEXTURE_LIMIT
        } else {
            media_limit(kind)
        });
        let before = read_side(&git, &plan.before, file, diff.lfs, limit);
        let after = read_side(&git, &plan.after, file, diff.lfs, limit);
        diff.size_before = before.size;
        diff.size_after = after.size;
        let mut media = Media {
            kind,
            format,
            before: None,
            after: None,
            before_dimensions: None,
            after_dimensions: None,
            before_note: None,
            after_note: None,
        };
        if texture {
            (media.before, media.before_dimensions, media.before_note) =
                texture_side(&media.format, before.data);
            (media.after, media.after_dimensions, media.after_note) =
                texture_side(&media.format, after.data);
        } else {
            media.before = before.data.map(|bytes| data_url(mime, &bytes));
            media.after = after.data.map(|bytes| data_url(mime, &bytes));
        }
        // An Unreal asset without a thumbnail on either side: a binary file like any other.
        let pictureless = crate::textures::optional(&media.format)
            && media.before.is_none()
            && media.after.is_none();
        diff.media = (!pictureless).then_some(media);
    } else if diff.binary || diff.too_large {
        let before = read_side(&git, &plan.before, file, diff.lfs, None);
        let after = read_side(&git, &plan.after, file, diff.lfs, None);
        diff.size_before = before.size;
        diff.size_after = after.size;
    }
    Ok(diff)
}

/// Whether `file` isn't in the index, and whether it's there with conflicts. Read from the
/// index itself, rather than asked of git: starting git takes long inside WSL.
fn in_index(repo: &gix::Repository, git: &Git, file: &str) -> (bool, bool) {
    let index = repo
        .index_or_empty()
        .ok()
        // One with whole folders in place of their files (a sparse index) has to be asked.
        .filter(|index| !index.is_sparse());
    let Some(index) = index else {
        let listed = |option| git.run_with_env(&["ls-files", option, "--", file], &LITERAL);
        return (
            listed("--error-unmatch").is_err(),
            listed("--unmerged").is_ok_and(|listing| !listing.trim().is_empty()),
        );
    };
    match index.entry_range(file.as_bytes().as_bstr()) {
        Some(entries) => (
            false,
            index.entries()[entries]
                .iter()
                .any(|entry| entry.stage_raw() != 0),
        ),
        None => (true, false),
    }
}

/// What to compare: the revisions for `git diff`, and where each side's content is.
struct Plan {
    revisions: Vec<String>,
    before: Side,
    after: Side,
}

fn plan(
    repo: &gix::Repository,
    source: &DiffSource,
    file: &str,
    before_path: &str,
    conflicted: bool,
    untracked: bool,
) -> Result<Plan> {
    Ok(match source {
        DiffSource::Commit { id } => {
            let id = commit_id(repo, id)?.to_string();
            let parent = first_parent(repo, &id);
            Plan {
                before: Side::Blob(format!("{parent}:{before_path}")),
                after: Side::Blob(format!("{id}:{file}")),
                revisions: vec![parent, id],
            }
        }
        DiffSource::Range { from, to } => {
            let from = commit_id(repo, from)?.to_string();
            let to = commit_id(repo, to)?.to_string();
            Plan {
                before: Side::Blob(format!("{from}:{before_path}")),
                after: Side::Blob(format!("{to}:{file}")),
                revisions: vec![from, to],
            }
        }
        DiffSource::Staged => Plan {
            revisions: vec!["--cached".into()],
            before: Side::Blob(format!("HEAD:{before_path}")),
            after: Side::Blob(format!(":{file}")),
        },
        // A conflicted file is compared with the last commit: its conflict markers show.
        DiffSource::Unstaged if conflicted => Plan {
            revisions: vec!["HEAD".into()],
            before: Side::Blob(format!("HEAD:{file}")),
            after: Side::Worktree,
        },
        DiffSource::Unstaged if untracked => Plan {
            revisions: Vec::new(),
            before: Side::Missing,
            after: Side::Worktree,
        },
        DiffSource::Unstaged => Plan {
            revisions: Vec::new(),
            before: Side::Blob(format!(":{file}")),
            after: Side::Worktree,
        },
        DiffSource::Conflict { from, to } => {
            let swapped = sides_swapped(repo);
            let side = |version: &ConflictVersion| {
                Side::Blob(format!(":{}:{file}", version.stage(swapped)))
            };
            Plan {
                revisions: Vec::new(),
                before: side(from),
                after: side(to),
            }
        }
    })
}

/// A commit's first parent, or the empty tree for a repository's first commit.
fn first_parent(repo: &gix::Repository, id: &str) -> String {
    gix::ObjectId::from_hex(id.as_bytes())
        .ok()
        .and_then(|id| repo.find_commit(id).ok())
        .and_then(|commit| {
            commit
                .parent_ids()
                .next()
                .map(|parent| parent.detach().to_string())
        })
        .unwrap_or_else(|| EMPTY_TREE.to_owned())
}

#[cfg(test)]
mod tests;
