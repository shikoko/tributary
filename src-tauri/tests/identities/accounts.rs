//! An identity's account on the repository's site: signing in as it, Bitbucket's email and
//! user name, and repositories with no site.

use super::*;

#[test]
fn signs_in_as_the_identitys_account_on_the_repositorys_site() {
    let repo = TempRepo::new("identity-account");
    repo.git(&[
        "remote",
        "add",
        "origin",
        "https://maya-chen@github.com/acme-studio/notebook.git",
    ]);
    let identity = IdentitySetup {
        accounts: vec![
            account("gitlab.com", "maya", "maya"),
            account("github.com", "maya-acme", "maya-acme"),
        ],
        signing: SigningMode::Usual,
        signing_key: None,
        ssh_key: None,
        ..work("")
    };
    assert_eq!(
        use_identity(&repo, identity).unwrap(),
        "Commits here are made as Work (maya@acme-studio.example), and pushed as maya-acme"
    );
    assert_eq!(
        local(&repo, "credential.https://github.com.username").as_deref(),
        Some("maya-acme")
    );
    // The address named the other account, which git would go by first: now this one.
    assert_eq!(
        repo.git(&["remote", "get-url", "origin"]),
        "https://maya-acme@github.com/acme-studio/notebook.git"
    );
    let now = repo_account::account(repo.path()).unwrap().unwrap();
    assert_eq!(
        (now.user.as_deref(), now.chosen_by),
        (Some("maya-acme"), ChosenBy::Address)
    );

    // No account on the site: the repository's own choice is left as it is.
    use_identity(
        &repo,
        IdentitySetup {
            accounts: vec![account("gitlab.com", "maya", "maya")],
            ..personal()
        },
    )
    .unwrap();
    assert_eq!(
        local(&repo, "credential.https://github.com.username").as_deref(),
        Some("maya-acme")
    );
}

#[test]
fn signs_in_to_bitbucket_with_the_accounts_email_and_user_name() {
    let repo = TempRepo::new("identity-bitbucket");
    repo.git(&[
        "remote",
        "add",
        "origin",
        "https://bitbucket.org/acme-studio/notebook.git",
    ]);
    let identity = IdentitySetup {
        accounts: vec![account(
            "bitbucket.org",
            "maya@acme-studio.example",
            "maya-acme",
        )],
        ..personal()
    };
    let said = use_identity(&repo, identity).unwrap();
    assert!(said.ends_with("pushed as maya-acme"), "{said}");
    assert_eq!(
        local(&repo, "credential.https://bitbucket.org.username").as_deref(),
        Some("maya-acme")
    );
    assert_eq!(
        local(&repo, "credential.https://api.bitbucket.org.username").as_deref(),
        Some("maya@acme-studio.example")
    );
}

#[test]
fn leaves_accounts_alone_where_there_is_no_site() {
    let repo = TempRepo::new("identity-no-site");
    repo.git(&["remote", "add", "origin", "/somewhere/else.git"]);
    let identity = IdentitySetup {
        accounts: vec![account("github.com", "maya-acme", "maya-acme")],
        ..personal()
    };
    assert_eq!(
        use_identity(&repo, identity).unwrap(),
        "Commits here are made as Personal (maya.chen@example.com)"
    );
    assert_eq!(local(&repo, "credential.https://github.com.username"), None);
}
