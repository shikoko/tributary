#[test]
fn keeps_pictures_on_disk_by_a_hash_and_forgets_them() {
    let folder = std::env::temp_dir().join(format!("tributary-avatars-{}", std::process::id()));
    keep_in(folder.clone());
    let picture = Some("data:image/png;base64,AAAA".to_owned());
    to_disk("rosa@example.com", &picture);
    to_disk("nobody@example.com", &None);
    assert_eq!(from_disk("rosa@example.com"), Some((picture, true)));
    assert_eq!(from_disk("nobody@example.com"), Some((None, true)));
    assert_eq!(from_disk("theo@example.com"), None);
    // The folder doesn't list the addresses.
    let names: Vec<String> = std::fs::read_dir(&folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();
    assert!(
        names
            .iter()
            .all(|name| name.len() == 64 && !name.contains('@')),
        "{names:?}"
    );
    forget();
    assert!(!folder.exists());
}

use super::*;

#[test]
fn knows_github_noreply_addresses() {
    assert_eq!(
        noreply_picture("123+maya@users.noreply.github.com").as_deref(),
        Some("https://avatars.githubusercontent.com/u/123?s=80&v=4")
    );
    assert_eq!(
        noreply_picture("maya@users.noreply.github.com").as_deref(),
        Some("https://github.com/maya.png?size=80")
    );
    assert_eq!(noreply_picture("maya@example.com"), None);
}

#[test]
fn hashes_addresses_for_gravatar() {
    assert_eq!(
        gravatar("maya@example.com"),
        "https://www.gravatar.com/avatar/a813d5642c0c2fea0799d8b05fdb19dfe01ed1ebdf511c861d8c079ac655c9e6?s=80&d=404"
    );
}

#[test]
fn finds_accounts_behind_commit_emails() {
    let commits: Vec<RawCommit> = serde_json::from_str(
        r#"[
              {"commit": {"author": {"email": "Maya@Example.com"}, "committer": {"email": "noreply@github.com"}},
               "author": {"avatar_url": "https://avatars.githubusercontent.com/u/1?v=4"},
               "committer": {"avatar_url": "https://avatars.githubusercontent.com/u/19864447?v=4"}},
              {"commit": {"author": {"email": "sam@example.com"}, "committer": {"email": "sam@example.com"}},
               "author": null, "committer": null}
            ]"#,
    )
    .unwrap();
    let found = accounts_of(commits);
    assert_eq!(
        found.get("maya@example.com"),
        Some(&Some(
            "https://avatars.githubusercontent.com/u/1?v=4".to_owned()
        ))
    );
    // Known to have no account.
    assert_eq!(found.get("sam@example.com"), Some(&None));
    assert!(!found.contains_key("noreply@github.com"));
    assert_eq!(
        sized("https://avatars.githubusercontent.com/u/1?v=4"),
        "https://avatars.githubusercontent.com/u/1?v=4&s=80"
    );
}
