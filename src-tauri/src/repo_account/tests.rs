use super::asking::{github_access, gitlab_access};
use super::*;

fn known(user: &str, login: &str) -> KnownAccount {
    KnownAccount {
        host: "github.com".into(),
        user: user.into(),
        login: login.into(),
    }
}

#[test]
fn chooses_an_account_that_can_push_then_one_named_like_the_owner() {
    let (personal, work) = (
        known("maya-chen", "maya-chen"),
        known("maya-acme", "maya-acme"),
    );
    // Only the work account can push to the work repository.
    let picked = best(
        &[(&personal, Access::Read), (&work, Access::Push)],
        "acme-studio",
        Some("maya-chen"),
    );
    assert_eq!(picked.map(|a| a.user.as_str()), Some("maya-acme"));
    // Both can push to your own: the one named like its owner.
    let picked = best(
        &[(&work, Access::Push), (&personal, Access::Push)],
        "Maya-Chen",
        Some("maya-acme"),
    );
    assert_eq!(picked.map(|a| a.user.as_str()), Some("maya-chen"));
    // Both can push to a team's: the one git uses already.
    let picked = best(
        &[(&personal, Access::Push), (&work, Access::Push)],
        "acme-studio",
        Some("maya-acme"),
    );
    assert_eq!(picked.map(|a| a.user.as_str()), Some("maya-acme"));
    // Both can only read it (an open project): the one git uses, else the first.
    let picked = best(
        &[(&personal, Access::Read), (&work, Access::Read)],
        "rust-lang",
        None,
    );
    assert_eq!(picked.map(|a| a.user.as_str()), Some("maya-chen"));
    // An account that can see it beats one that couldn't be asked.
    let picked = best(
        &[(&personal, Access::Unknown), (&work, Access::Read)],
        "acme-studio",
        Some("maya-chen"),
    );
    assert_eq!(picked.map(|a| a.user.as_str()), Some("maya-acme"));
    // None can see it, or none could be asked: nothing is chosen.
    assert!(
        best(
            &[(&personal, Access::None), (&work, Access::Unknown)],
            "x",
            None
        )
        .is_none()
    );
    assert!(best(&[], "x", None).is_none());
}

#[test]
fn reads_what_an_account_may_do() {
    let github = serde_json::json!({"permissions": {"admin": false, "push": true, "pull": true}});
    assert_eq!(github_access(&github), Access::Push);
    let read = serde_json::json!({"permissions": {"admin": false, "push": false, "pull": true}});
    assert_eq!(github_access(&read), Access::Read);
    // A public repository, asked by someone who isn't in it: no permissions at all.
    assert_eq!(
        github_access(&serde_json::json!({"name": "app"})),
        Access::Read
    );
    let developer = serde_json::json!({"permissions": {"project_access": null, "group_access": {"access_level": 30}}});
    assert_eq!(gitlab_access(&developer), Access::Push);
    let reporter = serde_json::json!({"permissions": {"project_access": {"access_level": 20}, "group_access": null}});
    assert_eq!(gitlab_access(&reporter), Access::Read);
}

#[test]
fn only_counts_accounts_on_the_repositorys_site_once() {
    let site = Site::GitHub {
        remote: "origin".into(),
        full_name: "acme-studio/notebook".into(),
    };
    let mut gitlab = known("maya", "maya");
    gitlab.host = "gitlab.com".into();
    let mut shouting = known("maya-chen", "maya-chen");
    shouting.host = "GitHub.com".into();
    let list = [
        known("maya-chen", "maya-chen"),
        gitlab,
        shouting,
        known("maya-acme", "maya-acme"),
    ];
    let found: Vec<&str> = on_site(&site, &list)
        .iter()
        .map(|a| a.user.as_str())
        .collect();
    assert_eq!(found, ["maya-chen", "maya-acme"]);
    assert_eq!(site.owner(), "acme-studio");
}
