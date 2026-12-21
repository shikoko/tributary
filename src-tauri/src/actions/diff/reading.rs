//! Reading one side of a file's change: from a commit, the index or the working tree, through
//! Git LFS when the file is stored there (see `diff`).

use super::{MAX_DIFF_BYTES, Side};
use crate::actions::support::LITERAL;
use crate::git::Git;

pub(super) struct Read {
    pub(super) size: Option<u64>,
    pub(super) data: Option<Vec<u8>>,
}

/// One side's size, and its bytes when they're wanted and no bigger than `limit` (for a
/// Git LFS file, the real file rather than its pointer, when it's on this computer).
pub(super) fn read_side(git: &Git, side: &Side, file: &str, lfs: bool, limit: Option<u64>) -> Read {
    let fits = |size: u64| limit.is_some_and(|limit| size <= limit);
    let bytes = match side {
        Side::Missing => {
            return Read {
                size: None,
                data: None,
            };
        }
        Side::Worktree => {
            let path = git.workdir().join(file);
            let Ok(metadata) = std::fs::metadata(&path) else {
                return Read {
                    size: None,
                    data: None,
                };
            };
            // A pointer file is tiny: read it to tell.
            let wanted = fits(metadata.len()) || (lfs && metadata.len() < 1024);
            let data = if wanted {
                std::fs::read(&path).ok()
            } else {
                None
            };
            let pointer = data.as_deref().filter(|bytes| is_lfs_pointer(bytes));
            if let Some(pointer) = pointer {
                // Not downloaded: the pointer says how big it is.
                return Read {
                    size: pointer_size(pointer),
                    data: None,
                };
            }
            return Read {
                size: Some(metadata.len()),
                data,
            };
        }
        Side::Blob(spec) => match git.run_bytes(&["cat-file", "blob", spec], None) {
            Ok(bytes) => bytes,
            Err(_) => {
                return Read {
                    size: None,
                    data: None,
                };
            }
        },
    };
    if lfs && is_lfs_pointer(&bytes) {
        let size = pointer_size(&bytes);
        let data = size
            .is_some_and(fits)
            .then(|| {
                git.run_bytes(&["lfs", "smudge", "--", file], Some(&bytes))
                    .ok()
            })
            .flatten()
            .filter(|real| !is_lfs_pointer(real));
        return Read { size, data };
    }
    let size = Some(bytes.len() as u64);
    let data = fits(bytes.len() as u64).then_some(bytes);
    Read { size, data }
}

/// Text, as far as git would tell: no NUL bytes near the start, and not too long to show.
pub(super) fn is_text(bytes: &[u8]) -> bool {
    bytes.len() <= MAX_DIFF_BYTES && !bytes[..bytes.len().min(8000)].contains(&0)
}

pub(super) fn is_lfs_pointer(bytes: &[u8]) -> bool {
    bytes.len() < 1024 && bytes.starts_with(b"version https://git-lfs")
}

/// The real file's size, from a Git LFS pointer's `size` line.
pub(super) fn pointer_size(pointer: &[u8]) -> Option<u64> {
    String::from_utf8_lossy(pointer)
        .lines()
        .find_map(|line| line.strip_prefix("size ")?.trim().parse().ok())
}

pub(super) fn stored_with_lfs(git: &Git, file: &str) -> bool {
    git.run_with_env(&["check-attr", "filter", "--", file], &LITERAL)
        .is_ok_and(|output| output.trim_end().ends_with(": filter: lfs"))
}
