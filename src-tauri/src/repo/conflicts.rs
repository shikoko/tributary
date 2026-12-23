//! The files a merge, rebase, cherry-pick or revert stopped at: what's wrong in each, and how
//! the ones already fixed were. git keeps how a fixed file conflicted until the merge is
//! committed (its index's "resolve undo"), which is also what puts a conflict back.

use std::collections::BTreeMap;
use std::path::Path;

use gix::bstr::ByteSlice;
use gix::state::InProgress;
use serde::Serialize;
use ts_rs::TS;

use super::operation::operation_under_way;
use crate::git::Git;

/// Files bigger than this aren't fixed line by line in the app, or their conflicts counted.
pub const MAX_CONFLICT_BYTES: u64 = 5 * 1024 * 1024;
/// With more conflicted files than this, only this many have their conflicts counted: the
/// files are read again each time the repository is.
const COUNTED_FILES: usize = 200;

/// A file with conflicts, or one that had them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ConflictedFile {
    pub path: String,
    pub kind: ConflictKind,
    /// How many conflicts there are in its text. None when it isn't text, when it can't be
    /// merged line by line, and once it's fixed.
    pub conflicts: Option<u32>,
    /// How it was fixed, or None while it isn't.
    pub fixed: Option<FixedWith>,
}

/// What each side did to a conflicted file. "Mine" is the checked-out branch, or the branch
/// being rebased.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ConflictKind {
    /// Both sides changed it (or added it, each their own).
    BothChanged,
    /// Mine deleted it, theirs changed it.
    MineDeleted,
    /// Theirs deleted it, mine changed it.
    TheirsDeleted,
    /// Neither has it any more, like a file each side renamed to something else.
    BothDeleted,
    /// Only one side has it, like what a file was renamed to there.
    OnlyMine,
    OnlyTheirs,
}

/// What a conflicted file was fixed with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum FixedWith {
    Mine,
    Theirs,
    /// It's deleted.
    Deleted,
    /// Something else: some of each side, or written by hand.
    Edited,
}

/// The versions of a file git has in a conflict, by their object ids: before either change
/// (stage 1), git's "ours" (stage 2) and its "theirs" (stage 3).
type Stages = [Option<gix::ObjectId>; 3];

/// Whether git's "ours" is the other side: while rebasing, it's the branch being rebased
/// onto, and "theirs" is your own commit being made again on top of it.
pub(crate) fn sides_swapped(repo: &gix::Repository) -> bool {
    matches!(
        repo.state(),
        Some(InProgress::Rebase | InProgress::RebaseInteractive | InProgress::ApplyMailboxRebase)
    )
}

/// Whether `repo` has files with conflicts that aren't fixed yet, from a merge or the like, or
/// from a stash.
pub(crate) fn has_unfixed_conflicts(repo: &gix::Repository) -> bool {
    repo.index_or_empty()
        .is_ok_and(|index| index.entries().iter().any(|entry| entry.stage_raw() != 0))
}

/// The conflicted files of `repo`, whose index is `index`, and (while a merge or the like is
/// going on) the ones already fixed, by their paths.
pub(super) fn conflicted_files(
    repo: &gix::Repository,
    index: &gix::index::State,
) -> Vec<ConflictedFile> {
    let swapped = sides_swapped(repo);
    let mut unfixed: BTreeMap<String, Stages> = BTreeMap::new();
    for entry in index.entries() {
        let stage = entry.stage_raw() as usize;
        if (1..=3).contains(&stage) {
            let path = entry.path(index).to_str_lossy().into_owned();
            unfixed.entry(path).or_default()[stage - 1] = Some(entry.id);
        }
    }
    let workdir = repo.workdir();
    let mut files: Vec<ConflictedFile> = unfixed
        .iter()
        .enumerate()
        .filter_map(|(at, (path, stages))| {
            let kind = kind(stages, swapped)?;
            let counted = kind == ConflictKind::BothChanged && at < COUNTED_FILES;
            Some(ConflictedFile {
                path: path.clone(),
                kind,
                conflicts: workdir
                    .filter(|_| counted)
                    .and_then(|folder| count_conflicts(repo, &folder.join(path), stages[1])),
                fixed: None,
            })
        })
        .collect();
    // Asking git takes a moment, so only while there can be any.
    if operation_under_way(repo)
        && let Some(folder) = workdir
    {
        for (path, stages) in fixed_stages(folder) {
            let Some(kind) = kind(&stages, swapped) else {
                continue;
            };
            if unfixed.contains_key(&path) {
                continue;
            }
            let now = index
                .entry_by_path(path.as_str().into())
                .map(|entry| entry.id);
            files.push(ConflictedFile {
                path,
                kind,
                conflicts: None,
                fixed: Some(fixed_with(&stages, now, swapped)),
            });
        }
        files.sort_by(|a, b| a.path.cmp(&b.path));
    }
    files
}

/// What each side did, from the versions there are.
fn kind(stages: &Stages, swapped: bool) -> Option<ConflictKind> {
    let [base, ours, theirs] = stages.map(|stage| stage.is_some());
    let (mine, theirs) = if swapped {
        (theirs, ours)
    } else {
        (ours, theirs)
    };
    Some(match (base, mine, theirs) {
        (_, true, true) => ConflictKind::BothChanged,
        (true, true, false) => ConflictKind::TheirsDeleted,
        (true, false, true) => ConflictKind::MineDeleted,
        (true, false, false) => ConflictKind::BothDeleted,
        (false, true, false) => ConflictKind::OnlyMine,
        (false, false, true) => ConflictKind::OnlyTheirs,
        (false, false, false) => return None,
    })
}

/// What a file that conflicted as `stages` was fixed with: `now` is what's staged for it.
fn fixed_with(stages: &Stages, now: Option<gix::ObjectId>, swapped: bool) -> FixedWith {
    let [_, ours, theirs] = *stages;
    let (mine, theirs) = if swapped {
        (theirs, ours)
    } else {
        (ours, theirs)
    };
    match now {
        None => FixedWith::Deleted,
        Some(_) if now == mine => FixedWith::Mine,
        Some(_) if now == theirs => FixedWith::Theirs,
        Some(_) => FixedWith::Edited,
    }
}

/// How the files fixed since the merge stopped had conflicted, as git remembers it. gix
/// reads that part of the index but doesn't give it out.
fn fixed_stages(workdir: &Path) -> BTreeMap<String, Stages> {
    Git::find(workdir.to_owned())
        .map(|git| git.in_background())
        .and_then(|git| git.run(&["ls-files", "--resolve-undo", "--full-name", "-z"]))
        .map(|output| parse_stages(&output))
        .unwrap_or_default()
}

/// `git ls-files`' "<mode> <id> <stage>\t<path>" records, a NUL after each.
fn parse_stages(output: &str) -> BTreeMap<String, Stages> {
    let mut files: BTreeMap<String, Stages> = BTreeMap::new();
    for record in output.split('\0') {
        let Some((info, path)) = record.split_once('\t') else {
            continue;
        };
        let mut words = info.split(' ').skip(1);
        let id = words
            .next()
            .and_then(|id| gix::ObjectId::from_hex(id.as_bytes()).ok());
        let stage = words.next().and_then(|stage| stage.parse::<usize>().ok());
        if let (Some(id), Some(stage @ 1..=3)) = (id, stage) {
            files.entry(path.to_owned()).or_default()[stage - 1] = Some(id);
        }
    }
    files
}

/// How many conflicts git marked in the file at `path`, or None when it isn't text to fix
/// line by line. `ours` is git's version of its own side.
fn count_conflicts(
    repo: &gix::Repository,
    path: &Path,
    ours: Option<gix::ObjectId>,
) -> Option<u32> {
    let size = std::fs::metadata(path).ok()?.len();
    if size > MAX_CONFLICT_BYTES {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    if !mergeable_text(&bytes) {
        return None;
    }
    let marks = count_marks(&bytes);
    if marks == 0 && ours.is_some_and(|ours| is_blob(repo, ours, &bytes)) {
        return None;
    }
    u32::try_from(marks).ok()
}

/// How many conflicts git marked in a file's content.
pub(crate) fn count_marks(bytes: &[u8]) -> usize {
    bytes
        .lines()
        .filter(|line| line.starts_with(b"<<<<<<< ") || line.trim_end() == b"<<<<<<<")
        .count()
}

/// Whether the conflicted `file`, whose content on the disk is `bytes`, is just as git's own
/// side has it: what git leaves when it's told not to merge files like it.
pub(crate) fn left_as_ours(repo: &gix::Repository, file: &str, bytes: &[u8]) -> bool {
    let Ok(index) = repo.index_or_empty() else {
        return false;
    };
    index
        .entry_by_path_and_stage(file.into(), gix::index::entry::Stage::Ours)
        .is_some_and(|entry| is_blob(repo, entry.id, bytes))
}

/// Whether `bytes`, a file's on the disk, are what's in the blob `id`, whichever line endings
/// each has.
fn is_blob(repo: &gix::Repository, id: gix::ObjectId, bytes: &[u8]) -> bool {
    let without_returns = |bytes: &[u8]| -> Vec<u8> {
        bytes
            .iter()
            .copied()
            .filter(|&byte| byte != b'\r')
            .collect()
    };
    repo.find_object(id)
        .is_ok_and(|blob| without_returns(&blob.data) == without_returns(bytes))
}

/// Whether a conflicted file's content is text to fix line by line: not a binary file, and
/// not a Git LFS file, whose conflict is between two small pointers to the real files.
pub(crate) fn mergeable_text(bytes: &[u8]) -> bool {
    !bytes.contains(&0) && !bytes.starts_with(b"version https://git-lfs")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(digit: u8) -> Option<gix::ObjectId> {
        let hex = [digit; 40];
        Some(gix::ObjectId::from_hex(&hex).unwrap())
    }

    #[test]
    fn says_what_each_side_did() {
        let (one, two, three) = (id(b'1'), id(b'2'), id(b'3'));
        let cases = [
            ([one, two, three], ConflictKind::BothChanged),
            ([None, two, three], ConflictKind::BothChanged),
            ([one, two, None], ConflictKind::TheirsDeleted),
            ([one, None, three], ConflictKind::MineDeleted),
            ([one, None, None], ConflictKind::BothDeleted),
            ([None, two, None], ConflictKind::OnlyMine),
            ([None, None, three], ConflictKind::OnlyTheirs),
        ];
        for (stages, expected) in cases {
            assert_eq!(kind(&stages, false), Some(expected), "{stages:?}");
        }
        assert_eq!(kind(&[None, None, None], false), None);
    }

    #[test]
    fn names_the_sides_the_other_way_round_while_rebasing() {
        let (one, two, three) = (id(b'1'), id(b'2'), id(b'3'));
        assert_eq!(
            kind(&[one, two, None], true),
            Some(ConflictKind::MineDeleted)
        );
        assert_eq!(
            kind(&[None, None, three], true),
            Some(ConflictKind::OnlyMine)
        );
        let stages = [one, two, three];
        assert_eq!(fixed_with(&stages, two, false), FixedWith::Mine);
        assert_eq!(fixed_with(&stages, two, true), FixedWith::Theirs);
        assert_eq!(fixed_with(&stages, three, true), FixedWith::Mine);
        assert_eq!(fixed_with(&stages, one, true), FixedWith::Edited);
        assert_eq!(fixed_with(&stages, None, true), FixedWith::Deleted);
    }

    #[test]
    fn reads_the_versions_git_lists() {
        let (one, two) = ("1".repeat(40), "2".repeat(40));
        let files = parse_stages(&format!(
            "100644 {one} 1\tart/my file.png\u{0}100644 {two} 3\tart/my file.png\u{0}100644 {two} 2\tb.txt\u{0}"
        ));
        assert_eq!(files.len(), 2);
        assert_eq!(files["art/my file.png"], [id(b'1'), None, id(b'2')]);
        assert_eq!(files["b.txt"], [None, id(b'2'), None]);
        assert!(parse_stages("").is_empty());
        assert!(parse_stages("nonsense\u{0}100644 zz 9\tx\u{0}").is_empty());
    }

    #[test]
    fn tells_text_from_files_that_cant_be_merged_by_line() {
        assert!(mergeable_text(
            b"<<<<<<< HEAD\none\n=======\ntwo\n>>>>>>> b\n"
        ));
        assert!(mergeable_text(b""));
        assert!(!mergeable_text(b"PNG\0\0"));
        assert!(!mergeable_text(
            b"version https://git-lfs.github.com/spec/v1\n<<<<<<< HEAD\noid sha256:1\n"
        ));
    }
}
