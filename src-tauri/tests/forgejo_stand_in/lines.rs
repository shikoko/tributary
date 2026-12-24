//! Comments on lines on Gitea, which takes them only with a review, and on a pull request
//! with more reviews than fit a page.

use tributary_lib::reviews;

use super::*;

const PULL: &str = "/api/v1/repos/maya/notebook/pulls/3";

/// How many reviews the pull request has: two pages of them.
const REVIEWS: u64 = 53;

/// Pull request 3 of a server that runs `version`. Everyone approved it; the last three
/// reviews have a comment on a line each, the very last one still being written.
fn commented(asked: &Asked, version: &str) -> Reply {
    if asked.path == "/api/v1/version" {
        return reply(200, json!({ "version": version }));
    }
    let Some(path) = asked.path.strip_prefix(PULL) else {
        return if asked.path.ends_with("/comments") {
            reply(200, json!([]))
        } else {
            not_found()
        };
    };
    let review = |id: u64| {
        json!({
            "id": id, "user": { "login": "rosa" }, "body": "", "commit_id": "head",
            "state": if id == REVIEWS { "PENDING" } else { "APPROVED" },
            "comments_count": u64::from(id > REVIEWS - 3),
            "submitted_at": format!("2026-12-20T10:{id:02}:00Z"),
        })
    };
    match path {
        "" => reply(
            200,
            json!({
                "number": 3, "title": "Add tags", "html_url": "", "state": "open",
                "created_at": "2026-12-20T10:00:00Z",
                "head": { "ref": "tags", "sha": "head" }, "base": { "ref": "main" },
            }),
        ),
        "/reviews" if asked.method == "POST" => reply(200, review(REVIEWS + 1)),
        "/reviews" => {
            let reviews = if asked.query.contains("page=2") {
                51..=REVIEWS
            } else {
                1..=50
            };
            reply(200, reviews.map(review).collect())
        }
        _ if asked.method == "POST" => reply(200, json!({})),
        _ => {
            let id: u64 = path.split('/').nth(2).unwrap().parse().unwrap();
            assert!(id < REVIEWS, "a review that isn't sent was asked for");
            reply(
                200,
                json!([{
                    "id": id * 10, "user": { "login": "rosa" }, "body": format!("Comment {id}"),
                    "created_at": format!("2026-12-20T10:{id:02}:00Z"), "path": "README.md",
                    "position": 0, "original_position": id, "diff_hunk": "@@ -51,1 +51,0 @@\n-gone",
                }]),
            )
        }
    }
}

fn server(name: &str, version: &'static str) -> Server {
    let server = Server::of(name, move |asked| commented(asked, version));
    server.sign_in();
    server
}

/// The requests that changed something, with what was sent.
fn sent(server: &Server) -> Vec<(String, Value)> {
    let asked = server.site.asked();
    let changes = asked.iter().filter(|asked| asked.method == "POST");
    changes
        .map(|asked| (asked.path.replace(PULL, ""), asked.body.clone()))
        .collect()
}

#[test]
fn shows_the_comments_on_lines_of_every_review_thats_sent() {
    let server = server("forgejo-lines", "17.0.2+gitea-1.22.0");
    let conversation = wait(reviews::conversation(server.repo.path(), 3)).unwrap();
    let on_lines: Vec<_> = conversation
        .comments
        .iter()
        .filter(|comment| comment.path.is_some())
        .map(|comment| (comment.body.as_str(), comment.line, comment.outdated))
        .collect();
    assert_eq!(
        on_lines,
        [
            ("Comment 51", Some(51), false),
            ("Comment 52", Some(52), false)
        ]
    );
}

#[test]
fn answers_a_comment_on_a_line_in_its_review() {
    let server = server("forgejo-answers", "17.0.2+gitea-1.22.0");
    server.site.asked();
    let answer = |thread: &str| {
        wait(reviews::comment(
            server.repo.path(),
            3,
            "Yes.".into(),
            Some(thread.into()),
        ))
    };
    assert_eq!(answer("51/510").unwrap(), "Replied");
    let comment = json!({ "path": "README.md", "body": "Yes.", "new_position": 0, "old_position": 51, "extra_lines_count": 0 });
    assert_eq!(
        sent(&server),
        [("/reviews/51/comments".to_owned(), comment)]
    );
    // One that was deleted since.
    for gone in ["51/511", "51"] {
        let said = answer(gone).unwrap_err().to_string();
        assert!(
            said.ends_with("doesn't have that comment any more."),
            "{said}"
        );
    }
    assert_eq!(sent(&server), []);
}

#[test]
fn answers_with_a_review_on_gitea() {
    let server = server("gitea-answers", "1.26.1");
    server.site.asked();
    let thread = Some("51/510".to_owned());
    let said = wait(reviews::comment(
        server.repo.path(),
        3,
        "Yes.".into(),
        thread,
    ));
    assert_eq!(said.unwrap(), "Replied");
    let comment = json!({ "path": "README.md", "body": "Yes.", "new_position": 0, "old_position": 51, "extra_lines_count": 0 });
    let review = json!({ "event": "COMMENT", "comments": [comment] });
    assert_eq!(sent(&server), [("/reviews".to_owned(), review)]);
}
