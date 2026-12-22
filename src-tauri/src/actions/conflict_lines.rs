//! Where the lines of each conflict in a file come from: finding them in one side's version
//! of the file, and reading who `git blame` says wrote them.

use std::collections::HashMap;
use std::ops::Range;

use super::conflict_sides::SideCommit;

/// One side's lines of a conflict, by their places in the file with that side of every
/// conflict taken.
type Block = Range<usize>;

/// How many lines around a conflict's are compared to tell which of several places it's at.
const CONTEXT: usize = 20;

/// Which of git's two sides of a conflict: "ours" comes first in the markers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum GitSide {
    Ours,
    Theirs,
}

/// Where the lines of each conflict in `text` (a file with git's conflict markers) are in
/// `version`, one side's version of the file: line numbers from 0. None for one that isn't
/// there, or that has no lines on this side. Empty when the markers don't add up.
pub(super) fn places(text: &str, version: &str, side: GitSide) -> Vec<Option<Block>> {
    let Some((lines, blocks)) = with_side(text, side) else {
        return Vec::new();
    };
    let version: Vec<&str> = version.lines().collect();
    let mut from = 0;
    blocks
        .iter()
        .map(|block| {
            let found = find(&lines, block, &version, from)?;
            from = found.end;
            Some(found)
        })
        .collect()
}

/// The file's lines with one `side` of every conflict taken, and where each conflict's are.
fn with_side(text: &str, side: GitSide) -> Option<(Vec<&str>, Vec<Block>)> {
    #[derive(PartialEq)]
    enum Part {
        Clean,
        Ours,
        Base,
        Theirs,
    }
    let marks = |line: &str, sign: &str| {
        line.strip_prefix(sign)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(' '))
    };
    let mut part = Part::Clean;
    let (mut lines, mut blocks) = (Vec::new(), Vec::new());
    let mut start = 0;
    for line in text.lines() {
        if part == Part::Clean && marks(line, "<<<<<<<") {
            part = Part::Ours;
            start = lines.len();
        } else if part == Part::Ours && marks(line, "|||||||") {
            part = Part::Base;
        } else if matches!(part, Part::Ours | Part::Base) && marks(line, "=======") {
            part = Part::Theirs;
        } else if part == Part::Theirs && marks(line, ">>>>>>>") {
            part = Part::Clean;
            blocks.push(start..lines.len());
        } else if match part {
            Part::Clean => true,
            Part::Ours => side == GitSide::Ours,
            Part::Theirs => side == GitSide::Theirs,
            Part::Base => false,
        } {
            lines.push(line);
        }
    }
    (part == Part::Clean).then_some((lines, blocks))
}

/// Where `block` of `lines` is in `version`, from the line `from` on. Among several places,
/// the one with the most of the same lines around it.
fn find(lines: &[&str], block: &Block, version: &[&str], from: usize) -> Option<Block> {
    let wanted = &lines[block.clone()];
    if wanted.is_empty() {
        return None;
    }
    let same = |a: &[&str], b: &[&str]| a.iter().zip(b).filter(|(a, b)| a == b).count();
    let around = |at: usize| {
        let before = same(&reversed(&lines[..block.start]), &reversed(&version[..at]));
        let after = at + wanted.len();
        let rest = &version[after..version.len().min(after + CONTEXT)];
        before + same(&lines[block.end..], rest)
    };
    let mut best: Option<(usize, usize)> = None;
    for at in from..(version.len() + 1).saturating_sub(wanted.len()) {
        if version[at..at + wanted.len()] != *wanted {
            continue;
        }
        let score = around(at);
        if best.is_none_or(|(_, most)| score > most) {
            best = Some((at, score));
        }
    }
    best.map(|(at, _)| at..at + wanted.len())
}

/// The last [`CONTEXT`] of `lines`, the last one first.
fn reversed<'a>(lines: &[&'a str]) -> Vec<&'a str> {
    lines.iter().rev().take(CONTEXT).copied().collect()
}

/// Who wrote each line, by line number from 0: `git blame --porcelain`'s `output`. Lines
/// from before the commits it looked in are left out.
pub(super) fn parse_blame(output: &str) -> HashMap<usize, SideCommit> {
    /// A commit as it's read: git says what it is the first time it comes up only.
    #[derive(Default, Clone)]
    struct Commit {
        author: String,
        time: i64,
        summary: String,
        before: bool,
    }
    let mut commits: HashMap<&str, Commit> = HashMap::new();
    let mut lines = Vec::new();
    let mut current = "";
    for line in output.lines() {
        if line.starts_with('\t') {
            current = "";
            continue;
        }
        let (word, rest) = line.split_once(' ').unwrap_or((line, ""));
        if current.is_empty() {
            let place = rest.split(' ').nth(1).and_then(|n| n.parse::<usize>().ok());
            if let Some(at) = place.and_then(|n| n.checked_sub(1)) {
                lines.push((at, word));
                commits.entry(word).or_default();
                current = word;
            }
            continue;
        }
        let commit = commits.entry(current).or_default();
        match word {
            "author" => rest.clone_into(&mut commit.author),
            "author-time" => commit.time = rest.parse().unwrap_or_default(),
            "summary" => rest.clone_into(&mut commit.summary),
            "boundary" => commit.before = true,
            _ => {}
        }
    }
    lines
        .into_iter()
        .filter_map(|(at, id)| {
            let commit = commits.get(id).filter(|commit| !commit.before)?;
            Some((
                at,
                SideCommit {
                    id: id.to_owned(),
                    summary: commit.summary.clone(),
                    author: commit.author.clone(),
                    time: commit.time,
                },
            ))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = "a\n}\n<<<<<<< HEAD\nmine\n}\n||||||| base\nold\n=======\ntheirs\n>>>>>>> feature\nb\n<<<<<<< HEAD\n}\n=======\n>>>>>>> feature\nc\n";

    #[test]
    fn finds_each_conflict_in_a_side() {
        // The second conflict's "}" is the last one, between b and c.
        let mine = "}\na\n}\nmine\n}\nb\n}\nc\n";
        assert_eq!(places(TEXT, mine, GitSide::Ours), [Some(3..5), Some(6..7)]);
        // Theirs removed the second's lines: they're nowhere.
        assert_eq!(
            places(TEXT, "a\n}\ntheirs\nb\nc\n", GitSide::Theirs),
            [Some(2..3), None]
        );
        // Not in this version at all.
        assert_eq!(places(TEXT, "x\n", GitSide::Theirs), [None, None]);
    }

    #[test]
    fn picks_the_place_with_the_same_lines_around_it() {
        let text = "x\ny\n<<<<<<< HEAD\nsame\n=======\nother\n>>>>>>> f\nz\n";
        assert_eq!(
            places(text, "same\nq\nsame\nx\ny\nsame\nz\n", GitSide::Ours),
            [Some(5..6)]
        );
    }

    #[test]
    fn matches_files_with_windows_line_endings() {
        let text = "a\r\n<<<<<<< HEAD\r\nmine\r\n=======\r\ntheirs\r\n>>>>>>> f\r\n";
        assert_eq!(places(text, "a\nmine\n", GitSide::Ours), [Some(1..2)]);
    }

    #[test]
    fn gives_up_on_markers_that_dont_add_up() {
        assert!(places("<<<<<<< HEAD\nmine\n", "mine\n", GitSide::Ours).is_empty());
        assert!(places("no conflicts\n", "no conflicts\n", GitSide::Ours).is_empty());
    }

    #[test]
    fn reads_who_wrote_each_line() {
        let output = "\
aaa 3 4 2
author Maya Chen
author-mail <maya@example.com>
author-time 1700000000
summary Save drafts
filename src/store.ts
\tconst drafts = 1;
aaa 4 5
\tauthor Nobody
bbb 1 6 1
author Priya Nair
author-time 1600000000
summary Start
boundary
filename src/store.ts
\t}
";
        let lines = parse_blame(output);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[&3].summary, "Save drafts");
        assert_eq!(lines[&4], lines[&3]);
        assert_eq!(lines[&3].author, "Maya Chen");
        assert_eq!(lines[&3].time, 1_700_000_000);
        // From before the two sides split.
        assert!(!lines.contains_key(&5));
        assert!(parse_blame("").is_empty());
    }
}
