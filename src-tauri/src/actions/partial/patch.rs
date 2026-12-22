//! The patch with only some of a file's changed lines, made from git's diff of the file.

use std::collections::BTreeSet;

/// One patch line: its first character (' ', '+', '-' or '\\') and the rest, as bytes
/// (the file needn't be UTF-8).
type Line<'a> = (u8, &'a [u8]);

/// From `diff` (git's diff of one file), a patch with only the changes on the `added`
/// lines (numbered as after the change) and `removed` lines (numbered as before it).
///
/// Applied forwards (`reverse` false, for staging), the other changes are left out: added
/// lines are dropped and removed lines stay, as context. Applied in reverse (unstaging,
/// discarding), the other changes are what's there already: added lines stay, as
/// context, and removed lines are dropped.
pub(super) fn partial_patch(
    diff: &[u8],
    added: &BTreeSet<u32>,
    removed: &BTreeSet<u32>,
    reverse: bool,
) -> Result<Vec<u8>, String> {
    let mut lines: Vec<&[u8]> = diff.split(|&byte| byte == b'\n').collect();
    if lines.last().is_some_and(|line| line.is_empty()) {
        lines.pop();
    }
    let Some(first_hunk) = lines.iter().position(|line| line.starts_with(b"@@")) else {
        return Err(
            if lines.iter().any(|line| line.starts_with(b"Binary files")) {
                "This file isn't text, so it can't be split into lines.".into()
            } else {
                "There are no changed lines here any more.".into()
            },
        );
    };
    let header = &lines[..first_hunk];

    let mut found_added = BTreeSet::new();
    let mut found_removed = BTreeSet::new();
    // Whether some changes are left out, which turns a new or deleted file into a change.
    let mut partial = false;
    let mut hunks: Vec<Vec<u8>> = Vec::new();
    // How far the side being written has moved from the side being matched, so far.
    let mut shift: i64 = 0;
    let mut index = first_hunk;
    while index < lines.len() {
        let (old_start, new_start) = parse_hunk_header(lines[index])
            .ok_or_else(|| "Couldn't read git's diff of this file.".to_owned())?;
        index += 1;
        let (mut old_number, mut new_number) = (old_start, new_start);
        let mut body: Vec<Line> = Vec::new();
        let mut changed = false;
        let mut kept_last = false;
        while index < lines.len() && !lines[index].starts_with(b"@@") {
            let line = lines[index];
            index += 1;
            let (&sign, text) = line.split_first().unwrap_or((&b' ', &[]));
            match sign {
                b'+' => {
                    let chosen = added.contains(&new_number);
                    found_added.insert(new_number);
                    new_number += 1;
                    kept_last = chosen || reverse;
                    if chosen {
                        body.push((b'+', text));
                        changed = true;
                    } else {
                        partial = true;
                        if reverse {
                            body.push((b' ', text));
                        }
                    }
                }
                b'-' => {
                    let chosen = removed.contains(&old_number);
                    found_removed.insert(old_number);
                    old_number += 1;
                    kept_last = chosen || !reverse;
                    if chosen {
                        body.push((b'-', text));
                        changed = true;
                    } else {
                        partial = true;
                        if !reverse {
                            body.push((b' ', text));
                        }
                    }
                }
                // "\ No newline at end of file", about the line before it.
                b'\\' => {
                    if kept_last {
                        body.push((b'\\', text));
                    }
                }
                _ => {
                    body.push((b' ', text));
                    old_number += 1;
                    new_number += 1;
                    kept_last = true;
                }
            }
        }
        if !changed {
            continue;
        }
        let old_count = body
            .iter()
            .filter(|(sign, _)| matches!(sign, b' ' | b'-'))
            .count() as i64;
        let new_count = body
            .iter()
            .filter(|(sign, _)| matches!(sign, b' ' | b'+'))
            .count() as i64;
        // The side that's matched keeps its numbers; the other follows the changes so far.
        // An empty range is numbered by the line before it.
        let (old_at, new_at) = if reverse {
            let new_at = i64::from(new_start);
            let old_at = new_at + shift - i64::from(old_count == 0 && new_count > 0);
            shift += old_count - new_count;
            (old_at, new_at)
        } else {
            let old_at = i64::from(old_start);
            let new_at = old_at + shift - i64::from(new_count == 0 && old_count > 0);
            shift += new_count - old_count;
            (old_at, new_at)
        };
        let mut hunk = format!("@@ -{old_at},{old_count} +{new_at},{new_count} @@\n").into_bytes();
        for (sign, text) in body {
            hunk.push(sign);
            hunk.extend_from_slice(text);
            hunk.push(b'\n');
        }
        hunks.push(hunk);
    }

    if !added.is_subset(&found_added) || !removed.is_subset(&found_removed) {
        return Err(
            "The file has changed since these lines were shown. Look again and try once more."
                .into(),
        );
    }
    if hunks.is_empty() {
        return Err("Choose some added or removed lines first.".into());
    }

    let mut patch = Vec::new();
    for line in header {
        // Mode changes go with the whole file, not some of its lines.
        if line.starts_with(b"old mode ")
            || line.starts_with(b"new mode ")
            || line.starts_with(b"index ")
        {
            continue;
        }
        if partial {
            // Part of a new (or deleted) file is a change to the file, not a new one.
            if line.starts_with(b"new file mode ") || line.starts_with(b"deleted file mode ") {
                continue;
            }
            if *line == b"--- /dev/null" {
                patch.extend(other_side(header, b"+++ ", b"--- ", b'b', b'a'));
                patch.push(b'\n');
                continue;
            }
            if *line == b"+++ /dev/null" {
                patch.extend(other_side(header, b"--- ", b"+++ ", b'a', b'b'));
                patch.push(b'\n');
                continue;
            }
        }
        patch.extend_from_slice(line);
        patch.push(b'\n');
    }
    for hunk in hunks {
        patch.extend(hunk);
    }
    Ok(patch)
}

/// The "--- a/path" line for a file that only has "+++ b/path" (or the other way round):
/// the same path (quoted or not) with the other side's prefix.
fn other_side(header: &[&[u8]], has: &[u8], wants: &[u8], from: u8, to: u8) -> Vec<u8> {
    let Some(line) = header
        .iter()
        .find(|line| line.starts_with(has) && !line.ends_with(b"/dev/null"))
    else {
        return wants.to_vec();
    };
    let mut path = line[has.len()..].to_vec();
    // `b/path`, or `"b/pa\th"` when git quotes it.
    let at = usize::from(path.first() == Some(&b'"'));
    if path.get(at) == Some(&from) {
        path[at] = to;
    }
    let mut result = wants.to_vec();
    result.extend(path);
    result
}

/// `@@ -12,7 +12,9 @@ fn main()` → (12, 12).
fn parse_hunk_header(line: &[u8]) -> Option<(u32, u32)> {
    let text = std::str::from_utf8(line).ok()?;
    let mut parts = text.split(' ');
    parts.next()?;
    let start = |part: &str, sign: char| -> Option<u32> {
        part.strip_prefix(sign)?.split(',').next()?.parse().ok()
    };
    let old = start(parts.next()?, '-')?;
    let new = start(parts.next()?, '+')?;
    Some((old, new))
}

#[cfg(test)]
mod tests;
