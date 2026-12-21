//! What the stand-in for gitlab.com's API answers, for a project `northwind/atlas`: four open
//! merge requests (one from a fork, two drafts), their pipelines, one in full with its
//! approvals and jobs, and opening and merging them.

use serde_json::{Value, json};

use crate::stand_in::{Asked, Reply, json as reply};

/// A personal access token gitlab.com takes (in its PRIVATE-TOKEN header).
pub const GOOD: &str = "glpat-northwindGood01234";
pub const PROJECT: &str = "/api/v4/projects/northwind%2Fatlas";
pub const PAGE: &str = "https://gitlab.com/northwind/atlas";

fn merge_request(iid: u64, title: &str, branch: &str, author: &str) -> Value {
    json!({
        "iid": iid,
        "title": title,
        "web_url": format!("{PAGE}/-/merge_requests/{iid}"),
        "source_branch": branch,
        "draft": false,
        "work_in_progress": false,
        "author": { "username": author },
        "project_id": 7,
        "source_project_id": 7,
    })
}

fn open_requests() -> Value {
    let mut old_draft = merge_request(22, "WIP: Dark theme", "dark-theme", "maya-chen");
    old_draft["work_in_progress"] = json!(true);
    let mut fork = merge_request(23, "Translate the menus", "menus", "sam-okafor");
    fork["source_project_id"] = json!(99);
    let mut draft = merge_request(24, "Draft: Bump the icons", "icons", "sam-okafor");
    draft["draft"] = json!(true);
    json!([
        merge_request(
            21,
            "Welcome tour for new notebooks",
            "feature/tour",
            "maya-chen"
        ),
        old_draft,
        fork,
        draft,
    ])
}

fn details() -> Value {
    json!({
        "iid": 21,
        "title": "Welcome tour for new notebooks",
        "web_url": format!("{PAGE}/-/merge_requests/21"),
        "description": "Shows new people around.",
        "state": "opened",
        "draft": false,
        "author": { "username": "maya-chen" },
        "source_branch": "feature/tour",
        "target_branch": "main",
        "created_at": "2026-12-18T09:30:00Z",
        "detailed_merge_status": "mergeable",
        "has_conflicts": false,
        "user_notes_count": 4,
        "changes_count": "6",
        "reviewers": [{ "username": "lena-ortiz" }, { "username": "sam-okafor" }],
        "merge_when_pipeline_succeeds": false,
        "head_pipeline": { "id": 501 },
        "diff_refs": { "base_sha": "a".repeat(40), "head_sha": "2".repeat(40) },
    })
}

fn job(name: &str, stage: &str, status: &str, allow_failure: bool) -> Value {
    json!({
        "name": name,
        "stage": stage,
        "status": status,
        "allow_failure": allow_failure,
        "web_url": format!("{PAGE}/-/jobs/{}", name.len()),
        "started_at": "2026-12-20T10:00:00Z",
        "finished_at": "2026-12-20T10:04:00Z",
    })
}

/// gitlab.com, as far as these tests go.
pub fn answer(asked: &Asked) -> Reply {
    let token = asked.header("private-token");
    if token.is_some_and(|token| token != GOOD) || asked.bearer().is_some() {
        return reply(401, json!({ "message": "401 Unauthorized" }));
    }
    let signed_in = token == Some(GOOD);
    let (method, path) = (asked.method.as_str(), asked.path.as_str());
    if path == "/api/v4/user" {
        return if signed_in {
            reply(
                200,
                json!({ "username": "maya-chen", "name": "Maya Chen", "avatar_url": null }),
            )
        } else {
            reply(401, json!({ "message": "401 Unauthorized" }))
        };
    }
    if path == "/api/v4/users" {
        let found = asked.query == "username=lena-ortiz";
        return reply(
            200,
            if found {
                json!([{ "id": 31, "username": "lena-ortiz" }])
            } else {
                json!([])
            },
        );
    }
    let Some(own) = path.strip_prefix(PROJECT) else {
        return reply(404, json!({ "message": "404 Project Not Found" }));
    };
    match (method, own) {
        ("GET", "") => reply(
            200,
            json!({ "id": 7, "path_with_namespace": "northwind/atlas" }),
        ),
        ("GET", "/merge_requests") => reply(200, open_requests()),
        ("GET", "/merge_requests/21/pipelines") => {
            reply(200, json!([{ "id": 501, "status": "failed" }]))
        }
        ("GET", "/merge_requests/22/pipelines") => {
            reply(200, json!([{ "id": 502, "status": "running" }]))
        }
        ("GET", "/merge_requests/24/pipelines") => reply(200, json!([])),
        ("GET", "/merge_requests/21") => reply(200, details()),
        ("GET", "/merge_requests/21/approvals") => reply(
            200,
            json!({ "approved_by": [{ "user": { "username": "lena-ortiz" } }] }),
        ),
        ("GET", "/pipelines/501/jobs") => reply(
            200,
            json!([
                job("test", "test", "failed", false),
                job("lint", "test", "failed", true),
                job("build", "build", "success", false),
                job("deploy", "deploy", "manual", false),
            ]),
        ),
        ("POST", "/merge_requests") if asked.body["source_branch"] == "feature/tour" => reply(
            409,
            json!({ "message": ["Another open merge request already exists for this source branch: !21"] }),
        ),
        ("POST", "/merge_requests") => {
            let mut opened = merge_request(
                25,
                asked.body["title"].as_str().unwrap(),
                asked.body["source_branch"].as_str().unwrap(),
                "maya-chen",
            );
            opened["draft"] = json!(asked.body["title"].as_str().unwrap().starts_with("Draft: "));
            reply(201, opened)
        }
        ("PUT", "/merge_requests/21/merge") => reply(200, json!({ "iid": 21, "state": "merged" })),
        ("PUT", "/merge_requests/22/merge") => {
            reply(405, json!({ "message": "405 Method Not Allowed" }))
        }
        _ => reply(404, json!({ "message": "404 Not Found" })),
    }
}
