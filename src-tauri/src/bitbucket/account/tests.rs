use super::*;
use crate::bitbucket::Page;

#[test]
fn checks_the_email_before_asking() {
    assert_eq!(
        checked_email(" maya@example.com ").unwrap_or_default(),
        "maya@example.com"
    );
    for bad in [
        "",
        "maya",
        "maya@",
        "@example.com",
        "maya@example",
        "ma ya@example.com",
    ] {
        assert!(checked_email(bad).is_err(), "{bad:?}");
    }
}

#[test]
fn reads_who_you_are() {
    // Bitbucket's /user, as its API description has it (only its owner gets `username`).
    let you: RawYou = serde_json::from_value(serde_json::json!({
        "type": "user", "username": "maya-chen", "nickname": "Maya", "display_name": "Maya Chen",
        "uuid": "{a249531f-f080-4260-8a01-6be368a7ad86}", "account_id": "712020:4c1b0e3d9f2a",
        "links": {"avatar": {"href": "https://avatar-management.example/initials/MC-1.png"}}
    }))
    .unwrap_or_else(|e| panic!("{e}"));
    let account = you.account("maya@example.com");
    assert_eq!(account.username, "maya-chen");
    assert_eq!(account.name.as_deref(), Some("Maya Chen"));
    assert_eq!(account.email, "maya@example.com");
    assert_eq!(
        you.avatar(),
        Some("https://avatar-management.example/initials/MC-1.png")
    );
    // Without a user name, the nickname.
    let you: RawYou =
        serde_json::from_value(serde_json::json!({"nickname": "theo", "display_name": " "}))
            .unwrap_or_else(|e| panic!("{e}"));
    let account = you.account("theo@example.com");
    assert_eq!((account.username.as_str(), account.name), ("theo", None));
}

#[test]
fn lists_repositories_with_addresses_git_can_use() {
    // Recorded from Bitbucket: a repository, as a workspace's list gives it.
    let raw: RawRepo =
        serde_json::from_str(include_str!("../../../tests/bitbucket/repository.json"))
            .unwrap_or_else(|e| panic!("{e}"));
    let repo = account_repo(raw).unwrap_or_else(|| panic!("no repository"));
    assert_eq!(repo.forge, "Bitbucket");
    assert_eq!(
        (repo.owner.as_str(), repo.name.as_str()),
        ("northwind", "atlas-ui")
    );
    assert_eq!(repo.url, "https://bitbucket.org/northwind/atlas-ui.git");
    assert_eq!(
        repo.description.as_deref(),
        Some("The studio's interface library.")
    );
    assert!(!repo.private);
    assert!(repo.updated.starts_with("2026-12-08"));
    // Signed in, Bitbucket puts your user name in the address: git shouldn't ask by it.
    assert_eq!(
        without_user("https://maya-chen@bitbucket.org/maya/sketch.git"),
        "https://bitbucket.org/maya/sketch.git"
    );
    let page: Page<RawWorkspaceAccess> = serde_json::from_value(serde_json::json!({
        "values": [
            {"type": "workspace_access", "administrator": true, "workspace": {"type": "workspace_base", "slug": "maya-chen", "uuid": "{1}"}},
            {"type": "workspace_access", "administrator": false, "workspace": {"type": "workspace_base", "slug": "northwind", "uuid": "{2}"}}
        ],
        "pagelen": 100
    }))
    .unwrap_or_else(|e| panic!("{e}"));
    let slugs: Vec<String> = page
        .values
        .into_iter()
        .map(|access| access.workspace.slug)
        .collect();
    assert_eq!(slugs, ["maya-chen", "northwind"]);
}
