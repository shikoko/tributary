//! What's sent about the staged changes: each file's part of the diff, cut short where it's
//! long, and the whole kept under a limit (see `ai`).

use std::path::Path;

use super::{MOST_IN_ALL, MOST_PER_FILE, MessageStyle, RECENT};
use crate::error::Result;
use crate::git::Git;

/// What's sent about the staged changes.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Staged {
    /// The changes, as a diff, cut short where it's long.
    pub(super) diff: String,
    /// How many files' changes are in it.
    pub(super) files: u32,
    /// Files whose contents aren't sent: in Git LFS, or not text.
    pub(super) left_out: Vec<String>,
    /// Files only named, after the limit was reached.
    pub(super) only_named: Vec<String>,
    pub(super) shortened: bool,
}

/// A file's part of a diff: from its "diff --git" line to the next one.
fn file_parts(diff: &str) -> Vec<&str> {
    let mut starts: Vec<usize> = diff
        .match_indices("diff --git ")
        .filter(|(at, _)| *at == 0 || diff.as_bytes()[at - 1] == b'\n')
        .map(|(at, _)| at)
        .collect();
    starts.push(diff.len());
    starts
        .windows(2)
        .map(|pair| &diff[pair[0]..pair[1]])
        .collect()
}

/// The file a part of a diff is about.
pub(super) fn file_of(part: &str) -> String {
    let line = |prefix: &str| {
        part.lines()
            .find_map(|line| line.strip_prefix(prefix))
            .filter(|path| *path != "/dev/null")
            .map(|path| path.trim_end_matches('\t').to_owned())
    };
    line("+++ b/")
        .or_else(|| line("--- a/"))
        .or_else(|| line("rename to "))
        .or_else(|| {
            // "diff --git a/<path> b/<path>": the same path twice, when it wasn't renamed.
            let rest = part.lines().next()?.strip_prefix("diff --git a/")?;
            let half = rest.len().checked_sub(3)? / 2;
            (rest.get(half..half + 3) == Some(" b/")).then(|| rest[..half].to_owned())
        })
        .unwrap_or_else(|| "a file".to_owned())
}

/// Text cut at a line's end at most `most` bytes in, and how many lines were left off.
pub(super) fn cut(text: &str, most: usize) -> (&str, usize) {
    if text.len() <= most {
        return (text, 0);
    }
    let mut end = most;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    let end = text[..end].rfind('\n').map_or(end, |at| at + 1);
    (&text[..end], text[end..].lines().count())
}

/// The staged changes, as sent: Git LFS and binary files only named, each file's changes
/// cut short at [`MOST_PER_FILE`], and only names after [`MOST_IN_ALL`].
pub(super) fn read_staged(diff: &str) -> Staged {
    let mut staged = Staged::default();
    for part in file_parts(diff) {
        let file = file_of(part);
        // A pointer's first line, added, removed or unchanged around a new oid.
        let in_lfs = part.lines().any(|line| {
            line.starts_with(['+', '-', ' '])
                && line[1..].starts_with("version https://git-lfs.github.com/spec/")
        });
        let binary = part
            .lines()
            .any(|line| line.starts_with("Binary files ") || line == "GIT binary patch");
        if in_lfs || binary {
            staged.left_out.push(file);
            continue;
        }
        if staged.diff.len() >= MOST_IN_ALL {
            staged.only_named.push(file);
            staged.shortened = true;
            continue;
        }
        let (kept, left) = cut(part, MOST_PER_FILE);
        staged.diff.push_str(kept);
        if left > 0 {
            staged
                .diff
                .push_str(&format!("… ({left} more lines of this file not shown)\n"));
            staged.shortened = true;
        }
        staged.files += 1;
    }
    staged
}

/// What's needed from the repository: the staged changes, the branch, and the last commits'
/// summaries when the message is to read like them.
pub(super) fn gather(
    path: &Path,
    style: MessageStyle,
) -> Result<(Staged, Option<String>, Vec<String>)> {
    let git = Git::find(path.to_owned())?;
    let diff = git.run_bytes(
        &[
            "-c",
            "core.quotepath=false",
            "diff",
            "--cached",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--find-renames",
            "--src-prefix=a/",
            "--dst-prefix=b/",
        ],
        None,
    )?;
    let diff = String::from_utf8_lossy(&diff);
    if diff.trim().is_empty() {
        return Err("Stage the changes the message is for first.".into());
    }
    let staged = read_staged(&diff);
    let branch = git
        .run(&["symbolic-ref", "--short", "-q", "HEAD"])
        .ok()
        .map(|branch| branch.trim().to_owned())
        .filter(|branch| !branch.is_empty());
    let recent = match style {
        // A repository with no commits yet has no style to follow.
        MessageStyle::Repository => git
            .run(&["log", "-n", RECENT, "--no-merges", "--format=%s"])
            .map(|log| {
                log.lines()
                    .map(str::to_owned)
                    .filter(|line| !line.is_empty())
                    .collect()
            })
            .unwrap_or_default(),
        _ => Vec::new(),
    };
    Ok((staged, branch, recent))
}
