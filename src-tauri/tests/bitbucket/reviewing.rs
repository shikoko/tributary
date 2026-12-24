//! One pull request, from reading it in full to merging it.

use super::*;

/// One pull request: in full, its conversation and tasks, drafts and reviewers, replies
/// and reviews, and merging it.
pub(super) fn a_pull_request(bitbucket: &StandIn, repo: &TempRepo) {
    // A pull request in full.
    let details = wait(request_details(repo.path(), 5647)).unwrap();
    assert_eq!(details.forge, Forge::Bitbucket);
    assert_eq!(details.state, RequestState::Open);
    assert_eq!(details.author, "Theo Park");
    assert_eq!(
        (details.base.as_str(), details.branch.as_str()),
        ("master", "issue/ATLAS-212-reviewers")
    );
    assert_eq!(details.mergeable, Some(Mergeable::Blocked));
    assert_eq!(
        details
            .reviews
            .iter()
            .map(|review| (review.author.as_str(), review.state))
            .collect::<Vec<_>>(),
        [
            ("Maya Chen", ReviewState::Approved),
            ("Lena Ortiz", ReviewState::Requested),
            ("Sam Okafor", ReviewState::Requested),
        ]
    );
    assert_eq!(details.checks.len(), 3);
    assert_eq!(details.files, Some(1));
    // The commits aren't fetched here: their whole ids come from the changed files' links.
    assert_eq!(
        details.base_sha.as_deref(),
        Some("d3d92ee74d85d920f1e62cb915e6ae29f876a425")
    );
    assert!(!details.auto_merge);

    // Its conversation: comments on lines, a reply in its thread, and what you can merge with.
    bitbucket.asked();
    let talk = wait(reviews::conversation(repo.path(), 5647)).unwrap();
    assert_eq!(talk.you.as_deref(), Some("Maya Chen"));
    assert_eq!(talk.merge_methods[0], MergeMethod::Squash);
    assert_eq!(talk.merge_methods.len(), 6);
    let on_lines: Vec<_> = talk
        .comments
        .iter()
        .filter(|comment| comment.path.is_some())
        .collect();
    assert!(on_lines.len() >= 3);
    let first = talk
        .comments
        .iter()
        .find(|comment| comment.id == "2012490935")
        .unwrap();
    assert_eq!((first.line, first.side), (Some(234), Some(LineSide::After)));
    let reply_at = talk
        .comments
        .iter()
        .position(|comment| comment.id == "2012491435")
        .unwrap();
    let reply = &talk.comments[reply_at];
    assert!(reply.reply);
    assert_eq!(reply.thread, first.thread);
    assert_eq!(reply.path, first.path);
    assert_eq!(talk.comments[reply_at - 1].thread, first.thread);
    // Its tasks, the oldest first.
    assert_eq!(talk.tasks.len(), 6);
    assert_eq!(talk.tasks[0].id, 2003311184);
    assert_eq!(talk.tasks[5].comment.as_deref(), Some("2013938448"));
    assert!(
        paths(&bitbucket.asked())
            .contains(&"GET /repositories/northwind/atlas-ui/pullrequests/5647/tasks".to_owned())
    );

    // Ticking one off, and back.
    let ticked = wait(reviews::set_task(repo.path(), 5647, 2003311184, true)).unwrap();
    assert!(ticked.done);
    assert_eq!(ticked.done_by.as_deref(), Some("Maya Chen"));
    let asked = bitbucket.asked();
    assert_eq!(
        paths(&asked),
        ["PUT /repositories/northwind/atlas-ui/pullrequests/5647/tasks/2003311184"]
    );
    assert_eq!(asked[0].body, json!({ "state": "RESOLVED" }));
    let open = wait(reviews::set_task(repo.path(), 5647, 2003311184, false)).unwrap();
    assert!(!open.done && open.done_by.is_none());
    assert_eq!(bitbucket.asked()[0].body, json!({ "state": "UNRESOLVED" }));

    // Back to a draft, and ready for review: Bitbucket's PUT takes the title with it.
    let drafted = wait(change_request(
        repo.path(),
        5647,
        RequestChange::Draft { draft: true },
    ))
    .unwrap();
    assert_eq!(drafted, "#5647 is a draft again");
    let asked = bitbucket.asked();
    assert_eq!(
        paths(&asked),
        [
            "GET /repositories/northwind/atlas-ui/pullrequests/5647",
            "PUT /repositories/northwind/atlas-ui/pullrequests/5647"
        ]
    );
    assert_eq!(
        asked[1].body,
        json!({ "title": "ATLAS-212: Let the review bot count as an owner", "draft": true })
    );
    // More reviewers: those already asked stay, as Bitbucket takes the whole list.
    let asked_more = wait(change_request(
        repo.path(),
        5647,
        RequestChange::Reviewers {
            reviewers: vec!["@maya".into()],
        },
    ))
    .unwrap();
    assert_eq!(asked_more, "Asked maya to review #5647");
    let sent = bitbucket
        .asked()
        .into_iter()
        .find(|asked| asked.method == "PUT")
        .unwrap();
    let recorded: Value = serde_json::from_str(include_str!("pullrequest-open.json")).unwrap();
    let mut wanted: Vec<Value> = recorded["reviewers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|reviewer| json!({ "uuid": reviewer["uuid"] }))
        .collect();
    wanted.push(json!({ "uuid": MAYA }));
    assert_eq!(sent.body["reviewers"], Value::Array(wanted));
    assert_eq!(sent.body["title"], recorded["title"]);
    let unknown = wait(change_request(
        repo.path(),
        5647,
        RequestChange::Reviewers {
            reviewers: vec!["rosa".into()],
        },
    ))
    .unwrap_err();
    assert!(
        unknown
            .to_string()
            .starts_with("rosa isn't in the northwind workspace"),
        "{unknown}"
    );
    let by_itself = wait(change_request(
        repo.path(),
        5647,
        RequestChange::AutoMerge {
            on: true,
            method: None,
        },
    ))
    .unwrap_err();
    assert!(
        by_itself
            .to_string()
            .starts_with("Bitbucket can't merge a pull request by itself"),
        "{by_itself}"
    );
    bitbucket.asked();

    // Replying, approving with a comment, and asking for changes.
    bitbucket.asked();
    let replied = wait(reviews::comment(
        repo.path(),
        5647,
        " Good catch, fixed. ".into(),
        first.thread.clone(),
    ))
    .unwrap();
    assert_eq!(replied, "Replied");
    let asked = bitbucket.asked();
    assert_eq!(
        paths(&asked),
        ["POST /repositories/northwind/atlas-ui/pullrequests/5647/comments"]
    );
    assert_eq!(
        asked[0].body,
        json!({ "content": { "raw": "Good catch, fixed." }, "parent": { "id": 2012490935u64 } })
    );
    let approved = wait(reviews::review(
        repo.path(),
        5647,
        ReviewVerdict::Approve,
        "Ship it".into(),
    ))
    .unwrap();
    assert_eq!(approved, "Approved #5647");
    let asked = bitbucket.asked();
    assert_eq!(
        paths(&asked),
        [
            "POST /repositories/northwind/atlas-ui/pullrequests/5647/approve",
            "POST /repositories/northwind/atlas-ui/pullrequests/5647/comments"
        ]
    );
    assert_eq!(asked[0].body, Value::Null);
    assert_eq!(asked[1].body, json!({ "content": { "raw": "Ship it" } }));
    wait(reviews::review(
        repo.path(),
        5647,
        ReviewVerdict::RequestChanges,
        "The reviewers list needs sorting.".into(),
    ))
    .unwrap();
    assert_eq!(
        paths(&bitbucket.asked())[0],
        "POST /repositories/northwind/atlas-ui/pullrequests/5647/request-changes"
    );

    // Merging: Bitbucket takes a while, and says where to follow it.
    let merged = wait(reviews::merge(
        repo.path(),
        5647,
        MergeRequestOptions {
            method: MergeMethod::Squash,
            title: "Let the automerger bot satisfy CODEOWNERS".into(),
            message: "Reviewers come from the workspace.".into(),
            delete_branch: true,
        },
    ))
    .unwrap();
    assert_eq!(merged, "Merged #5647 and deleted its branch");
    let asked = bitbucket.asked();
    assert_eq!(
        paths(&asked),
        [
            "POST /repositories/northwind/atlas-ui/pullrequests/5647/merge",
            "GET /repositories/northwind/atlas-ui/pullrequests/5647/merge/task-status/7e1f04c2"
        ]
    );
    assert_eq!(
        asked[0].body,
        json!({
            "type": "pullrequest",
            "merge_strategy": "squash",
            "close_source_branch": true,
            "message": "Let the automerger bot satisfy CODEOWNERS\n\nReviewers come from the workspace."
        })
    );
    // A fast-forward makes no commit: no message is sent.
    let refused = wait(reviews::merge(
        repo.path(),
        5648,
        MergeRequestOptions {
            method: MergeMethod::FastForward,
            title: "Ignored".into(),
            message: String::new(),
            delete_branch: false,
        },
    ))
    .unwrap_err();
    assert!(
        refused
            .to_string()
            .contains("write:pullrequest:bitbucket scope"),
        "{refused}"
    );
    let asked = bitbucket.asked();
    assert_eq!(
        asked[0].body,
        json!({ "type": "pullrequest", "merge_strategy": "fast_forward", "close_source_branch": false })
    );
}
