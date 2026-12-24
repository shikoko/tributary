use serde_json::Value;

use super::conversation::{RawComment, conversation_comments};
use super::details::{RawReview, latest_reviews, mergeable};
use super::*;
use crate::requests::{Mergeable, RequestState, ReviewState};

fn reviews(json: Value) -> Vec<RawReview> {
    serde_json::from_value(json).unwrap_or_else(|e| panic!("{e}"))
}

#[test]
fn marks_drafts_by_their_title() {
    assert_eq!(draft_title("Add tags"), "WIP: Add tags");
    assert_eq!(draft_title("WIP: Add tags"), "WIP: Add tags");
    assert_eq!(draft_title("[WIP] Add tags"), "[WIP] Add tags");
    assert_eq!(draft_title("wip: Add tags"), "wip: Add tags");
    // Starting like one isn't being one.
    assert_eq!(draft_title("Wipe the slate"), "WIP: Wipe the slate");
}

#[test]
fn takes_the_draft_mark_off_a_title() {
    for draft in [
        "WIP: Add tags",
        "wip:Add tags",
        "[WIP] Add tags",
        " WIP: [wip] Add tags ",
    ] {
        assert_eq!(ready_title(draft), "Add tags", "{draft}");
    }
    assert_eq!(ready_title("Add WIP: tags"), "Add WIP: tags");
    assert_eq!(ready_title("Wipe the slate"), "Wipe the slate");
    // Too short, and not cut inside a letter.
    assert_eq!(ready_title("WI"), "WI");
    assert_eq!(ready_title("WIPé"), "WIPé");
}

#[test]
fn asks_people_and_teams_for_reviews() {
    let (people, teams) = reviewers(&[
        "@maya".into(),
        "theo".into(),
        "@studio/art".into(),
        "@not a name".into(),
        "@a/b/c".into(),
    ]);
    assert_eq!(people, ["maya", "theo"]);
    assert_eq!(teams, ["art"]);
}

#[test]
fn keeps_each_reviewers_latest_say() {
    let raw = reviews(json!([
        { "id": 1, "user": { "login": "lena" }, "state": "REQUEST_CHANGES", "submitted_at": "2026-12-01T10:00:00Z" },
        { "id": 2, "user": { "login": "lena" }, "state": "COMMENT", "body": "Better.", "submitted_at": "2026-12-02T10:00:00Z" },
        { "id": 3, "user": { "login": "sam" }, "state": "APPROVED", "submitted_at": "2026-12-02T11:00:00Z" },
        { "id": 4, "user": { "login": "lena" }, "state": "APPROVED", "submitted_at": "2026-12-03T10:00:00Z" },
        { "id": 5, "user": { "login": "rosa" }, "state": "APPROVED", "dismissed": true },
        { "id": 6, "user": { "login": "diego" }, "state": "PENDING" },
        { "id": 7, "user": { "login": "sam" }, "state": "REQUEST_REVIEW" }
    ]));
    let found: Vec<(String, ReviewState)> = latest_reviews(&raw, vec!["sam".into(), "theo".into()])
        .into_iter()
        .map(|review| (review.author, review.state))
        .collect();
    assert_eq!(
        found,
        [
            ("lena".into(), ReviewState::Approved),
            // Asked again after approving: waiting on them again.
            ("sam".into(), ReviewState::Requested),
            ("theo".into(), ReviewState::Requested),
        ]
    );
}

#[test]
fn says_whether_it_can_be_merged() {
    assert_eq!(mergeable(RequestState::Open, true), Some(Mergeable::Ready));
    assert_eq!(
        mergeable(RequestState::Open, false),
        Some(Mergeable::Conflicts)
    );
    assert_eq!(mergeable(RequestState::Draft, true), None);
    assert_eq!(mergeable(RequestState::Merged, false), None);
}

#[test]
fn puts_reviews_that_say_something_in_the_conversation() {
    let comments: Vec<RawComment> = serde_json::from_value(json!([
        { "id": 10, "user": { "login": "theo" }, "body": "Looks close.", "created_at": "2026-12-02T09:00:00Z" }
    ]))
    .unwrap_or_else(|e| panic!("{e}"));
    let raw = reviews(json!([
        { "id": 1, "user": { "login": "lena" }, "state": "APPROVED", "body": "", "submitted_at": "2026-12-03T10:00:00Z" },
        { "id": 2, "user": { "login": "sam" }, "state": "COMMENT", "body": "", "submitted_at": "2026-12-01T10:00:00Z" },
        { "id": 3, "user": { "login": "sam" }, "state": "REQUEST_CHANGES", "body": "Rename it.", "submitted_at": "2026-12-01T11:00:00Z" },
        { "id": 4, "user": { "login": "rosa" }, "state": "REQUEST_REVIEW" }
    ]));
    let found: Vec<(String, Option<ReviewState>)> =
        conversation_comments(comments, raw, Vec::new())
            .into_iter()
            .map(|comment| (comment.id, comment.review))
            .collect();
    assert_eq!(
        found,
        [
            ("review-3".into(), Some(ReviewState::ChangesRequested)),
            ("10".into(), None),
            ("review-1".into(), Some(ReviewState::Approved)),
        ]
    );
}
