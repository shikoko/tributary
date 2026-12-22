//! The patch with only some of a file's changed lines, made from git's diff of the file.

use std::collections::BTreeSet;

/// One line of git's diff: its text as bytes (the file needn't be UTF-8).
#[derive(Clone, Copy)]
struct DiffLine<'a> {
    /// ' ' for a line that's there before and after the change, '-' or '+'.
    sign: u8,
    text: &'a [u8],
    /// Whether it ends in a line break. Only a file's last line may not.
    ended: bool,
    chosen: bool,
}

/// One line of the patch, with its line break: none for a file's last line that has none.
#[derive(Clone, Copy)]
struct PatchLine<'a> {
    sign: u8,
    text: &'a [u8],
    line_break: &'static [u8],
}

/// The signs of the lines only on the side of the change that a patch is matched with, and
/// only on the side it writes.
#[derive(Clone, Copy)]
struct Sides {
    matched: u8,
    written: u8,
}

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
    let (header, mut rest) = lines.split_at(first_hunk);
    let sides = if reverse {
        Sides {
            matched: b'+',
            written: b'-',
        }
    } else {
        Sides {
            matched: b'-',
            written: b'+',
        }
    };

    let mut found_added = BTreeSet::new();
    let mut found_removed = BTreeSet::new();
    // Whether some changes are left out, which turns a new or deleted file into a change.
    let mut partial = false;
    let mut hunks: Vec<Vec<u8>> = Vec::new();
    // How far the side being written has moved from the side being matched, so far.
    let mut shift: i64 = 0;
    while let Some((hunk_header, after)) = rest.split_first() {
        let (old_start, new_start) = parse_hunk_header(hunk_header)
            .ok_or_else(|| "Couldn't read git's diff of this file.".to_owned())?;
        let end = after
            .iter()
            .position(|line| line.starts_with(b"@@"))
            .unwrap_or(after.len());
        let (hunk, next) = after.split_at(end);
        rest = next;

        let (mut old_number, mut new_number) = (old_start, new_start);
        let mut lines: Vec<DiffLine> = Vec::new();
        for line in hunk {
            let (&sign, text) = line.split_first().unwrap_or((&b' ', &[]));
            let chosen = match sign {
                b'+' => {
                    let number = new_number;
                    new_number += 1;
                    found_added.insert(number);
                    added.contains(&number)
                }
                b'-' => {
                    let number = old_number;
                    old_number += 1;
                    found_removed.insert(number);
                    removed.contains(&number)
                }
                // "\ No newline at end of file", about the line before it.
                b'\\' => {
                    if let Some(last) = lines.last_mut() {
                        last.ended = false;
                    }
                    continue;
                }
                _ => {
                    old_number += 1;
                    new_number += 1;
                    false
                }
            };
            let sign = if matches!(sign, b'+' | b'-') {
                sign
            } else {
                b' '
            };
            partial |= sign != b' ' && !chosen;
            lines.push(DiffLine {
                sign,
                text,
                ended: true,
                chosen,
            });
        }

        let body = chosen_changes(&lines, sides);
        if body.iter().all(|line| line.sign == b' ') {
            continue;
        }
        let count = |only: u8| {
            body.iter()
                .filter(|line| line.sign == b' ' || line.sign == only)
                .count() as i64
        };
        let (old_count, new_count) = (count(b'-'), count(b'+'));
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
        for line in body {
            line.write(&mut hunk);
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
        return Err(if added.is_empty() && removed.is_empty() {
            "Choose some added or removed lines first.".into()
        } else {
            "Only the line break at the end of this line changed, and it's needed for the lines after it. Choose those lines too."
                .into()
        });
    }

    let mut patch = patch_header(header, partial);
    for hunk in hunks {
        patch.extend(hunk);
    }
    Ok(patch)
}

impl PatchLine<'_> {
    /// Whether the two are the same in a file, line breaks included.
    fn is_like(&self, other: &Self) -> bool {
        let bytes = self.text.iter().chain(self.line_break);
        bytes.eq(other.text.iter().chain(other.line_break))
    }

    fn write(self, patch: &mut Vec<u8>) {
        patch.push(self.sign);
        patch.extend_from_slice(self.text);
        if self.line_break.is_empty() {
            patch.extend_from_slice(b"\n\\ No newline at end of file\n");
        } else {
            patch.extend_from_slice(self.line_break);
        }
    }
}

/// A hunk's lines with only the chosen changes: the others are left as they are on the side
/// that the patch is matched with.
fn chosen_changes<'a>(lines: &[DiffLine<'a>], sides: Sides) -> Vec<PatchLine<'a>> {
    let mut body: Vec<PatchLine> = in_order(lines, sides)
        .into_iter()
        .filter(|line| line.chosen || line.sign != sides.written)
        .map(|line| PatchLine {
            sign: if line.chosen { line.sign } else { b' ' },
            text: line.text,
            line_break: if line.ended { b"\n" } else { b"" },
        })
        .collect();

    // The file's last line may have no line break, and now have lines after it: without one,
    // git would join the next line to it.
    let is_written = |line: &PatchLine| line.sign == b' ' || line.sign == sides.written;
    let last = body.iter().rposition(is_written).unwrap_or(0);
    let Some(at) = body[..last]
        .iter()
        .position(|line| is_written(line) && line.line_break.is_empty())
    else {
        return body;
    };
    let unended = body[at];
    let ended = PatchLine {
        sign: sides.written,
        line_break: line_break_after(unended.text, lines),
        ..unended
    };
    if unended.sign == b' ' {
        // It has none on the side that's matched.
        body[at].sign = sides.matched;
        body.insert(at + 1, ended);
    } else if at > 0 && body[at - 1].sign == sides.matched && body[at - 1].is_like(&ended) {
        // Losing its line break was the change to it, so it stays as it is.
        body[at - 1].sign = b' ';
        body.remove(at);
    } else {
        body[at] = ended;
    }
    body
}

/// The line break to give the file's last line, which is `text`: the one that its other
/// lines have.
fn line_break_after(text: &[u8], lines: &[DiffLine]) -> &'static [u8] {
    let windows = lines
        .iter()
        .rfind(|line| line.ended)
        .is_some_and(|line| line.text.ends_with(b"\r"));
    if windows && !text.ends_with(b"\r") {
        b"\r\n"
    } else {
        b"\n"
    }
}

/// A hunk's lines, in the order to patch them in.
///
/// When lines were added after a last line that had no line break (or removed up to one that
/// has none now), that line changed too, by its line break. Git then shows all of the removed
/// lines and then all of the added ones, not which of them were before that line and which
/// after it: here they are, so that chosen ones go where they belong. A line whose line break
/// wasn't chosen is one unchanged line, as it is on the side that the patch is matched with.
fn in_order<'a>(lines: &[DiffLine<'a>], sides: Sides) -> Vec<DiffLine<'a>> {
    let changes = lines
        .iter()
        .rposition(|line| line.sign == b' ')
        .map_or(0, |unchanged| unchanged + 1);
    let (removed, added): (Vec<DiffLine>, Vec<DiffLine>) =
        lines[changes..].iter().partition(|line| line.sign == b'-');
    let Some((in_removed, in_added)) = same_last_line(&removed, &added) else {
        return lines.to_vec();
    };

    let mut ordered = lines[..changes].to_vec();
    ordered.extend(&removed[..in_removed]);
    ordered.extend(&added[..in_added]);
    let (matched, written) = if sides.matched == b'-' {
        (removed[in_removed], added[in_added])
    } else {
        (added[in_added], removed[in_removed])
    };
    if matched.chosen {
        ordered.extend([matched, written]);
    } else {
        ordered.push(DiffLine {
            sign: b' ',
            ..matched
        });
    }
    ordered.extend(&removed[in_removed + 1..]);
    ordered.extend(&added[in_added + 1..]);
    ordered
}

/// Where one of the files' last lines, without a line break, is in `removed` and in `added`,
/// when it's in both: with a line break in the other. Not when only one of the two is chosen,
/// which is about the whole line, not its line break.
fn same_last_line(removed: &[DiffLine], added: &[DiffLine]) -> Option<(usize, usize)> {
    let place_in = |others: &[DiffLine], last: Option<&DiffLine>| {
        let last = last.filter(|line| !line.ended)?;
        others.iter().position(|other| {
            other.ended
                && other.chosen == last.chosen
                && (other.text == last.text || other.text.strip_suffix(b"\r") == Some(last.text))
        })
    };
    if let Some(at) = place_in(added, removed.last()) {
        return Some((removed.len() - 1, at));
    }
    place_in(removed, added.last()).map(|at| (at, added.len() - 1))
}

/// The lines before a patch's first hunk, from the diff's.
fn patch_header(header: &[&[u8]], partial: bool) -> Vec<u8> {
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
    patch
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
mod last_line_tests;
#[cfg(test)]
mod tests;
