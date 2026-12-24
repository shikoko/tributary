//! Lines chosen at the end of a file that has no line break after its last line, in every
//! small change there is.

use super::*;

/// A file's lines: their text, and whether each ends in a line break.
type File<'a> = Vec<(&'a str, bool)>;

/// `texts` as a file that ends in a line break, or not.
fn file<'a>(texts: &[&'a str], ended: bool) -> File<'a> {
    let last = texts.len().saturating_sub(1);
    let line = |(at, text): (usize, &&'a str)| (*text, ended || at < last);
    texts.iter().enumerate().map(line).collect()
}

fn texts<'a>(file: &File<'a>) -> Vec<&'a str> {
    file.iter().map(|(text, _)| *text).collect()
}

/// Every file of up to `length` lines, each one of `words`.
fn files(words: &[&'static str], length: usize) -> Vec<Vec<&'static str>> {
    let mut all = vec![Vec::new()];
    let mut longest = all.clone();
    for _ in 0..length {
        longest = longest
            .iter()
            .flat_map(|start| {
                words
                    .iter()
                    .map(|word| [start.as_slice(), &[*word]].concat())
            })
            .collect();
        all.extend(longest.clone());
    }
    all
}

/// The diff of a file that starts with "top" and then changes from `before` to `after`, as
/// git writes it: with the lines `same` in both, if there are any, unchanged.
fn diff(before: &File, after: &File, same: Option<(usize, usize)>) -> String {
    let mut diff = format!(
        "--- a/f\n+++ b/f\n@@ -1,{} +1,{} @@\n top\n",
        before.len() + 1,
        after.len() + 1
    );
    let mut write = |sign: char, lines: &[(&str, bool)]| {
        for (text, ended) in lines {
            diff.push_str(&format!("{sign}{text}\n"));
            if !ended {
                diff.push_str("\\ No newline at end of file\n");
            }
        }
    };
    let (removed, added) = same.unwrap_or((before.len(), after.len()));
    write('-', &before[..removed]);
    write('+', &after[..added]);
    if let Some((removed, added)) = same {
        write(' ', &before[removed..=removed]);
        write('-', &before[removed + 1..]);
        write('+', &after[added + 1..]);
    }
    diff
}

/// What's in the file after "top" once `patch` is applied to it. Checks that the patch
/// matches all of `matched`, and that only a last line has no line break.
fn applied(patch: &[u8], matched: &File, reverse: bool) -> File<'static> {
    let patch = String::from_utf8(patch.to_vec()).unwrap().leak() as &'static str;
    let (matched_sign, written_sign) = if reverse { ('+', '-') } else { ('-', '+') };
    let mut sides: [File; 2] = [Vec::new(), Vec::new()];
    let mut on = [false, false];
    for line in patch
        .lines()
        .skip_while(|line| !line.starts_with("@@"))
        .skip(1)
    {
        let sign = line.chars().next().unwrap();
        if sign != '\\' {
            on = [sign != written_sign, sign != matched_sign];
        }
        for (side, _) in sides.iter_mut().zip(on).filter(|(_, on)| *on) {
            if sign == '\\' {
                side.last_mut().unwrap().1 = false;
            } else {
                assert!(
                    side.last().is_none_or(|last| last.1),
                    "joins lines: {patch}"
                );
                side.push((&line[1..], true));
            }
        }
    }
    let [before, after] = sides.map(|side| side[1..].to_vec());
    assert_eq!(&before, matched, "{patch}");
    after
}

/// The lines of `file` whose place is in `chosen` (bits), numbered as in the diff.
fn numbers(file: &File, chosen: usize) -> BTreeSet<u32> {
    (0..file.len())
        .filter(|at| chosen & (1 << at) != 0)
        .map(|at| at as u32 + 2)
        .collect()
}

/// Runs `check` for every small change between two files where one of them (or both) has no
/// line break at the end, and every choice of its lines, forwards and in reverse.
fn every_choice(mut check: impl FnMut(&File<'static>, &File<'static>, usize, usize, bool)) {
    let files = files(&["a", "b"], 3);
    for (before, after) in files
        .iter()
        .flat_map(|before| files.iter().map(move |after| (before, after)))
    {
        for (before_ended, after_ended) in [(false, true), (true, false), (false, false)] {
            let (before, after) = (file(before, before_ended), file(after, after_ended));
            if before.last() == after.last() {
                continue;
            }
            for removed in 0..1 << before.len() {
                for added in 0..1 << after.len() {
                    if removed + added > 0 {
                        check(&before, &after, removed, added, false);
                        check(&before, &after, removed, added, true);
                    }
                }
            }
        }
    }
}

/// The file once the chosen lines' patch is applied; none when it would change nothing.
fn result(
    before: &File,
    after: &File,
    removed: usize,
    added: usize,
    reverse: bool,
) -> Option<File<'static>> {
    let diff = diff(before, after, None);
    let (removed, added) = (numbers(before, removed), numbers(after, added));
    let patch = partial_patch(diff.as_bytes(), &added, &removed, reverse).ok()?;
    Some(applied(
        &patch,
        if reverse { after } else { before },
        reverse,
    ))
}

#[test]
fn changes_the_chosen_lines_and_no_others() {
    let mut refused = 0;
    every_choice(|before, after, removed, added, reverse| {
        let (matched, taken_out, written, put_in) = if reverse {
            (after, added, before, removed)
        } else {
            (before, removed, after, added)
        };
        let pick = |file: &File<'static>, chosen: usize, wanted: bool| -> Vec<&'static str> {
            let is_wanted = |at: &usize| (chosen & (1 << at) != 0) == wanted;
            (0..file.len())
                .filter(is_wanted)
                .map(|at| file[at].0)
                .collect()
        };
        let mut wanted = pick(matched, taken_out, false);
        wanted.extend(pick(written, put_in, true));
        wanted.sort_unstable();
        let Some(result) = result(before, after, removed, added, reverse) else {
            // Only a line break that the next lines need: taking it out changes nothing.
            let mut same = texts(matched);
            same.sort_unstable();
            assert_eq!(wanted, same);
            assert!(!written.last().unwrap().1);
            refused += 1;
            return;
        };
        let mut found = texts(&result);
        found.sort_unstable();
        assert_eq!(found, wanted);
        if put_in + 1 == 1 << written.len() && taken_out + 1 == 1 << matched.len() {
            assert_eq!(&result, written);
        }
    });
    assert!(refused > 0);
}

#[test]
fn puts_lines_where_they_go_when_the_file_ends_in_a_line_break() {
    let mut compared = 0;
    every_choice(|before, after, removed, added, reverse| {
        // The last line of one of the files, when the other has it with a line break. It's
        // clear which line that is when there's just one of them.
        let places = |file: &File, last: Option<&(&str, bool)>| -> Vec<usize> {
            let ended = last.filter(|last| !last.1).map(|last| (last.0, true));
            (0..file.len())
                .filter(|at| Some(file[*at]) == ended)
                .collect()
        };
        let same = match (places(after, before.last()), places(before, after.last())) {
            (in_after, in_before) if in_after.len() == 1 && in_before.is_empty() => {
                (before.len() - 1, in_after[0])
            }
            (in_after, in_before) if in_after.is_empty() && in_before.len() == 1 => {
                (in_before[0], after.len() - 1)
            }
            _ => return,
        };
        if removed & (1 << same.0) != 0 || added & (1 << same.1) != 0 {
            return;
        }
        let before_ended = file(&texts(before), true);
        let after_ended = file(&texts(after), true);
        let patch = partial_patch(
            diff(&before_ended, &after_ended, Some(same)).as_bytes(),
            &numbers(after, added),
            &numbers(before, removed),
            reverse,
        )
        .unwrap();
        let matched = if reverse { &after_ended } else { &before_ended };
        let expected = applied(&patch, matched, reverse);
        let result = result(before, after, removed, added, reverse).unwrap();
        assert_eq!(texts(&result), texts(&expected));
        compared += 1;
    });
    assert!(compared > 1000, "{compared}");
}
