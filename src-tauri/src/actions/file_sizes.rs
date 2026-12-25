//! How big changed files are, before the change and after it, and when yours last changed, for
//! the lists of files.
//!
//! A file stored with Git LFS has the size of the file itself: git only has a small pointer to
//! it, which says how big it is. Only sizes are read, not files: of the files in git, only the
//! ones the size of a pointer are looked into, so thousands of files take a moment.

use std::collections::HashMap;
use std::ops::RangeInclusive;
use std::path::Path;
use std::time::UNIX_EPOCH;

use gix::bstr::ByteSlice;
use gix::index::entry::Flags;
use serde::Serialize;
use ts_rs::TS;

use super::DiffSource;
use super::lfs_count::pointer;
use super::validate::{check_file_paths, commit_id};
use crate::error::{Error, Result};
use crate::repo::{FileChange, FileStatus, Versions, differences, versions_in};

/// How big a Git LFS pointer can be: from its version and the file's id alone, to git-lfs's limit.
const POINTER: RangeInclusive<u64> = 99..=1024;
/// Text files up to this size are read to find how they'd be on disk ([`as_on_disk`]).
const TEXT_AT_MOST: u64 = 1024 * 1024;
/// How many files are looked at at a time: on a network share, or inside WSL from Windows, each
/// one on disk or in git is a trip there and back.
const AT_A_TIME: usize = 8;
/// Shorter lists are looked at one by one.
const WORTH_SHARING: usize = 16;
/// The index notes only the low 32 bits of a file's size: it's believed for files up to this.
const NOTED_AT_MOST: u64 = 1_000_000_000;
/// Changes that aren't staged are looked up in .gitattributes from this size: nobody is warned
/// about a smaller file outside Git LFS (Settings' limit is 1 MB or more).
const WARNED_ABOUT_FROM: u64 = 1_000_000;
/// Folders kept read while looking files up in a commit: many are in the same few.
const FOLDERS_KEPT: usize = 16 * 1024 * 1024;

/// A changed file's size, in bytes, before the change and after it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FileSize {
    /// None for a new file, or when it isn't known.
    pub before: Option<u64>,
    /// None for a deleted file, or when it isn't known.
    pub after: Option<u64>,
    /// Git LFS stores it (its newest version), or will once it's staged. Never for a file under
    /// 1 MB that isn't staged: it isn't looked up.
    pub lfs: bool,
    /// When the file last changed on disk (Unix time), a staged one before it was staged. Only
    /// for staged and unstaged files that aren't deleted: git doesn't keep it.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changed_at: Option<i64>,
}

/// A file as git keeps it.
#[derive(Clone, Copy)]
struct Stored {
    bytes: u64,
    lfs: bool,
}

/// A file as it is on disk.
#[derive(Clone, Copy)]
struct OnDisk {
    bytes: u64,
    changed_at: Option<i64>,
}

/// How big the files `source` changed are, by path: a commit's or a comparison's own files, or
/// the `files` with staged or unstaged changes. Those whose size can't be told (submodules,
/// whole new folders, what a partial clone left out) aren't in it.
pub fn file_sizes(
    path: &Path,
    source: &DiffSource,
    files: &[FileChange],
) -> Result<HashMap<String, FileSize>, Error> {
    let mut repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    repo.object_cache_size_if_unset(FOLDERS_KEPT);
    let versions = match source {
        DiffSource::Commit { id } => versions_in(&repo, commit_id(&repo, id)?)?,
        DiffSource::Range { from, to } => {
            differences(&repo, Some(commit_id(&repo, from)?), commit_id(&repo, to)?)?
        }
        DiffSource::Staged => staged(&repo, files),
        DiffSource::Unstaged => return unstaged(&repo, files),
        // Its versions are shown with their sizes where the conflict is.
        DiffSource::Conflict { .. } => Vec::new(),
    };
    let noted = match source {
        DiffSource::Staged => Some(noted_times(&repo, files)?),
        _ => None,
    };
    Ok(look_at_each(&repo, &versions, |repo, (path, versions)| {
        let before = versions.before.and_then(|id| stored(repo, id));
        let after = versions.after.and_then(|id| stored(repo, id));
        let newest = after.or(before)?;
        let size = FileSize {
            before: before.map(|file| file.bytes),
            after: after.map(|file| file.bytes),
            lfs: newest.lfs,
            changed_at: noted.as_ref().and_then(|noted| {
                versions.after?;
                noted.get(path).copied().or_else(|| {
                    // Not noted for a file with only some of its lines staged.
                    on_disk(&repo.workdir()?.join(path))?.changed_at
                })
            }),
        };
        Some((path.clone(), size))
    }))
}

/// The sizes `look` finds for `items`, by path. A long list is shared out among threads, each
/// with the repository opened for it.
fn look_at_each<T: Sync>(
    repo: &gix::Repository,
    items: &[T],
    look: impl Fn(&gix::Repository, &T) -> Option<(String, FileSize)> + Sync,
) -> HashMap<String, FileSize> {
    if items.len() < WORTH_SHARING {
        return items.iter().filter_map(|item| look(repo, item)).collect();
    }
    let shared = repo.clone().into_sync();
    let (shared, look) = (&shared, &look);
    std::thread::scope(|scope| {
        let parts: Vec<_> = items
            .chunks(items.len().div_ceil(AT_A_TIME))
            .map(|part| {
                scope.spawn(move || {
                    let repo = shared.to_thread_local();
                    part.iter()
                        .filter_map(|item| look(&repo, item))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        parts
            .into_iter()
            .flat_map(|part| part.join().unwrap_or_default())
            .collect()
    })
}

/// The size of version `id` of a file, or for a Git LFS pointer, the file's it stands for.
fn stored(repo: &gix::Repository, id: gix::ObjectId) -> Option<Stored> {
    let header = repo.find_header(id).ok()?;
    let bytes = header.size();
    if POINTER.contains(&bytes)
        && let Ok(object) = repo.find_object(id)
        && let Some((_, real)) = pointer(&object.data)
    {
        return Some(Stored {
            bytes: real,
            lfs: true,
        });
    }
    Some(Stored { bytes, lfs: false })
}

/// Whether there was a version of the file before the change: a copy is all new, though it was
/// made from another file.
fn had_one_before(status: FileStatus) -> bool {
    !matches!(
        status,
        FileStatus::Added | FileStatus::Untracked | FileStatus::Copied
    )
}

/// The path a changed file had before the change.
fn path_before(file: &FileChange) -> &str {
    file.old_path.as_deref().unwrap_or(&file.path)
}

/// The versions the staged `files` are between: in the last commit, and in the index.
fn staged(repo: &gix::Repository, files: &[FileChange]) -> Vec<(String, Versions)> {
    // None before the first commit.
    let head = repo.head_tree().ok();
    let index = repo.index_or_empty().ok();
    files
        .iter()
        .map(|file| {
            let before = head
                .as_ref()
                .filter(|_| had_one_before(file.status))
                .and_then(|tree| tree.lookup_entry_by_path(path_before(file)).ok()?)
                .filter(|entry| entry.mode().is_blob_or_symlink())
                .map(|entry| entry.object_id());
            let after = index
                .as_ref()
                .filter(|_| file.status != FileStatus::Deleted)
                .and_then(|index| entry(index, &file.path))
                .map(|entry| entry.id);
            (file.path.clone(), Versions { before, after })
        })
        .collect()
}

/// When each of the staged `files` last changed on disk before it was staged, as git noted then:
/// none of them needs to be looked at.
fn noted_times(
    repo: &gix::Repository,
    files: &[FileChange],
) -> Result<HashMap<String, i64>, Error> {
    let paths: Vec<String> = files.iter().map(|file| file.path.clone()).collect();
    check_file_paths(&paths)?;
    let Ok(index) = repo.index_or_empty() else {
        return Ok(HashMap::new());
    };
    Ok(paths
        .into_iter()
        .filter_map(|path| {
            let noted = entry(&index, &path)?.stat.mtime.secs;
            (noted != 0).then_some((path, i64::from(noted)))
        })
        .collect())
}

/// The staged version of the file at `path`, unless it's a submodule or only marked to be
/// added (`git add --intent-to-add`), without anything in it yet.
fn entry<'index>(
    index: &'index gix::index::State,
    path: &str,
) -> Option<&'index gix::index::Entry> {
    index
        .entry_by_path(path.as_bytes().as_bstr())
        .filter(|entry| {
            entry.mode != gix::index::entry::Mode::COMMIT
                && !entry.flags.contains(Flags::INTENT_TO_ADD)
        })
}

/// How big the unstaged `files` are: as they were staged or committed, and on disk now.
fn unstaged(
    repo: &gix::Repository,
    files: &[FileChange],
) -> Result<HashMap<String, FileSize>, Error> {
    let Some(workdir) = repo.workdir() else {
        return Ok(HashMap::new());
    };
    let paths: Vec<String> = files.iter().map(|file| file.path.clone()).collect();
    check_file_paths(&paths)?;
    let index = repo.index_or_empty().ok();
    let staged: Option<&gix::index::State> = index.as_ref().map(|index| &****index);
    let mut found = look_at_each(repo, files, |repo, file| {
        let path = workdir.join(&file.path);
        let on_disk = on_disk(&path);
        let now = on_disk.map(|file| file.bytes);
        let entry = staged
            .filter(|_| had_one_before(file.status))
            .and_then(|index| entry(index, path_before(file)));
        let (before, after) = match entry {
            Some(entry) => unstaged_sizes(repo, entry, &path, now),
            None => (None, now),
        };
        (before.is_some() || after.is_some()).then(|| {
            let size = FileSize {
                before,
                after,
                lfs: false,
                changed_at: on_disk.and_then(|file| file.changed_at),
            };
            (file.path.clone(), size)
        })
    });
    if let Some(index) = &index {
        look_up_lfs(repo, index, &mut found);
    }
    Ok(found)
}

/// Whether each of the big files among `sizes` goes to Git LFS when it's staged, as
/// .gitattributes says.
fn look_up_lfs(
    repo: &gix::Repository,
    index: &gix::index::State,
    sizes: &mut HashMap<String, FileSize>,
) {
    let mut big: Vec<(&String, &mut FileSize)> = sizes
        .iter_mut()
        .filter(|(_, size)| size.after.is_some_and(|after| after >= WARNED_ABOUT_FROM))
        .collect();
    if big.is_empty() {
        return;
    }
    // Those in one folder together: its .gitattributes is read once.
    big.sort_unstable_by_key(|(path, _)| *path);
    let source = gix::worktree::stack::state::attributes::Source::WorktreeThenIdMapping;
    let Ok(mut attributes) = repo.attributes_only(index, source) else {
        return;
    };
    let mut matches = attributes.selected_attribute_matches(["filter"]);
    for (path, size) in big {
        let Ok(here) = attributes.at_entry(path.as_bytes().as_bstr(), None) else {
            continue;
        };
        here.matching_attributes(&mut matches);
        size.lfs = matches.iter_selected().any(|found| {
            matches!(found.assignment.state, gix::attrs::StateRef::Value(value) if value.as_bstr() == "lfs")
        });
    }
}

/// The file at `path` as it is on disk, unless it's a folder or isn't there. A link has its own
/// size, as git keeps it, not that of what it leads to.
fn on_disk(path: &Path) -> Option<OnDisk> {
    let metadata = std::fs::symlink_metadata(path).ok()?;
    let changed_at = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|since| since.as_secs() as i64);
    (!metadata.is_dir()).then_some(OnDisk {
        bytes: metadata.len(),
        changed_at,
    })
}

/// The sizes of the file at `path`, whose staged version is `entry` and which is `now` bytes
/// long on disk: before, and now.
fn unstaged_sizes(
    repo: &gix::Repository,
    entry: &gix::index::Entry,
    path: &Path,
    now: Option<u64>,
) -> (Option<u64>, Option<u64>) {
    // git notes how big a file was on disk when it wrote or staged it, Git LFS's own size and
    // Windows' line endings included: its version of it needn't be opened. Not for one that may
    // have been, or be, a Git LFS pointer, or that may be too big for the note.
    let noted = u64::from(entry.stat.size);
    let believed = |bytes: u64| bytes <= NOTED_AT_MOST && !POINTER.contains(&bytes);
    if noted != 0 && believed(noted) && now.is_none_or(believed) {
        return (Some(noted), now);
    }
    match stored(repo, entry.id) {
        // One that isn't downloaded is a pointer on disk too.
        Some(kept) if kept.lfs => (Some(kept.bytes), now.map(|bytes| real_size(path, bytes))),
        Some(kept) => (Some(as_on_disk(repo, entry, kept.bytes, path, now)), now),
        None => (None, now),
    }
}

/// The size of the file at `path`, `bytes` long on disk: that of the file it stands for, if
/// it's a Git LFS pointer.
fn real_size(path: &Path, bytes: u64) -> u64 {
    if !POINTER.contains(&bytes) {
        return bytes;
    }
    std::fs::read(path)
        .ok()
        .and_then(|content| Some(pointer(&content)?.1))
        .unwrap_or(bytes)
}

/// How big the staged version of a file (`bytes` long in git) was on disk, to compare with the
/// one there `now`. On Windows, git usually writes text with Windows' line endings (CRLF),
/// which it doesn't keep: a file of a thousand lines is a thousand bytes bigger on disk.
fn as_on_disk(
    repo: &gix::Repository,
    entry: &gix::index::Entry,
    bytes: u64,
    path: &Path,
    now: Option<u64>,
) -> u64 {
    // git notes how big the file was on disk when it wrote or staged it (the low 32 bits).
    if entry.stat.size != 0 {
        let noted = u64::from(entry.stat.size);
        return if bytes < u64::from(u32::MAX) {
            noted
        } else {
            bytes
        };
    }
    // Or not, like after unstaging it. If the file has Windows' line endings and git's version
    // of it doesn't, git's version had them too on disk.
    if bytes > TEXT_AT_MOST || now.is_none_or(|now| now > TEXT_AT_MOST) {
        return bytes;
    }
    let windows = |text: &[u8]| text.contains_str("\r\n");
    let Ok(kept) = repo.find_object(entry.id) else {
        return bytes;
    };
    if windows(&kept.data) || !std::fs::read(path).is_ok_and(|content| windows(&content)) {
        return bytes;
    }
    bytes + kept.data.iter().filter(|&&byte| byte == b'\n').count() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_pointer_is_shorter_than_the_ones_looked_into() {
        let shortest = format!("version https://git-lfs\noid sha256:{}", "a".repeat(64));
        assert!(pointer(shortest.as_bytes()).is_some());
        assert_eq!(shortest.len() as u64, *POINTER.start());
    }
}
