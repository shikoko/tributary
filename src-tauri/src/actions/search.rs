//! Searching every branch's history: for commits whose message, author or id matches, that
//! touched a file or folder, or that added or removed some code (`git log --grep`,
//! `--author`, `-- <path>`, `-S`), and for every kind at once.

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::{Error, Result};
use crate::git::Git;

/// At most this many commits are found.
const LIMIT: usize = 2000;

/// At most this many authors and files are listed in an overview.
const OVERVIEW_LIMIT: usize = 50;

/// What to search commits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "CommitSearchMode")]
pub enum SearchMode {
    /// Commits whose message (any line of it) contains the words, ignoring case.
    Messages,
    /// Commits whose author's name or email contains the words, ignoring case.
    Authors,
    /// Commits whose id starts with the text (four letters or more).
    Hashes,
    /// Commits that changed a file or folder whose path contains the words (or matches a
    /// pattern like `*.psd`).
    Files,
    /// Commits that added or removed the text (in any file).
    Code,
}

/// A commit found, with enough to list it before it's loaded in the history.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FoundCommit {
    pub id: String,
    pub summary: String,
    pub author: String,
    /// When it was made, in seconds since the Unix epoch.
    pub time: i64,
}

#[derive(Debug, Clone, Default, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    /// Newest first.
    pub ids: Vec<String>,
    /// The same commits, with their summaries.
    pub commits: Vec<FoundCommit>,
    /// More commits matched than were listed.
    pub truncated: bool,
    /// For a search of several ids at once ([`id_list`]): each id, in the order given, with
    /// the commits found that mention it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub listed: Option<Vec<Mentions>>,
}

/// One of the ids searched for together, and the commits found that mention it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Mentions {
    pub id: String,
    /// Newest first.
    pub commits: Vec<String>,
}

/// Someone whose commits matched, by name or email.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AuthorMatch {
    pub name: String,
    pub email: String,
    /// How many of their commits there are (up to the search's limit).
    pub commits: usize,
}

/// A file or folder whose path matched, and how many commits changed it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FileMatch {
    pub path: String,
    pub commits: usize,
}

/// Every kind of match for a search at once, but code (which takes longer, and is asked for
/// on its own).
#[derive(Debug, Clone, Default, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchOverview {
    pub messages: SearchResult,
    /// Most commits first.
    pub authors: Vec<AuthorMatch>,
    /// Most commits first.
    pub files: Vec<FileMatch>,
    /// The commits that changed those files.
    pub file_commits: SearchResult,
    pub hashes: SearchResult,
}

/// The pathspec for a file search: the text anywhere in a path, ignoring case, or (with
/// `*`, `?` or `[`) a pattern as typed.
fn path_pattern(query: &str) -> String {
    let query = query.trim().trim_start_matches(':');
    if query.contains(['*', '?', '[']) {
        format!(":(icase){query}")
    } else {
        format!(":(icase)*{query}*")
    }
}

/// A commit's line in `git log` output: its id, summary, author and time, split by NULs.
const FORMAT: &str = "--format=%x01%H%x00%s%x00%an%x00%at";

/// The commits in `git log` output written with [`FORMAT`] (other lines are left out).
fn found_commits(output: &str) -> Vec<FoundCommit> {
    output
        .lines()
        .filter_map(|line| {
            let mut parts = line.strip_prefix('\u{1}')?.split('\0');
            Some(FoundCommit {
                id: parts.next()?.to_owned(),
                summary: parts.next()?.to_owned(),
                author: parts.next()?.to_owned(),
                time: parts.next()?.trim().parse().unwrap_or(0),
            })
        })
        .collect()
}

/// [`SearchResult`] from the commits found, at most [`LIMIT`] of them.
fn result(mut commits: Vec<FoundCommit>) -> SearchResult {
    let truncated = commits.len() > LIMIT;
    commits.truncate(LIMIT);
    SearchResult {
        ids: commits.iter().map(|commit| commit.id.clone()).collect(),
        commits,
        truncated,
        listed: None,
    }
}

/// Whether `token` is a ticket or issue id: a word and a number joined by a dash
/// (`PROJ-123`), or # and a number (`#45`).
fn is_ticket(token: &str) -> bool {
    let digits = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    if let Some(number) = token.strip_prefix('#') {
        return digits(number);
    }
    let Some((key, number)) = token.rsplit_once('-') else {
        return false;
    };
    let mut chars = key.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
        && digits(number)
}

/// A list of ticket or issue ids pasted into the search box, like "PROJ-12, PROJ-15" or
/// "#12 #15": two or more, separated by spaces, commas or semicolons, each once. A commit
/// matches when its message mentions any of them as a whole ([`mentions`]). None for any
/// other search, which looks for the text as it is.
pub fn id_list(query: &str) -> Option<Vec<String>> {
    let mut ids: Vec<String> = Vec::new();
    for token in query
        .split(|c: char| c.is_whitespace() || c == ',' || c == ';')
        .filter(|token| !token.is_empty())
    {
        if !is_ticket(token) {
            return None;
        }
        if !ids.iter().any(|id| id.eq_ignore_ascii_case(token)) {
            ids.push(token.to_owned());
        }
    }
    (ids.len() >= 2).then_some(ids)
}

/// Whether `text` mentions id `id` as a whole, ignoring case: not as part of a longer one
/// (`PROJ-12` isn't in `PROJ-123`, `XPROJ-12` or `SUB-PROJ-12`).
pub fn mentions(text: &str, id: &str) -> bool {
    let text = text.to_ascii_lowercase();
    let id = id.to_ascii_lowercase();
    text.match_indices(&id).any(|(at, _)| {
        let before = text[..at].chars().next_back();
        let after = text[at + id.len()..].chars().next();
        !before.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
            && !after.is_some_and(|c| c.is_ascii_digit())
    })
}

/// `git log --grep`'s pattern (extended, ignoring case) for a message that mentions `id`
/// as [`mentions`] does.
fn mention_pattern(id: &str) -> String {
    format!("(^|[^[:alnum:]_-]){id}([^[:digit:]]|$)")
}

/// The commits whose messages mention any of `ids` (from [`id_list`]), with which mention each.
fn listed(git: &Git, head: bool, ids: &[String]) -> Result<SearchResult> {
    let mut options = vec![
        "--format=%x01%H%x00%s%x00%an%x00%at%x00%B".to_owned(),
        format!("--max-count={}", LIMIT + 1),
        "-i".into(),
        "-E".into(),
    ];
    options.extend(
        ids.iter()
            .map(|id| format!("--grep={}", mention_pattern(id))),
    );
    let output = log(git, head, &options, &[])?;
    let mut found = Vec::new();
    let mut bodies = Vec::new();
    for record in output.split('\u{1}').skip(1) {
        let mut parts = record.splitn(5, '\0');
        let (Some(id), Some(summary), Some(author), Some(time)) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        found.push(FoundCommit {
            id: id.to_owned(),
            summary: summary.to_owned(),
            author: author.to_owned(),
            time: time.trim().parse().unwrap_or(0),
        });
        bodies.push(parts.next().unwrap_or_default());
    }
    let mut result = result(found);
    result.listed = Some(
        ids.iter()
            .map(|id| Mentions {
                id: id.clone(),
                commits: result
                    .ids
                    .iter()
                    .zip(&bodies)
                    .filter(|(_, body)| mentions(body, id))
                    .map(|(commit, _)| commit.clone())
                    .collect(),
            })
            .collect(),
    );
    Ok(result)
}

/// The repository's git, and whether it has a commit checked out.
fn open(path: &Path) -> Result<(Git, bool)> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let workdir = repo
        .workdir()
        .map(Path::to_owned)
        .unwrap_or_else(|| repo.git_dir().to_owned());
    Ok((Git::find(workdir)?.in_background(), repo.head_id().is_ok()))
}

/// `git log` over every branch, remote branch and tag (and HEAD), with `options` before them
/// and `paths` after.
fn log(git: &Git, head: bool, options: &[String], paths: &[String]) -> Result<String> {
    let mut args: Vec<&str> = vec!["log"];
    args.extend(options.iter().map(String::as_str));
    args.extend(["--branches", "--remotes", "--tags"]);
    if head {
        args.push("HEAD");
    }
    if !paths.is_empty() {
        args.push("--");
        args.extend(paths.iter().map(String::as_str));
    }
    git.run(&args)
}

/// The query, checked: one line, and None when there's nothing to search for.
fn checked(query: &str) -> Result<Option<&str>> {
    let query = query.trim();
    if query.contains(['\n', '\r', '\0']) {
        return Err("Search for one line at a time.".into());
    }
    Ok((!query.is_empty()).then_some(query))
}

/// Whether `query` could be the start of a commit's id.
fn looks_like_id(query: &str) -> bool {
    (4..=40).contains(&query.len()) && query.bytes().all(|b| b.is_ascii_hexdigit())
}

/// The commits (in every branch, remote branch and tag) that match `query`.
pub fn search_commits(path: &Path, mode: SearchMode, query: &str) -> Result<SearchResult> {
    let Some(query) = checked(query)? else {
        return Ok(SearchResult::default());
    };
    let (git, head) = open(path)?;
    if mode == SearchMode::Messages
        && let Some(ids) = id_list(query)
    {
        return listed(&git, head, &ids);
    }
    Ok(result(commits_matching(&git, head, mode, query)?))
}

fn commits_matching(
    git: &Git,
    head: bool,
    mode: SearchMode,
    query: &str,
) -> Result<Vec<FoundCommit>> {
    let mut options = vec![FORMAT.to_owned(), format!("--max-count={}", LIMIT + 1)];
    let mut paths = Vec::new();
    // The text as one argument, so it can't be read as an option; as it is, not as a
    // pattern (-F); ignoring case (-i).
    match mode {
        SearchMode::Messages => {
            options.extend(["-i".into(), "-F".into(), format!("--grep={query}")]);
        }
        SearchMode::Authors => {
            options.extend(["-i".into(), "-F".into(), format!("--author={query}")]);
        }
        SearchMode::Code => options.push(format!("-S{query}")),
        SearchMode::Files => paths.push(path_pattern(query)),
        SearchMode::Hashes => return commits_by_id(git, query),
    }
    Ok(found_commits(&log(git, head, &options, &paths)?))
}

/// The commits whose ids start with `prefix` (none unless it could be the start of one).
fn commits_by_id(git: &Git, prefix: &str) -> Result<Vec<FoundCommit>> {
    if !looks_like_id(prefix) {
        return Ok(Vec::new());
    }
    let prefix = prefix.to_ascii_lowercase();
    // Every object whose id starts with it (blobs and trees too), then the commits among them.
    let objects = git
        .run(&["rev-parse", &format!("--disambiguate={prefix}")])
        .unwrap_or_default();
    let mut found = Vec::new();
    for id in objects
        .lines()
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .take(20)
    {
        let Ok(kind) = git.run(&["cat-file", "-t", id]) else {
            continue;
        };
        if kind.trim() == "commit" {
            found.extend(found_commits(&git.run(&["show", "-s", FORMAT, id])?));
        }
    }
    Ok(found)
}

/// Every kind of match for `query` at once (but code): commits by message and by id, the
/// authors whose names or emails match, and the files whose paths do, with the commits that
/// changed them.
pub fn search_overview(path: &Path, query: &str) -> Result<SearchOverview> {
    let Some(query) = checked(query)? else {
        return Ok(SearchOverview::default());
    };
    let (git, head) = open(path)?;
    let messages = match id_list(query) {
        Some(ids) => listed(&git, head, &ids)?,
        None => result(commits_matching(&git, head, SearchMode::Messages, query)?),
    };
    let hashes = result(commits_by_id(&git, query)?);

    // Authors: each name and email once, with how many of their commits there are.
    let output = log(
        &git,
        head,
        &[
            "--format=%an%x00%ae".into(),
            format!("--max-count={}", LIMIT * 10),
            "-i".into(),
            "-F".into(),
            format!("--author={query}"),
        ],
        &[],
    )?;
    let mut counts: HashMap<(String, String), usize> = HashMap::new();
    for line in output.lines() {
        if let Some((name, email)) = line.split_once('\0') {
            *counts
                .entry((name.to_owned(), email.to_owned()))
                .or_default() += 1;
        }
    }
    let mut authors: Vec<AuthorMatch> = counts
        .into_iter()
        .map(|((name, email), commits)| AuthorMatch {
            name,
            email,
            commits,
        })
        .collect();
    authors.sort_by(|a, b| b.commits.cmp(&a.commits).then_with(|| a.name.cmp(&b.name)));
    authors.truncate(OVERVIEW_LIMIT);

    // Files: the paths that match, from the commits that changed them.
    let output = log(
        &git,
        head,
        &[
            FORMAT.into(),
            format!("--max-count={}", LIMIT + 1),
            "--name-only".into(),
        ],
        &[path_pattern(query)],
    )?;
    let file_commits = result(found_commits(&output));
    let mut changed: HashMap<&str, usize> = HashMap::new();
    for line in output.lines().map(str::trim) {
        if !line.is_empty() && !line.starts_with('\u{1}') {
            *changed.entry(line).or_default() += 1;
        }
    }
    let mut files: Vec<FileMatch> = changed
        .into_iter()
        .map(|(path, commits)| FileMatch {
            path: path.to_owned(),
            commits,
        })
        .collect();
    files.sort_by(|a, b| b.commits.cmp(&a.commits).then_with(|| a.path.cmp(&b.path)));
    files.truncate(OVERVIEW_LIMIT);

    Ok(SearchOverview {
        messages,
        authors,
        files,
        file_commits,
        hashes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_lists_of_ids() {
        assert_eq!(
            id_list("PROJ-123, PROJ-456\tproj_2-7;#12  #13 PROJ-123"),
            Some(vec![
                "PROJ-123".to_owned(),
                "PROJ-456".into(),
                "proj_2-7".into(),
                "#12".into(),
                "#13".into(),
            ])
        );
        // The same id twice, in another case, is one.
        assert_eq!(
            id_list("BILL-1 bill-1 BILL-2"),
            Some(vec!["BILL-1".to_owned(), "BILL-2".into()])
        );
        // One id, words, or ids with words: looked for as typed.
        assert_eq!(id_list("PROJ-123"), None);
        assert_eq!(id_list("PROJ-123 PROJ-124 fix"), None);
        assert_eq!(id_list("fix the crash"), None);
        assert_eq!(id_list("PROJ- PROJ-1"), None);
        assert_eq!(id_list("1-2 3-4"), None);
        assert_eq!(id_list("# #1"), None);
        assert_eq!(id_list("BILL-1 BILL-1"), None);
    }

    #[test]
    fn finds_whole_ids_only() {
        assert!(mentions("PROJ-12 Fix the crash", "proj-12"));
        assert!(mentions("Fix the crash (PROJ-12)", "PROJ-12"));
        assert!(mentions("Fixes #12.", "#12"));
        assert!(mentions("PROJ-1234 then PROJ-12", "PROJ-12"));
        assert!(!mentions("PROJ-123 Fix the crash", "PROJ-12"));
        assert!(!mentions("XPROJ-12 Fix the crash", "PROJ-12"));
        assert!(!mentions("SUB-PROJ-12 Fix the crash", "PROJ-12"));
        assert!(!mentions("Fixes #123", "#12"));
        assert_eq!(
            mention_pattern("PROJ-12"),
            "(^|[^[:alnum:]_-])PROJ-12([^[:digit:]]|$)"
        );
    }

    #[test]
    fn makes_path_patterns() {
        assert_eq!(path_pattern("store"), ":(icase)*store*");
        assert_eq!(path_pattern(" *.psd "), ":(icase)*.psd");
        // No pathspec magic of the user's own.
        assert_eq!(path_pattern(":(top)x"), ":(icase)*(top)x*");
    }

    #[test]
    fn reads_found_commits() {
        let output =
            "\u{1}abc\0Fix it\0Maya Chen\x001700000000\nsrc/a.ts\n\n\u{1}def\0Add it\0Sam\0oops\n";
        let commits = found_commits(output);
        assert_eq!(commits.len(), 2);
        assert_eq!(
            commits[0],
            FoundCommit {
                id: "abc".into(),
                summary: "Fix it".into(),
                author: "Maya Chen".into(),
                time: 1_700_000_000,
            }
        );
        assert_eq!(commits[1].time, 0);
    }

    #[test]
    fn tells_what_could_be_an_id() {
        assert!(looks_like_id("35e1a92"));
        assert!(!looks_like_id("35e"));
        assert!(!looks_like_id("export"));
    }
}
