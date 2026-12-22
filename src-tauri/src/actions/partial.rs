//! Staging, unstaging and throwing away some of a file's changed lines, rather than the
//! whole file: a patch with just those lines, made from git's own diff and applied with
//! `git apply` (to the index, or to the file).

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::Extra;
use super::backups::{DISCARDED, forget_old_discards};
use super::support::{now_millis, ref_id};
use super::validate::check_file_paths;
use crate::error::Result;
use crate::git::Git;

mod patch;

use patch::partial_patch;

/// What to do with the chosen lines.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum LineMode {
    /// Add them to what's staged (from the file's unstaged changes).
    Stage,
    /// Take them out of what's staged (from its staged changes).
    Unstage,
    /// Undo them in the file itself (from its unstaged changes).
    Discard,
}

/// Stage, unstage or throw away the changes on some lines of `file`.
pub(super) fn apply_lines(
    repo: &gix::Repository,
    git: &Git,
    file: String,
    mode: LineMode,
    added: Vec<u32>,
    removed: Vec<u32>,
    extra: &mut Extra,
) -> Result<String> {
    let checked = check_file_paths(std::slice::from_ref(&file))?;
    let file = checked[0];
    let added: BTreeSet<u32> = added.into_iter().collect();
    let removed: BTreeSet<u32> = removed.into_iter().collect();
    let pathspec = format!(":(literal){file}");
    let mut args = vec![
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "-U3",
    ];
    if mode == LineMode::Unstage {
        args.push("--cached");
    }
    args.extend(["--", &pathspec]);
    let diff = git.run_bytes(&args, None)?;
    let patch = partial_patch(&diff, &added, &removed, mode != LineMode::Stage)?;

    let saved = PatchFile::write(&patch)?;
    let file_path = git.path_arg(&saved.0)?;
    let file_path = file_path.as_str();
    let mut apply = vec!["apply", "--whitespace=nowarn"];
    match mode {
        LineMode::Stage => apply.push("--cached"),
        LineMode::Unstage => apply.extend(["--cached", "--reverse"]),
        LineMode::Discard => apply.push("--reverse"),
    }
    apply.push(file_path);
    if mode == LineMode::Discard {
        // Kept for a while (like discarded files), so it can be undone.
        let blob = git.run(&["hash-object", "-w", file_path])?;
        let reference = format!("{DISCARDED}{}", now_millis());
        git.run(&[
            "apply",
            "--check",
            "--whitespace=nowarn",
            "--reverse",
            file_path,
        ])?;
        git.run(&["update-ref", &reference, blob.trim()])?;
        git.run(&apply)?;
        forget_old_discards(repo, git);
        extra.backup = Some(reference);
    } else {
        git.run(&apply)?;
    }
    let lines = added.len() + removed.len();
    let what = format!(
        "{} of {file}",
        if lines == 1 {
            "1 line".to_owned()
        } else {
            format!("{lines} lines")
        }
    );
    Ok(match mode {
        LineMode::Stage => format!("Staged {what}"),
        LineMode::Unstage => format!("Unstaged {what}"),
        LineMode::Discard => format!("Discarded {what}"),
    })
}

/// Put back lines thrown away by [`apply_lines`], kept as a patch at `reference`.
pub(super) fn restore_discarded_lines(
    repo: &gix::Repository,
    git: &Git,
    reference: &str,
) -> Result<String> {
    if !reference.starts_with(DISCARDED) || ref_id(repo, reference).is_none() {
        return Err("Those changes aren't kept any more.".into());
    }
    let patch = git.run_bytes(&["cat-file", "blob", reference], None)?;
    let saved = PatchFile::write(&patch)?;
    git.run(&["apply", "--whitespace=nowarn", &git.path_arg(&saved.0)?])
        .map_err(|e| format!("Couldn't put the lines back: the file has changed since. ({e})"))?;
    git.run(&["update-ref", "-d", reference])?;
    Ok("Put the discarded lines back".into())
}

/// Whether `reference` (a discarded change) is a patch of some lines, rather than files.
pub(super) fn is_discarded_lines(git: &Git, reference: &str) -> bool {
    git.run(&["cat-file", "-t", reference])
        .is_ok_and(|kind| kind.trim() == "blob")
}

/// A patch in a temporary file for `git apply`, deleted when dropped.
struct PatchFile(std::path::PathBuf);

impl PatchFile {
    fn write(patch: &[u8]) -> Result<Self> {
        use std::sync::atomic::{AtomicU64, Ordering};
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let path = std::env::temp_dir().join(format!(
            "tributary-lines-{}-{}.patch",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::write(&path, patch).map_err(|e| format!("Couldn't write the patch: {e}"))?;
        Ok(PatchFile(path))
    }
}

impl Drop for PatchFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}
