//! A Bitbucket pull request's conversation (its comments, in threads and on lines) and its
//! tasks.

use std::collections::{HashMap, HashSet};

use serde::Deserialize;
use serde_json::Value;

use super::details::RawParticipant;
use super::merging::merge_methods_of;
use super::tasks::{RawPullTask, tasks_from};
use super::you;
use crate::bitbucket::{RawUser, Repo, all_pages, client, explain, get, name_of};
use crate::error::Result;
use crate::git::Credential;
use crate::requests::ReviewState;
use crate::reviews::{Comment, Conversation, LineSide, in_threads};

#[derive(Deserialize)]
struct RawContent {
    #[serde(default)]
    raw: String,
}

#[derive(Deserialize)]
struct RawInline {
    #[serde(default)]
    path: Option<String>,
    /// Its line in the file as it was before the changes.
    #[serde(default)]
    from: Option<u64>,
    /// Its line in the file as it is after them.
    #[serde(default)]
    to: Option<u64>,
}

#[derive(Deserialize)]
struct RawParent {
    id: u64,
}

#[derive(Deserialize)]
struct RawComment {
    id: u64,
    #[serde(default)]
    created_on: String,
    #[serde(default)]
    content: Option<RawContent>,
    #[serde(default)]
    user: Option<RawUser>,
    #[serde(default)]
    deleted: bool,
    /// Not sent yet: part of a review someone is still writing.
    #[serde(default)]
    pending: bool,
    #[serde(default)]
    parent: Option<RawParent>,
    #[serde(default)]
    inline: Option<RawInline>,
}

/// `text` with each mention (`@{account id}`) as the person's name, when they're among
/// `people`, by account id; otherwise "@someone".
fn with_names(text: &str, people: &HashMap<String, String>) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("@{") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        match after.find('}') {
            Some(end) => {
                let id = &after[..end];
                match people.get(id) {
                    Some(name) => out.push_str(&format!("@{name}")),
                    None => out.push_str("@someone"),
                }
                rest = &after[end + 1..];
            }
            None => {
                out.push_str(&rest[start..]);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    out
}

/// The conversation's comments in reading order, each in its thread (named by the first
/// comment in it that wasn't deleted), with a comment on a line's place on its replies too.
/// The approvals and requests for changes go in it too, when they were made.
fn conversation_comments(raw: Vec<RawComment>, participants: &[RawParticipant]) -> Vec<Comment> {
    let raw: Vec<RawComment> = raw.into_iter().filter(|comment| !comment.pending).collect();
    let parents: HashMap<u64, Option<u64>> = raw
        .iter()
        .map(|comment| (comment.id, comment.parent.as_ref().map(|parent| parent.id)))
        .collect();
    let deleted: HashSet<u64> = raw
        .iter()
        .filter(|comment| comment.deleted)
        .map(|comment| comment.id)
        .collect();
    let by_id: HashMap<u64, &RawComment> =
        raw.iter().map(|comment| (comment.id, comment)).collect();
    // The first comment of `id`'s thread that wasn't deleted, and whether `id` answers it.
    let thread_of = |id: u64| -> (u64, bool) {
        let mut chain = vec![id];
        let mut at = id;
        while let Some(Some(parent)) = parents.get(&at) {
            if chain.contains(parent) {
                break;
            }
            chain.push(*parent);
            at = *parent;
        }
        let root = chain
            .iter()
            .rev()
            .find(|each| !deleted.contains(each))
            .copied()
            .unwrap_or(id);
        (root, root != id)
    };
    let mut people: HashMap<String, String> = HashMap::new();
    for user in raw
        .iter()
        .filter_map(|comment| comment.user.as_ref())
        .chain(
            participants
                .iter()
                .filter_map(|participant| participant.user.as_ref()),
        )
    {
        if let Some(id) = &user.account_id {
            people.insert(id.clone(), user.name());
        }
    }
    let mut comments: Vec<Comment> = raw
        .iter()
        .filter(|comment| !comment.deleted)
        .map(|comment| {
            let (root, reply) = thread_of(comment.id);
            // A reply is on the line its thread's first comment is on.
            let inline = by_id
                .get(&root)
                .and_then(|first| first.inline.as_ref())
                .or(comment.inline.as_ref());
            let (line, side) = match inline {
                Some(RawInline { to: Some(line), .. }) => (Some(*line), Some(LineSide::After)),
                Some(RawInline {
                    from: Some(line), ..
                }) => (Some(*line), Some(LineSide::Before)),
                _ => (None, None),
            };
            let body = comment
                .content
                .as_ref()
                .map(|content| with_names(&content.raw, &people))
                .unwrap_or_default();
            Comment {
                id: comment.id.to_string(),
                author: name_of(comment.user.as_ref()),
                body,
                created: comment.created_on.clone(),
                review: None,
                path: inline.and_then(|inline| inline.path.clone()),
                line,
                side,
                outdated: false,
                hunk: None,
                thread: Some(root.to_string()),
                reply,
            }
        })
        .collect();
    for participant in participants {
        let state = participant
            .verdict()
            .filter(|state| *state != ReviewState::Requested);
        let (Some(state), Some(created)) = (state, participant.participated_on.clone()) else {
            continue;
        };
        let author = name_of(participant.user.as_ref());
        let id = participant
            .user
            .as_ref()
            .and_then(|user| user.uuid.clone())
            .unwrap_or_else(|| author.clone());
        comments.push(Comment {
            id: format!("review-{id}"),
            author,
            body: String::new(),
            created,
            review: Some(state),
            path: None,
            line: None,
            side: None,
            outdated: false,
            hunk: None,
            thread: None,
            reply: false,
        });
    }
    in_threads(comments)
}

/// The fields a pull request's conversation needs of it.
const CONVERSATION_FIELDS: &str = "destination.branch.name,participants.user.display_name,participants.user.nickname,participants.user.uuid,participants.user.account_id,participants.role,participants.approved,participants.state,participants.participated_on";

#[derive(Deserialize)]
struct RawTalk {
    destination: RawTalkEnd,
    #[serde(default)]
    participants: Vec<RawParticipant>,
}

#[derive(Deserialize)]
struct RawTalkEnd {
    branch: crate::bitbucket::RawName,
}

/// Pull request `number`'s conversation: its comments, approvals and requests for changes.
pub(crate) async fn conversation(
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
) -> Result<Conversation> {
    let client = client()?;
    let response = get(
        &client,
        &format!(
            "{}/pullrequests/{number}?fields={CONVERSATION_FIELDS}",
            repo.api()
        ),
        sign_in,
    )
    .await?;
    let status = response.status();
    if !status.is_success() {
        let body: Value = response.json().await.unwrap_or_default();
        return Err(explain(
            status,
            &body,
            "show the comments",
            sign_in.is_some(),
        ));
    }
    let talk: RawTalk = response
        .json()
        .await
        .map_err(|e| format!("Couldn't read Bitbucket's answer ({e})"))?;
    let raw: Vec<RawComment> = all_pages(
        &client,
        &format!("{}/pullrequests/{number}/comments?pagelen=100", repo.api()),
        sign_in,
        3,
        "show the comments",
    )
    .await?;
    let you = match sign_in {
        Some(sign_in) => you(&client, sign_in).await.map(|you| you.name),
        None => None,
    };
    let merge_methods =
        merge_methods_of(&client, repo, sign_in, &talk.destination.branch.name).await;
    // Without them (a token that can't read them, say), the rest still shows.
    let tasks: Vec<RawPullTask> = all_pages(
        &client,
        &format!("{}/pullrequests/{number}/tasks?pagelen=100", repo.api()),
        sign_in,
        3,
        "list the tasks",
    )
    .await
    .unwrap_or_default();
    Ok(Conversation {
        comments: conversation_comments(raw, &talk.participants),
        you,
        merge_methods,
        can_request_changes: true,
        tasks: tasks_from(tasks),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bitbucket::Page;
    use crate::bitbucket::pulls::details::RawDetails;
    use crate::bitbucket::pulls::fixture;

    #[test]
    fn puts_comments_in_their_threads() {
        // Recorded from Bitbucket: replies several deep, and deleted comments.
        let page: Page<RawComment> = fixture(include_str!(
            "../../../tests/bitbucket/comments-threads.json"
        ));
        let pull: RawDetails = fixture(include_str!(
            "../../../tests/bitbucket/pullrequest-merged.json"
        ));
        let comments = conversation_comments(page.values, &pull.participants);
        // Deleted ones are left out; the approvals are in.
        assert!(
            comments
                .iter()
                .all(|comment| !comment.body.is_empty() || comment.review.is_some())
        );
        assert_eq!(
            comments
                .iter()
                .filter(|comment| comment.review == Some(ReviewState::Approved))
                .count(),
            2
        );
        // Each reply follows its thread's first comment, however deep it is.
        let first = comments
            .iter()
            .position(|comment| comment.id == "2013748351")
            .unwrap_or_else(|| panic!("no thread"));
        assert!(!comments[first].reply);
        let thread: Vec<&Comment> = comments
            .iter()
            .filter(|comment| comment.thread.as_deref() == Some("2013748351"))
            .collect();
        assert_eq!(thread.len(), 9);
        assert!(thread.iter().skip(1).all(|comment| comment.reply));
        // Mentions name the person.
        let mention = comments
            .iter()
            .find(|comment| comment.id == "2013814525")
            .unwrap_or_else(|| panic!("no mention"));
        assert!(
            mention.body.starts_with("@Lena Ortiz what about"),
            "{}",
            mention.body
        );
    }

    #[test]
    fn puts_comments_on_their_lines() {
        // Recorded from Bitbucket: comments on lines (one moved to a removed line, one to
        // several lines), and a reply.
        let page: Page<RawComment> = fixture(include_str!(
            "../../../tests/bitbucket/comments-inline.json"
        ));
        let comments = conversation_comments(page.values, &[]);
        let at = |id: &str| {
            comments
                .iter()
                .find(|comment| comment.id == id)
                .unwrap_or_else(|| panic!("no comment {id}"))
        };
        let first = at("2012490935");
        assert_eq!(
            first.path.as_deref(),
            Some("atlasplugin/src/main/resources/northwind-plugin.xml")
        );
        assert_eq!((first.line, first.side), (Some(234), Some(LineSide::After)));
        let removed = at("2012490936");
        assert_eq!(
            (removed.line, removed.side),
            (Some(12), Some(LineSide::Before))
        );
        let span = at("2012490937");
        assert_eq!((span.line, span.side), (Some(9), Some(LineSide::After)));
        // The reply is on its thread's line, so it counts for the file.
        let reply = at("2012491435");
        assert!(reply.reply);
        assert_eq!(reply.thread.as_deref(), Some("2012490935"));
        assert_eq!(
            (reply.path.as_deref(), reply.line),
            (first.path.as_deref(), Some(234))
        );
    }

    #[test]
    fn names_people_in_mentions() {
        let people = HashMap::from([("712020:abc".to_owned(), "Maya Chen".to_owned())]);
        assert_eq!(
            with_names("@{712020:abc} and @{557058:zzz}, see @{unclosed", &people),
            "@Maya Chen and @someone, see @{unclosed"
        );
        assert_eq!(with_names("no mentions", &people), "no mentions");
    }
}
