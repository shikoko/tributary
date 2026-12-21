use super::bases::long_lived;
use super::drafting::messages;
use super::*;

#[test]
fn reads_error_messages() {
    let github = serde_json::json!({
        "message": "Validation Failed",
        "errors": [{"resource": "PullRequest", "code": "custom", "message": "A pull request already exists for maya:feat/menu."}]
    });
    assert_eq!(
        error_message(&github).unwrap(),
        "A pull request already exists for maya:feat/menu."
    );
    let gitlab = serde_json::json!({"message": ["Another open merge request already exists for this source branch: !12"]});
    assert!(error_message(&gitlab).unwrap().starts_with("Another open"));
    let fields = serde_json::json!({"message": {"target_branch": ["is invalid"]}});
    assert_eq!(error_message(&fields).unwrap(), "target_branch is invalid");
    assert_eq!(
        error_message(&serde_json::json!({"error": "insufficient_scope"})).unwrap(),
        "insufficient_scope"
    );
    assert_eq!(error_message(&serde_json::json!({})), None);
}

fn distance(name: &str, brings: u32, extra: u32) -> Distance {
    Distance {
        name: name.to_owned(),
        brings,
        extra,
    }
}

#[test]
fn starts_on_the_branch_it_was_made_from() {
    // Made from dev: into main it would also bring dev's own two commits.
    let made_from_dev = [distance("main", 3, 0), distance("dev", 1, 4)];
    assert_eq!(
        closest_base(&made_from_dev, Some("main")).as_deref(),
        Some("dev")
    );
    // Made from main, with dev ahead of it: both get one commit, and main is the default.
    let made_from_main = [distance("dev", 1, 4), distance("main", 1, 0)];
    assert_eq!(
        closest_base(&made_from_main, Some("main")).as_deref(),
        Some("main")
    );
    // Without a default among them, the one with fewer commits of its own.
    assert_eq!(closest_base(&made_from_main, None).as_deref(), Some("main"));
    let same = [distance("release/2.0", 2, 1), distance("release/1.9", 2, 1)];
    assert_eq!(closest_base(&same, None).as_deref(), Some("release/1.9"));
}

#[test]
fn falls_back_when_it_brings_nothing_anywhere() {
    // Already merged everywhere: no branch it was made from can be told.
    let merged = [distance("main", 0, 5), distance("dev", 0, 2)];
    assert_eq!(closest_base(&merged, Some("main")), None);
    assert_eq!(closest_base(&[], Some("main")), None);
    // One it's merged into doesn't count against the others.
    let partly = [distance("dev", 0, 2), distance("main", 4, 0)];
    assert_eq!(closest_base(&partly, Some("main")).as_deref(), Some("main"));
}

#[test]
fn suggests_only_branches_that_stay() {
    for name in [
        "main",
        "master",
        "develop",
        "development",
        "dev",
        "trunk",
        "next",
        "staging",
        "stable",
        "release/2.0",
        "release-1.4",
        "releases/1.4",
    ] {
        assert!(long_lived(name), "{name}");
    }
    for name in [
        "feature/cleanup",
        "fix/door",
        "devops/ci",
        "main-old",
        "hotfix/1",
    ] {
        assert!(!long_lived(name), "{name}");
    }
}

#[test]
fn reads_commit_messages() {
    let found = messages("Add a\x1f\x1e\nFix b\x1fBecause it broke.\n\nTwice.\n\x1e\n");
    assert_eq!(found.len(), 2);
    assert_eq!(
        (found[0].summary.as_str(), found[0].body.as_str()),
        ("Add a", "")
    );
    assert_eq!(found[1].body, "Because it broke.\n\nTwice.");
}

#[test]
fn sorts_checks_failed_first() {
    let check = |name: &str, state| Check {
        name: name.into(),
        state,
        ..Check::default()
    };
    let mut checks = vec![
        check("lint", Some(CheckState::Success)),
        check("docs", None),
        check("test", Some(CheckState::Failure)),
        check("build", Some(CheckState::Pending)),
        check("audit", Some(CheckState::Success)),
    ];
    sort_checks(&mut checks);
    let names: Vec<_> = checks.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(names, ["test", "build", "audit", "lint", "docs"]);
}
