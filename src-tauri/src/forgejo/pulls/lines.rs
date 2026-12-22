//! Comments on the lines of a Forgejo pull request's changes: which line each is on now, and
//! answering them.
//!
//! Each belongs to a review, and those of one review on one line are a thread. The server
//! gives the line's number as it was when the comment was written, and not whether that has
//! changed since, so the lines quoted with it are looked for in the file as it is now.

use std::collections::{HashMap, HashSet};

use serde::Deserialize;
use serde_json::json;

use super::super::{RawUser, Repo, get, get_json, send, servers};
use super::details::{RawReview, pull};
use crate::bitbucket::encode;
use crate::error::Result;
use crate::git::Credential;
use crate::github::client;
use crate::reviews::{Comment, LineSide, hunk_tail};

#[derive(Debug, Clone, Deserialize)]
pub(super) struct RawLineComment {
    id: u64,
    user: Option<RawUser>,
    #[serde(default)]
    body: String,
    created_at: String,
    path: String,
    /// Its line in the file after the changes, or 0.
    #[serde(default)]
    position: u64,
    /// Its line in the file before them, or 0.
    #[serde(default)]
    original_position: u64,
    /// The changes up to its line, which is the last.
    #[serde(default)]
    diff_hunk: String,
    /// How many lines after that one it's about too (Forgejo 17 and later).
    #[serde(default)]
    extra_lines_count: u64,
}

impl RawLineComment {
    /// The side of the changes it's on, and the first line it's about there.
    fn place(&self) -> (LineSide, u64) {
        if self.original_position > 0 {
            (LineSide::Before, self.original_position)
        } else {
            (LineSide::After, self.position)
        }
    }
}

/// The lines quoted from the changes in `hunk`, as the file has them on `side`: the one
/// commented on last, and those before it.
fn quoted(hunk: &str, side: LineSide) -> Vec<&str> {
    let sign = match side {
        LineSide::Before => '-',
        LineSide::After => '+',
    };
    hunk.lines()
        .filter_map(|line| line.strip_prefix([' ', sign]))
        .collect()
}

/// Where the last of the `quoted` lines, which was line `was` of the file, is in it now: the
/// same place, or the one other place it's found, with the lines before it or, when those
/// have changed, without. None when it isn't there any more, or could be in several places.
fn line_now(file: &str, quoted: &[&str], was: u64) -> Option<u64> {
    let lines: Vec<&str> = file.lines().collect();
    let was = usize::try_from(was).ok()?;
    let alone = quoted.last().map(std::slice::from_ref)?;
    [quoted, alone]
        .into_iter()
        .find_map(|wanted| {
            let ends_at = |end: usize| {
                end.checked_sub(wanted.len())
                    .and_then(|start| lines.get(start..end))
                    .is_some_and(|there| there == wanted)
            };
            if ends_at(was) {
                return Some(was);
            }
            // Blank lines are everywhere, so finding one says nothing.
            if wanted.iter().all(|line| line.trim().is_empty()) {
                return None;
            }
            let mut found = (wanted.len()..=lines.len()).filter(|end| ends_at(*end));
            found.next().filter(|_| found.next().is_none())
        })
        .and_then(|line| u64::try_from(line).ok())
}

/// A thread's place: its review, the side and the line it was written on, and the file.
type Place = (u64, LineSide, u64, String);

/// The comments of `reviews` (each with its comments on lines, oldest first) as the app
/// shows them. `file` gives a file as it is now on a side of the changes (None: it isn't
/// there), for a review of an older version than `head`.
pub(super) fn line_comments<'a>(
    reviews: Vec<(&RawReview, Vec<RawLineComment>)>,
    head: Option<&str>,
    file: impl Fn(LineSide, &str) -> Option<&'a str>,
) -> Vec<Comment> {
    let mut threads: HashMap<Place, String> = HashMap::new();
    let mut found = Vec::new();
    for (review, comments) in reviews {
        let current = head.is_some() && review.commit_id.as_deref() == head;
        for raw in comments {
            let (side, was) = raw.place();
            let now = if was == 0 {
                None
            } else if current {
                Some(was)
            } else {
                file(side, &raw.path)
                    .and_then(|file| line_now(file, &quoted(&raw.diff_hunk, side), was))
            };
            let place = (review.id, side, was, raw.path.clone());
            let reply = threads.contains_key(&place);
            let thread = threads
                .entry(place)
                .or_insert_with(|| format!("{}/{}", review.id, raw.id))
                .clone();
            found.push(Comment {
                id: format!("line-{}", raw.id),
                author: raw.user.map(|user| user.login).unwrap_or_default(),
                body: raw.body,
                created: raw.created_at,
                review: None,
                path: Some(raw.path),
                line: now
                    .or(Some(was).filter(|was| *was > 0))
                    .map(|line| line + raw.extra_lines_count),
                side: Some(side),
                outdated: now.is_none(),
                hunk: Some(hunk_tail(&raw.diff_hunk)).filter(|hunk| !hunk.is_empty()),
                thread: Some(thread),
                reply,
            });
        }
    }
    found
}

/// The comments on lines of review `review`.
async fn comments_of(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
    review: u64,
) -> Vec<RawLineComment> {
    let url = format!("{}/pulls/{number}/reviews/{review}/comments", repo.api());
    let mut comments: Vec<RawLineComment> = get_json(client, repo, &url, sign_in)
        .await
        .unwrap_or_default();
    // Newer servers give them by file.
    comments.sort_by_key(|comment| comment.id);
    comments
}

/// A file as it is at `commit`; None when it isn't there.
async fn file_at(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    path: &str,
    commit: &str,
) -> Option<String> {
    let url = format!("{}/raw/{}?ref={commit}", repo.api(), encode(path));
    let answer = get(client, repo, &url, sign_in).await.ok()?;
    if !answer.status().is_success() {
        return None;
    }
    answer.text().await.ok()
}

/// Every comment on pull request `number`'s lines, from its `reviews`.
pub(super) async fn on_lines(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
    reviews: &[RawReview],
) -> Result<Vec<Comment>> {
    // Each review is asked for by itself, all at once.
    let asked: Vec<_> = reviews
        .iter()
        .filter(|review| review.comments_count > 0 && review.sent())
        .map(|review| {
            let (client, repo, sign_in, id) =
                (client.clone(), repo.clone(), sign_in.cloned(), review.id);
            let comments = tauri::async_runtime::spawn(async move {
                comments_of(&client, &repo, sign_in.as_ref(), number, id).await
            });
            (review, comments)
        })
        .collect();
    if asked.is_empty() {
        return Ok(Vec::new());
    }
    let mut found = Vec::new();
    for (review, comments) in asked {
        found.push((review, comments.await.unwrap_or_default()));
    }
    let now = pull(client, repo, sign_in, number).await?;
    let head = now.head.sha.as_deref();
    // The files that reviews of older versions have comments in, as they are now: all asked
    // for at once too.
    let wanted: HashSet<(LineSide, String)> = found
        .iter()
        .filter(|(review, _)| head.is_none() || review.commit_id.as_deref() != head)
        .flat_map(|(_, comments)| comments)
        .map(|comment| (comment.place().0, comment.path.clone()))
        .collect();
    let mut asked = Vec::new();
    for (side, path) in wanted {
        let commit = match side {
            LineSide::Before => now.merge_base.clone(),
            LineSide::After => now.head.sha.clone(),
        };
        let Some(commit) = commit else { continue };
        let (client, repo, sign_in) = (client.clone(), repo.clone(), sign_in.cloned());
        let of = path.clone();
        let file = tauri::async_runtime::spawn(async move {
            file_at(&client, &repo, sign_in.as_ref(), &of, &commit).await
        });
        asked.push(((side, path), file));
    }
    let mut files = HashMap::new();
    for (key, file) in asked {
        files.insert(key, file.await.ok().flatten());
    }
    Ok(line_comments(found, head, |side, path| {
        let file: Option<&Option<String>> = files.get(&(side, path.to_owned()));
        file?.as_deref()
    }))
}

/// Answer the thread `thread` ("review/comment", as [`line_comments`] names them) of pull
/// request `number`: with a comment on its line, in its review.
pub(super) async fn reply(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    body: &str,
    thread: &str,
) -> Result<String> {
    let client = client()?;
    let gone = || format!("{} doesn't have that comment any more.", repo.site());
    let (review, first) = thread.split_once('/').ok_or_else(gone)?;
    let (review, first): (u64, u64) = review
        .parse()
        .ok()
        .zip(first.parse().ok())
        .ok_or_else(gone)?;
    let first = comments_of(&client, repo, Some(sign_in), number, review)
        .await
        .into_iter()
        .find(|comment| comment.id == first)
        .ok_or_else(gone)?;
    let answer = json!({
        "path": first.path,
        "body": body,
        "new_position": if first.original_position > 0 { 0 } else { first.position },
        "old_position": first.original_position,
        "extra_lines_count": first.extra_lines_count,
    });
    let reviews = format!("{}/pulls/{number}/reviews", repo.api());
    // Gitea takes comments on lines only with a review of their own, so the answer is beside
    // the comment there, on the same line.
    let (url, sent) = if servers::forgejo_version(repo, Some(sign_in))
        .await
        .is_some()
    {
        (format!("{reviews}/{review}/comments"), answer)
    } else {
        (reviews, json!({ "event": "COMMENT", "comments": [answer] }))
    };
    send(
        repo,
        sign_in,
        reqwest::Method::POST,
        &url,
        sent,
        "answer it",
    )
    .await?;
    Ok("Replied".to_owned())
}

#[cfg(test)]
mod tests;
