//! What the stand-in for GitHub's API answers, for a repository `northwind/atlas`: five open
//! pull requests (one from a fork, one a draft), their checks and commit statuses, one in
//! full with its reviews, and opening and merging them.

use serde_json::{Value, json};

use crate::stand_in::{Asked, Reply, json as reply};

pub const GOOD: &str = "ghp_northwindGood0123456789";
pub const ROOT: &str = "/repos/northwind/atlas";
pub const PAGE: &str = "https://github.com/northwind/atlas";

/// The last commits of the open pull requests' branches.
pub const RENAME: &str = "1111111111111111111111111111111111111111";
pub const TOUR: &str = "2222222222222222222222222222222222222222";
pub const THEME: &str = "4444444444444444444444444444444444444444";
pub const ICONS: &str = "5555555555555555555555555555555555555555";

fn pull(number: u64, title: &str, branch: &str, sha: &str, author: &str) -> Value {
    json!({
        "number": number,
        "title": title,
        "html_url": format!("{PAGE}/pull/{number}"),
        "draft": false,
        "user": { "login": author },
        "head": { "ref": branch, "sha": sha, "repo": { "full_name": "northwind/atlas" } },
    })
}

fn open_pulls() -> Value {
    let mut fork = pull(
        13,
        "Translate the menus",
        "menus",
        "3333333333333333333333333333333333333333",
        "sam-okafor",
    );
    fork["head"]["repo"]["full_name"] = json!("sam-okafor/atlas");
    let mut draft = pull(15, "Dark theme", "dark-theme", THEME, "maya-chen");
    draft["draft"] = json!(true);
    json!([
        pull(
            14,
            "Sync stops on a rename",
            "fix/rename-sync",
            RENAME,
            "lena-ortiz"
        ),
        pull(
            12,
            "Welcome tour for new notebooks",
            "feature/tour",
            TOUR,
            "maya-chen"
        ),
        fork,
        draft,
        pull(16, "Bump the icons", "icons", ICONS, "sam-okafor"),
    ])
}

fn run(name: &str, status: &str, conclusion: Option<&str>, suite: u64) -> Value {
    json!({
        "name": name,
        "status": status,
        "conclusion": conclusion,
        "html_url": format!("{PAGE}/actions/runs/{suite}/job/{}", name.len()),
        "started_at": "2026-12-20T10:00:00Z",
        "completed_at": if status == "completed" { json!("2026-12-20T10:04:00Z") } else { Value::Null },
        "check_suite": { "id": suite },
        "app": { "name": "GitHub Actions" },
    })
}

fn check_runs(sha: &str) -> Value {
    let runs = match sha {
        RENAME => vec![
            run("Tests", "completed", Some("failure"), 9),
            run("Lint", "completed", Some("success"), 9),
        ],
        // Tests ran again (suite 7) after being cancelled (suite 5); Lint waits for a runner.
        TOUR => vec![
            run("Tests", "completed", Some("success"), 7),
            run("Tests", "completed", Some("cancelled"), 5),
            run("Lint", "queued", None, 7),
        ],
        _ => Vec::new(),
    };
    json!({ "total_count": runs.len(), "check_runs": runs })
}

fn statuses(sha: &str) -> Value {
    let status = |context: &str, state: &str, description: &str| {
        json!({
            "context": context,
            "state": state,
            "target_url": "https://deploys.example.com/atlas/12",
            "description": description,
            "created_at": "2026-12-20T10:00:00Z",
            "updated_at": "2026-12-20T10:02:00Z",
        })
    };
    let list = match sha {
        TOUR => vec![status("Preview", "success", "Preview ready")],
        THEME => vec![status("ci/lint", "pending", "")],
        _ => Vec::new(),
    };
    let state = if sha == THEME { "pending" } else { "success" };
    json!({ "state": state, "total_count": list.len(), "statuses": list })
}

fn details(number: u64) -> Value {
    json!({
        "number": number,
        "title": "Welcome tour for new notebooks",
        "html_url": format!("{PAGE}/pull/{number}"),
        "body": "Shows new people around.",
        "state": "open",
        "merged": false,
        "draft": false,
        "user": { "login": "maya-chen" },
        "base": { "ref": "main", "sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
        "head": { "ref": "feature/tour", "sha": TOUR, "repo": { "full_name": "northwind/atlas" } },
        "created_at": "2026-12-18T09:30:00Z",
        "mergeable_state": "clean",
        "comments": 2,
        "review_comments": 3,
        "additions": 120,
        "deletions": 8,
        "changed_files": 6,
        "requested_reviewers": [{ "login": "sam-okafor" }],
        "requested_teams": [{ "name": "Design" }],
        "auto_merge": null,
    })
}

fn review(login: &str, state: &str) -> Value {
    json!({ "user": { "login": login }, "state": state })
}

/// GitHub, as far as these tests go.
pub fn answer(asked: &Asked) -> Reply {
    let signed_in = asked.bearer() == Some(GOOD);
    if asked.bearer().is_some() && !signed_in {
        return reply(401, json!({ "message": "Bad credentials" }));
    }
    let (method, path) = (asked.method.as_str(), asked.path.as_str());
    if path == "/user" {
        return if signed_in {
            reply(
                200,
                json!({ "login": "maya-chen", "name": "Maya Chen", "avatar_url": null }),
            )
        } else {
            reply(401, json!({ "message": "Requires authentication" }))
        };
    }
    let Some(own) = path.strip_prefix(ROOT) else {
        return reply(404, json!({ "message": "Not Found" }));
    };
    let sha = own.split('/').nth(2).unwrap_or_default();
    match (method, own) {
        ("GET", "/pulls") if asked.header("if-none-match") == Some("\"pulls-1\"") => {
            reply(304, Value::Null)
        }
        ("GET", "/pulls") => Reply {
            headers: vec![("ETag", "\"pulls-1\"".into())],
            ..reply(200, open_pulls())
        },
        ("POST", "/pulls") if asked.body["head"] == "feature/tour" => reply(
            422,
            json!({ "message": "Validation Failed", "errors": [{ "message": "A pull request already exists for northwind:feature/tour." }] }),
        ),
        ("POST", "/pulls") => {
            let mut opened = pull(
                17,
                asked.body["title"].as_str().unwrap(),
                asked.body["head"].as_str().unwrap(),
                "6666666666666666666666666666666666666666",
                "maya-chen",
            );
            opened["draft"] = asked.body["draft"].clone();
            reply(201, opened)
        }
        ("POST", "/pulls/17/requested_reviewers") => reply(201, json!({ "number": 17 })),
        ("GET", "/pulls/12") => reply(200, details(12)),
        ("GET", "/pulls/12/reviews") => reply(
            200,
            json!([
                review("lena-ortiz", "APPROVED"),
                review("sam-okafor", "CHANGES_REQUESTED"),
                review("theo-park", "COMMENTED"),
                review("rosa-bell", "APPROVED"),
                review("rosa-bell", "DISMISSED"),
            ]),
        ),
        ("PUT", "/pulls/12/merge") => reply(
            200,
            json!({ "merged": true, "message": "Pull Request successfully merged" }),
        ),
        ("PUT", "/pulls/14/merge") => {
            reply(405, json!({ "message": "Pull Request is not mergeable" }))
        }
        ("DELETE", "/git/refs/heads/feature/tour") => reply(204, Value::Null),
        ("GET", "/actions/runs") => reply(
            200,
            json!({ "workflow_runs": [
                { "name": "Checks", "event": "pull_request", "head_branch": "feature/tour", "check_suite_id": 7 },
                { "name": "Checks", "event": "pull_request", "head_branch": "feature/tour", "check_suite_id": 5 },
            ] }),
        ),
        ("GET", _) if own.ends_with("/check-runs") => reply(200, check_runs(sha)),
        ("GET", _) if own.ends_with("/status") => reply(200, statuses(sha)),
        _ => reply(404, json!({ "message": "Not Found" })),
    }
}
