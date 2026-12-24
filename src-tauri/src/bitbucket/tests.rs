use super::errors::{error_message, token_scope};
use super::*;
use crate::github::Forge;

fn atlas_ui() -> Repo {
    Repo {
        remote: "origin".into(),
        workspace: "northwind".into(),
        slug: "atlas-ui".into(),
    }
}

#[test]
fn finds_a_repository_on_bitbucket() {
    assert_eq!(
        split_repo_url("https://bitbucket.org/northwind/atlas-ui"),
        Some(("northwind".into(), "atlas-ui".into()))
    );
    // A workspace's page, or deeper than a repository.
    assert_eq!(split_repo_url("https://bitbucket.org/northwind"), None);
    assert_eq!(
        split_repo_url("https://bitbucket.org/northwind/atlas-ui/src"),
        None
    );
    assert_eq!(
        split_repo_url("https://github.com/northwind/atlas-ui"),
        None
    );
    let repo = atlas_ui();
    assert_eq!(repo.full_name(), "northwind/atlas-ui");
    assert_eq!(repo.page(), "https://bitbucket.org/northwind/atlas-ui");
    assert!(repo.api().ends_with("/2.0/repositories/northwind/atlas-ui"));
}

#[test]
fn names_scopes_as_api_tokens_do() {
    assert_eq!(
        token_scope("pullrequest:write"),
        "write:pullrequest:bitbucket"
    );
    assert_eq!(token_scope("repository"), "read:repository:bitbucket");
    assert_eq!(token_scope("account"), "read:user:bitbucket");
    assert_eq!(
        token_scope("read:pipeline:bitbucket"),
        "read:pipeline:bitbucket"
    );
    assert_eq!(listed(&[]), "");
    assert_eq!(listed(&["a".into()]), "a");
    assert_eq!(listed(&["a".into(), "b".into(), "c".into()]), "a, b and c");
}

#[test]
fn reads_error_answers() {
    let missing: Value = serde_json::json!({
        "type": "error",
        "error": {
            "message": "Your credentials lack one or more required privilege scopes.",
            "detail": {"granted": ["read:pullrequest:bitbucket"], "required": ["pullrequest:write"]}
        }
    });
    assert_eq!(missing_scopes(&missing), ["write:pullrequest:bitbucket"]);
    let said = explain(reqwest::StatusCode::FORBIDDEN, &missing, "merge it", true).to_string();
    assert!(said.contains("can't merge it"), "{said}");
    assert!(
        said.contains("write:pullrequest:bitbucket scope."),
        "{said}"
    );

    // Recorded from Bitbucket: a repository that isn't there.
    let gone: Value = serde_json::from_str(include_str!("../../tests/bitbucket/error-404.json"))
        .unwrap_or_else(|e| panic!("{e}"));
    let said = explain(reqwest::StatusCode::NOT_FOUND, &gone, "show it", false).to_string();
    assert!(
        said.starts_with("Bitbucket couldn't show it: You may not have access"),
        "{said}"
    );

    let fields = serde_json::json!({
        "type": "error",
        "error": {"message": "Bad request", "fields": {"reviewers": ["The author cannot be a reviewer."]}}
    });
    assert_eq!(
        error_message(&fields).as_deref(),
        Some("Bad request: The author cannot be a reviewer.")
    );
    let detail = serde_json::json!({
        "type": "error",
        "error": {"message": "You can't merge this pull request.", "detail": "It has unresolved tasks."}
    });
    assert_eq!(
        error_message(&detail).as_deref(),
        Some("You can't merge this pull request: It has unresolved tasks.")
    );
    let said = explain(
        reqwest::StatusCode::UNAUTHORIZED,
        &Value::Null,
        "merge it",
        true,
    )
    .to_string();
    assert!(said.contains("sign in again"), "{said}");
    assert_eq!(error_message(&Value::Null), None);
}

#[test]
fn reads_open_pull_requests_and_leaves_out_forks() {
    // Recorded from Bitbucket: northwind/atlas-ui's open pull requests, with the fields the
    // branch labels ask for, and one from a fork added.
    let page: Page<RawPull> =
        serde_json::from_str(include_str!("../../tests/bitbucket/pullrequests-open.json"))
            .unwrap_or_else(|e| panic!("{e}"));
    assert!(page.next.is_some());
    let found = from_repo(page.values, &atlas_ui());
    assert_eq!(found.len(), 4);
    let (renovate, sha) = &found[0];
    assert_eq!(renovate.number, 5624);
    assert_eq!(
        renovate.branch,
        "issue/renovate-release/10.2.x-jquery.version-maven"
    );
    assert_eq!(renovate.author, "studio-renovate-bot");
    assert_eq!(
        renovate.url,
        "https://bitbucket.org/northwind/atlas-ui/pull-requests/5624"
    );
    assert_eq!(sha.as_deref(), Some("290b2591dec9"));
    assert_eq!(renovate.forge, Forge::Bitbucket);
    let draft = found.iter().find(|(pull, _)| pull.number == 5648);
    assert!(draft.is_some_and(|(pull, _)| pull.draft && pull.author == "Maya Chen"));
    assert!(
        !found.iter().any(|(pull, _)| pull.number == 5999),
        "the fork's"
    );
}

#[test]
fn reads_how_a_build_went() {
    assert_eq!(status_state("SUCCESSFUL"), Some(CheckState::Success));
    assert_eq!(status_state("FAILED"), Some(CheckState::Failure));
    assert_eq!(status_state("INPROGRESS"), Some(CheckState::Pending));
    assert_eq!(status_state("STOPPED"), Some(CheckState::Cancelled));
    assert_eq!(status_state("SOMETHING_NEW"), None);
}
