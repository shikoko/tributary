//! Reading git's diff output into hunks and lines (see `diff`).

use std::path::Path;

use super::reading::{Read, is_text};
use super::{DiffLine, FileDiff, Hunk, LineKind, MAX_DIFF_BYTES};
use crate::git::Git;

/// The diff of two versions of a file that are text (Git LFS files, read in full), from
/// `git diff --no-index` on copies of them. None when either isn't text, or wasn't read.
pub(super) fn text_diff(
    git: &Git,
    file: &str,
    before: &Read,
    after: &Read,
    ignore_whitespace: bool,
) -> Option<String> {
    let side = |read: &Read| -> Option<Vec<u8>> {
        match (&read.size, &read.data) {
            // Missing on this side (added or deleted): compare with nothing.
            (None, _) => Some(Vec::new()),
            (Some(_), Some(bytes)) if is_text(bytes) => Some(bytes.clone()),
            _ => None,
        }
    };
    let (old, new) = (side(before)?, side(after)?);
    // Copies with the file's own name, so git's diff drivers and section names still apply.
    static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let folder = std::env::temp_dir().join(format!(
        "tributary-diff-{}-{}",
        std::process::id(),
        COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    let name = crate::actions::support::file_name(file);
    let (a, b) = (folder.join("a").join(name), folder.join("b").join(name));
    let written = std::fs::create_dir_all(folder.join("a"))
        .and_then(|_| std::fs::create_dir_all(folder.join("b")))
        .and_then(|_| std::fs::write(&a, &old))
        .and_then(|_| std::fs::write(&b, &new));
    let output = written.ok().and_then(|_| {
        let mut args = vec!["diff", "--no-index", "--no-color", "--no-ext-diff"];
        if ignore_whitespace {
            args.push("-w");
        }
        args.extend(["--", "a", "b"]);
        let output = git
            .command_in(&folder, &args, &[("GIT_TERMINAL_PROMPT", "0")])
            .ok()?
            .output()
            .ok()?;
        // Exit code 1 means "they differ".
        matches!(output.status.code(), Some(0 | 1))
            .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
    });
    let _ = std::fs::remove_dir_all(&folder);
    output
}

/// A new file's content as a diff that adds every line (or says it's binary).
pub(super) fn new_file_diff(file: &Path) -> String {
    let Ok(bytes) = std::fs::read(file) else {
        return String::new();
    };
    if bytes.len() > MAX_DIFF_BYTES || bytes[..bytes.len().min(8000)].contains(&0) {
        return if bytes.len() > MAX_DIFF_BYTES {
            "x".repeat(MAX_DIFF_BYTES + 1)
        } else {
            "Binary files /dev/null and b/file differ\n".to_owned()
        };
    }
    let text = String::from_utf8_lossy(&bytes);
    let lines: Vec<&str> = text.lines().collect();
    let mut diff = format!("@@ -0,0 +1,{} @@\n", lines.len());
    for line in lines {
        diff.push('+');
        diff.push_str(line);
        diff.push('\n');
    }
    diff
}

/// Read git's unified diff into hunks and line counts.
pub(super) fn parse_into(output: &str, diff: &mut FileDiff) {
    let (mut old, mut new) = (0u32, 0u32);
    for line in output.lines() {
        if line.starts_with("Binary files ") || line.starts_with("GIT binary patch") {
            diff.binary = true;
            continue;
        }
        if let Some(header) = line.strip_prefix("@@ ") {
            let Some((ranges, section)) = header.split_once(" @@") else {
                continue;
            };
            let mut parts = ranges.split(' ');
            old = start_of(parts.next().unwrap_or_default());
            new = start_of(parts.next().unwrap_or_default());
            diff.hunks.push(Hunk {
                section: section.trim().to_owned(),
                lines: Vec::new(),
            });
            continue;
        }
        let Some(hunk) = diff.hunks.last_mut() else {
            continue;
        };
        let (kind, text) = match line.as_bytes().first() {
            Some(b'+') => (LineKind::Added, &line[1..]),
            Some(b'-') => (LineKind::Removed, &line[1..]),
            Some(b' ') => (LineKind::Context, &line[1..]),
            // "\ No newline at end of file", or the next file's header.
            _ => continue,
        };
        let numbers = match kind {
            LineKind::Added => (None, Some(next(&mut new))),
            LineKind::Removed => (Some(next(&mut old)), None),
            LineKind::Context => (Some(next(&mut old)), Some(next(&mut new))),
        };
        match kind {
            LineKind::Added => diff.additions += 1,
            LineKind::Removed => diff.deletions += 1,
            LineKind::Context => {}
        }
        hunk.lines.push(DiffLine {
            kind,
            old: numbers.0,
            new: numbers.1,
            text: text.to_owned(),
        });
    }
}

/// "-12,7" → 12.
fn start_of(range: &str) -> u32 {
    range
        .trim_start_matches(['-', '+'])
        .split(',')
        .next()
        .and_then(|start| start.parse().ok())
        .unwrap_or(0)
}

fn next(counter: &mut u32) -> u32 {
    // A range starting at 0 is empty; its first line is line 1.
    *counter = (*counter).max(1);
    let line = *counter;
    *counter += 1;
    line
}
