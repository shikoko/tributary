//! What the stand-in answers: Bitbucket's recorded answers, and its own for what it was sent.

use super::*;

fn person(name: &str, nickname: &str, uuid: &str) -> Value {
    json!({ "type": "user", "display_name": name, "nickname": nickname, "uuid": uuid, "account_id": format!("712020:{nickname}") })
}

/// Bitbucket, as far as these tests go.
pub(super) fn answer(asked: &Asked, switches: &mut Switches, root: &str) -> Reply {
    if std::mem::take(&mut switches.too_many) {
        return Reply {
            status: 429,
            headers: vec![("Retry-After", "120".into())],
            body: String::new(),
        };
    }
    let token = asked.token().filter(|_| !switches.refuse_all);
    if asked.who.is_some() && !matches!(token, Some(GOOD | NO_USER_SCOPE | NO_PULL_SCOPE)) {
        return error(401, "Unauthorized", &[]);
    }
    let path = asked.path.as_str();
    let get = asked.method == "GET";
    let post = asked.method == "POST";
    // Where the repository's own requests are, and the rest.
    let own = path.strip_prefix(ROOT);
    match (get, post, path, own) {
        (true, _, "/user", _) => match token {
            None => error(401, "Unauthorized", &[]),
            Some(NO_USER_SCOPE) => error(
                403,
                "Your credentials lack one or more required privilege scopes.",
                &["account"],
            ),
            Some(_) => {
                let mut you = person("Maya Chen", "maya", MAYA);
                you["username"] = json!("maya-chen");
                reply(200, you)
            }
        },
        (true, _, "/user/workspaces", _) if token.is_some() => reply(
            200,
            json!({ "values": [{ "type": "workspace_access", "workspace": { "slug": "northwind" } }], "pagelen": 100 }),
        ),
        (true, _, "/repositories/northwind", _) if token.is_some() => {
            if asked.query.contains("parent.uuid") {
                recorded(200, include_str!("forks.json"))
            } else if asked.query.contains("fields=values.slug") {
                reply(200, json!({ "values": [{ "slug": "atlas-ui" }] }))
            } else {
                let repository: Value =
                    serde_json::from_str(include_str!("repository.json")).unwrap();
                reply(200, json!({ "values": [repository], "pagelen": 100 }))
            }
        }
        (true, _, "/workspaces/northwind/members", _) => reply(
            200,
            json!({ "values": [
                { "type": "workspace_membership", "user": person("Lena Ortiz", "lena", LENA) },
                { "type": "workspace_membership", "user": person("Maya Chen", "maya", MAYA) },
                { "type": "workspace_membership", "user": person("Sam Okafor", "sam", SAM) },
            ] }),
        ),
        (_, _, _, Some(own)) => repository(asked, own, token, root, switches.ended),
        _ => error(404, "Nothing here in the stand-in", &[]),
    }
}

/// The recorded pipelines (names changed), as a commit's: #189, made to have failed (or to
/// have been stopped, or read before it said how it went).
fn commit_pipelines(query: &str, ended: Ended) -> Value {
    let mut page: Value = serde_json::from_str(include_str!("pipelines.json")).unwrap();
    let values = page["values"].as_array_mut().unwrap();
    values
        .retain(|pipeline| query.contains(pipeline["target"]["commit"]["hash"].as_str().unwrap()));
    for pipeline in values.iter_mut() {
        if pipeline["build_number"] == 189 {
            pipeline["state"] = match ended {
                Ended::Failed | Ended::Stopped => {
                    json!({ "name": "COMPLETED", "result": { "name": result(ended) } })
                }
                Ended::NoResultYet | Ended::StepNoResultYet => {
                    json!({ "name": "COMPLETED", "type": "pipeline_state_completed" })
                }
            };
            // Another pipeline to Tributary, which keeps a finished pipeline's steps.
            match ended {
                Ended::Failed => {}
                Ended::Stopped => {
                    pipeline["uuid"] = json!("{6c1e9a42-3b7d-4f08-a5e2-9d4c7b1f0e63}")
                }
                Ended::NoResultYet | Ended::StepNoResultYet => {
                    pipeline["uuid"] = json!("{a3f08d6e-52c1-4b9a-8e7d-1f4c6b2a9d05}")
                }
            }
        }
    }
    page
}

/// How #189 and its tests ended, as Bitbucket says it.
fn result(ended: Ended) -> &'static str {
    if ended == Ended::Stopped {
        "STOPPED"
    } else {
        "FAILED"
    }
}

/// #189's steps: its tests failed (or were stopped), so the last step didn't run.
fn failed_steps(ended: Ended) -> Value {
    let mut page: Value = serde_json::from_str(include_str!("pipeline-steps.json")).unwrap();
    for step in page["values"].as_array_mut().unwrap() {
        match step["name"].as_str().unwrap() {
            "Test" if ended == Ended::StepNoResultYet => {
                step["state"] =
                    json!({ "name": "COMPLETED", "type": "pipeline_step_state_completed" })
            }
            "Test" => {
                step["state"] = json!({ "name": "COMPLETED", "result": { "name": result(ended) } })
            }
            "Push and Tag" => {
                step["state"] = json!({ "name": "COMPLETED", "result": { "name": "NOT_RUN" } })
            }
            _ => {}
        }
    }
    page
}

/// The repository northwind/atlas-ui's part of the API: `own` is the path after it.
fn repository(asked: &Asked, own: &str, token: Option<&str>, root: &str, ended: Ended) -> Reply {
    let get = asked.method == "GET";
    let post = asked.method == "POST";
    let put = asked.method == "PUT";
    match own {
        // Team activity's: every state, the most recently changed first.
        "/pullrequests" if get && asked.query.contains("state=MERGED") => {
            recorded(200, include_str!("pullrequests-recent.json"))
        }
        "/pullrequests/5647" if put => {
            let mut changed: Value =
                serde_json::from_str(include_str!("pullrequest-open.json")).unwrap();
            for (key, value) in asked.body.as_object().unwrap() {
                changed[key] = value.clone();
            }
            reply(200, changed)
        }
        "/pullrequests/5647/tasks" if get => recorded(200, include_str!("tasks.json")),
        _ if put && own.starts_with("/pullrequests/5647/tasks/") => {
            let resolved = asked.body["state"] == "RESOLVED";
            reply(
                200,
                json!({
                    "id": own.rsplit('/').next().unwrap().parse::<u64>().unwrap(),
                    "state": asked.body["state"],
                    "content": { "raw": "Update docs (if any functionality changed) [allow-automerge]" },
                    "created_on": "2026-12-07T16:12:55.774857+00:00",
                    "resolved_by": if resolved { person("Maya Chen", "maya", MAYA) } else { Value::Null },
                }),
            )
        }
        "/pipelines/" if get => reply(200, commit_pipelines(&asked.query, ended)),
        "/pipelines/" if post => reply(
            201,
            json!({ "type": "pipeline", "uuid": "{0b6f3c2e-1d4a-4e8b-9c7f-2a5d6e8f1b3c}", "build_number": 190 }),
        ),
        "/pipelines/189" if get => {
            let page = commit_pipelines(PIPELINE_COMMIT, ended);
            reply(200, page["values"][0].clone())
        }
        _ if get && own.starts_with("/pipelines/%7B") && own.ends_with("/steps/") => {
            reply(200, failed_steps(ended))
        }
        // A step's log is a file (application/octet-stream), not JSON: Bitbucket answers a
        // request that takes only JSON back with 406 Not Acceptable.
        _ if get && own.starts_with("/pipelines/%7B") && own.ends_with("/log") => {
            if asked.accept.as_deref() == Some("application/json") {
                error(406, "Not Acceptable", &[])
            } else {
                recorded(200, include_str!("step-log.txt"))
            }
        }
        _ if get && own == format!("/src/{PIPELINE_COMMIT}/bitbucket-pipelines.yml") => {
            recorded(200, include_str!("bitbucket-pipelines.yml"))
        }
        "/pullrequests" if get => {
            if token == Some(NO_PULL_SCOPE) {
                return error(
                    403,
                    "Your credentials lack one or more required privilege scopes.",
                    &["pullrequest"],
                );
            }
            if asked.query.contains("pagelen=1&") {
                return reply(200, json!({ "values": [{ "id": 5647 }] }));
            }
            let etag = "\"open-1\"".to_owned();
            if asked.if_none_match.as_deref() == Some(etag.as_str()) {
                return Reply {
                    status: 304,
                    headers: vec![("ETag", etag)],
                    body: String::new(),
                };
            }
            Reply {
                status: 200,
                headers: vec![("ETag", etag)],
                body: include_str!("pullrequests-open.json").to_owned(),
            }
        }
        "/pullrequests" if post => {
            let branch = asked.body["source"]["branch"]["name"].clone();
            reply(
                201,
                json!({
                    "type": "pullrequest", "id": 5701, "title": asked.body["title"], "draft": asked.body["draft"],
                    "author": person("Maya Chen", "maya", MAYA),
                    "source": { "branch": { "name": branch }, "commit": { "hash": "7d1e5a0c9b2f" }, "repository": { "full_name": "northwind/atlas-ui" } },
                    "links": { "html": { "href": "https://bitbucket.org/northwind/atlas-ui/pull-requests/5701" } }
                }),
            )
        }
        "/effective-default-reviewers" => reply(
            200,
            json!({ "values": [
                { "type": "default_reviewer_and_type", "reviewer_type": "repository", "user": person("Sam Okafor", "sam", SAM) },
                { "type": "default_reviewer_and_type", "reviewer_type": "project", "user": person("Maya Chen", "maya", MAYA) },
            ] }),
        ),
        "/pullrequests/5647" if get => recorded(200, include_str!("pullrequest-open.json")),
        "/pullrequests/5647/diffstat" => recorded(200, include_str!("diffstat.json")),
        "/pullrequests/5647/mergeability/checks" => {
            recorded(200, include_str!("mergeability-checks.json"))
        }
        "/pullrequests/5647/comments" if get => recorded(200, include_str!("comments-inline.json")),
        "/pullrequests/5647/comments" if post => reply(
            201,
            json!({ "type": "pullrequest_comment", "id": 2013900001 }),
        ),
        "/pullrequests/5647/approve" | "/pullrequests/5647/request-changes" if post => reply(
            200,
            json!({ "type": "participant", "approved": own.ends_with("approve") }),
        ),
        "/pullrequests/5647/merge" if post => Reply {
            status: 202,
            headers: vec![(
                "Location",
                format!("{root}{ROOT}/pullrequests/5647/merge/task-status/7e1f04c2"),
            )],
            body: String::new(),
        },
        "/pullrequests/5647/merge/task-status/7e1f04c2" => reply(
            200,
            json!({ "task_status": "SUCCESS", "merge_result": { "type": "pullrequest", "id": 5647, "state": "MERGED" } }),
        ),
        "/pullrequests/5648/merge" if post => error(
            403,
            "Your credentials lack one or more required privilege scopes.",
            &["pullrequest:write"],
        ),
        "/refs/branches/master" => recorded(200, include_str!("branch.json")),
        _ if get && own.starts_with("/commit/") && own.ends_with("/statuses") => {
            if own.starts_with("/commit/019117301360") {
                recorded(200, include_str!("statuses.json"))
            } else {
                reply(200, json!({ "values": [], "pagelen": 100 }))
            }
        }
        _ => recorded(404, include_str!("error-404.json")),
    }
}
