//! Using one of your identities in a repository: its name and email on commits, how it
//! signs them, the SSH key it pushes with, and its account on the repository's site, all
//! in the repository's own git settings (so git in a terminal follows them too).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::path::PathBuf;

use common::{TempRepo, run};
use tributary_lib::actions::{Action, IdentitySetup, SigningMode, repo_identity, signing_settings};
use tributary_lib::repo_account::{self, ChosenBy, KnownAccount};

#[path = "identities/accounts.rs"]
mod accounts;
#[path = "identities/ssh.rs"]
mod ssh;

const KEY: &str =
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGxQ4oTTN0iSGKNPhlrkKZHzrqLmVp7HmVi2cQ6HTFxa maya@acme\n";

/// A folder of the test's own with an SSH key called `name` in it (its private half is
/// only a stand-in): the key's public file, and its private one.
fn ssh_key(test: &str, folder: &str, name: &str) -> (PathBuf, String, String) {
    let dir = std::env::temp_dir()
        .join(format!(
            "tributary-identity-keys-{}-{test}",
            std::process::id()
        ))
        .join(folder);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let private = dir.join(name);
    std::fs::write(&private, "PRIVATE").unwrap();
    let public = dir.join(format!("{name}.pub"));
    std::fs::write(&public, KEY).unwrap();
    (
        dir,
        public.to_string_lossy().into_owned(),
        private.to_string_lossy().replace('\\', "/"),
    )
}

fn work(key: &str) -> IdentitySetup {
    IdentitySetup {
        label: "Work".into(),
        name: "Maya Chen".into(),
        email: "maya@acme-studio.example".into(),
        signing: SigningMode::Ssh,
        signing_key: Some(key.into()),
        ssh_key: Some(key.into()),
        accounts: Vec::new(),
    }
}

fn personal() -> IdentitySetup {
    IdentitySetup {
        label: "Personal".into(),
        name: "Maya Chen".into(),
        email: "maya.chen@example.com".into(),
        signing: SigningMode::Usual,
        signing_key: None,
        ssh_key: None,
        accounts: Vec::new(),
    }
}

fn use_identity(repo: &TempRepo, identity: IdentitySetup) -> Result<String, String> {
    run(repo, Action::UseIdentity { identity })
}

/// What the repository's own settings say for `key`, if anything.
fn local(repo: &TempRepo, key: &str) -> Option<String> {
    let output = std::process::Command::new("git")
        .args([
            "-C",
            &repo.path().to_string_lossy(),
            "config",
            "--local",
            "--get",
            key,
        ])
        .output()
        .unwrap();
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

fn account(host: &str, user: &str, login: &str) -> KnownAccount {
    KnownAccount {
        host: host.into(),
        user: user.into(),
        login: login.into(),
    }
}

#[test]
fn uses_an_identity_in_a_repository() {
    let mut repo = TempRepo::new("identity-use");
    repo.commit("a.txt", "a");
    let (dir, public, private) = ssh_key("use", "keys", "id_ed25519_acme");

    assert_eq!(
        use_identity(&repo, work(&public)).unwrap(),
        "Commits here are made as Work (maya@acme-studio.example)"
    );
    assert_eq!(local(&repo, "user.name").as_deref(), Some("Maya Chen"));
    assert_eq!(
        local(&repo, "user.email").as_deref(),
        Some("maya@acme-studio.example")
    );
    assert_eq!(local(&repo, "gpg.format").as_deref(), Some("ssh"));
    assert_eq!(
        local(&repo, "user.signingkey").as_deref(),
        Some(public.as_str())
    );
    assert_eq!(local(&repo, "commit.gpgsign").as_deref(), Some("true"));
    assert_eq!(
        local(&repo, "core.sshCommand"),
        Some(format!("ssh -i '{private}' -o IdentitiesOnly=yes"))
    );
    let here = repo_identity(repo.path()).unwrap();
    assert_eq!(
        (
            here.name.as_deref(),
            here.email.as_deref(),
            here.ssh_key.as_deref()
        ),
        (
            Some("Maya Chen"),
            Some("maya@acme-studio.example"),
            Some(private.as_str())
        )
    );
    assert_eq!(
        signing_settings(repo.path()).unwrap().mode,
        SigningMode::Ssh
    );

    // Another identity takes over all of it: nothing of the first one's is left behind.
    assert_eq!(
        use_identity(&repo, personal()).unwrap(),
        "Commits here are made as Personal (maya.chen@example.com)"
    );
    assert_eq!(
        local(&repo, "user.email").as_deref(),
        Some("maya.chen@example.com")
    );
    for key in [
        "gpg.format",
        "user.signingkey",
        "commit.gpgsign",
        "core.sshCommand",
    ] {
        assert_eq!(local(&repo, key), None, "{key}");
    }
    let here = repo_identity(repo.path()).unwrap();
    assert_eq!(
        (here.email.as_deref(), here.ssh_key),
        (Some("maya.chen@example.com"), None)
    );
    assert_eq!(
        signing_settings(repo.path()).unwrap().mode,
        SigningMode::Usual
    );

    // The app's commits are made as it.
    std::fs::write(repo.path().join("b.txt"), "b").unwrap();
    repo.git(&["add", "b.txt"]);
    run(
        &repo,
        Action::Commit {
            message: "As my own self".into(),
            amend: false,
            no_verify: false,
        },
    )
    .unwrap();
    assert_eq!(
        repo.git(&["log", "-1", "--format=%cn <%ce>"]),
        "Maya Chen <maya.chen@example.com>"
    );
    // Unless this computer's environment names an author for every commit.
    if std::env::var_os("GIT_AUTHOR_EMAIL").is_none() {
        assert_eq!(
            repo.git(&["log", "-1", "--format=%an <%ae>"]),
            "Maya Chen <maya.chen@example.com>"
        );
    }

    // Using the same one again changes nothing.
    use_identity(&repo, personal()).unwrap();
    assert_eq!(
        local(&repo, "user.email").as_deref(),
        Some("maya.chen@example.com")
    );
    let _ = std::fs::remove_dir_all(dir.parent().unwrap());
}

#[test]
fn never_signs_where_an_identity_says_not_to() {
    let repo = TempRepo::new("identity-unsigned");
    let identity = IdentitySetup {
        signing: SigningMode::Off,
        ..personal()
    };
    use_identity(&repo, identity).unwrap();
    assert_eq!(local(&repo, "commit.gpgsign").as_deref(), Some("false"));
    assert_eq!(
        signing_settings(repo.path()).unwrap().mode,
        SigningMode::Off
    );

    // A GPG key by its id, or GPG's key for the email when there's none.
    let gpg = IdentitySetup {
        signing: SigningMode::Gpg,
        signing_key: Some("3AA5C34371567BD2".into()),
        ..personal()
    };
    use_identity(&repo, gpg.clone()).unwrap();
    assert_eq!(
        (
            local(&repo, "gpg.format"),
            local(&repo, "user.signingkey"),
            local(&repo, "commit.gpgsign")
        ),
        (
            Some("openpgp".into()),
            Some("3AA5C34371567BD2".into()),
            Some("true".into())
        )
    );
    use_identity(
        &repo,
        IdentitySetup {
            signing_key: None,
            ..gpg
        },
    )
    .unwrap();
    assert_eq!(local(&repo, "user.signingkey"), None);
}

#[test]
fn changes_nothing_when_part_of_an_identity_cant_be_used() {
    let repo = TempRepo::new("identity-refused");
    use_identity(&repo, personal()).unwrap();
    let (dir, public, _) = ssh_key("refused", "keys", "id_ed25519_acme");
    let gone = dir.join("id_gone.pub").to_string_lossy().into_owned();

    let refused = [
        (
            IdentitySetup {
                ssh_key: Some(gone.clone()),
                signing: SigningMode::Usual,
                signing_key: None,
                ..work(&public)
            },
            "There's no SSH key",
        ),
        (
            IdentitySetup {
                signing_key: Some(gone.clone()),
                ..work(&public)
            },
            "There's no SSH key",
        ),
        (
            IdentitySetup {
                signing_key: None,
                ..work(&public)
            },
            "Choose the SSH key to sign with",
        ),
        (
            IdentitySetup {
                ssh_key: Some(public.trim_end_matches(".pub").into()),
                ..work(&public)
            },
            "public key's file (.pub)",
        ),
        (
            IdentitySetup {
                email: "not an address".into(),
                ..work(&public)
            },
            "doesn't look like an email address",
        ),
        (
            IdentitySetup {
                email: "  ".into(),
                ..work(&public)
            },
            "Give the identity Work a name and an email first",
        ),
        (
            IdentitySetup {
                name: String::new(),
                ..work(&public)
            },
            "Give the identity Work a name and an email first",
        ),
    ];
    for (identity, said) in refused {
        let error = use_identity(&repo, identity.clone()).unwrap_err();
        assert!(error.contains(said), "{identity:?}: {error}");
        // Still the identity from before, all of it.
        assert_eq!(
            local(&repo, "user.email").as_deref(),
            Some("maya.chen@example.com"),
            "{identity:?}"
        );
        assert_eq!(local(&repo, "gpg.format"), None, "{identity:?}");
        assert_eq!(local(&repo, "core.sshCommand"), None, "{identity:?}");
    }
    let _ = std::fs::remove_dir_all(dir.parent().unwrap());
}

/// The name and email git commits with, from every level of its settings: a file the
/// repository's settings include by folder (as `includeIf` does) counts.
#[test]
fn reads_the_identity_git_commits_with() {
    let repo = TempRepo::new("identity-included");
    let included = repo.path().parent().unwrap().join(format!(
        "tributary-test-{}-identity-included.inc",
        std::process::id()
    ));
    std::fs::write(
        &included,
        "[user]\n\tname = Maya Chen\n\temail = maya@acme-studio.example\n",
    )
    .unwrap();
    // By the folder's name, which matches however the temporary folder is reached.
    let folder = repo
        .path()
        .file_name()
        .unwrap()
        .to_string_lossy()
        .into_owned();
    repo.git(&[
        "config",
        &format!("includeIf.gitdir:**/{folder}/.path"),
        &included.to_string_lossy().replace('\\', "/"),
    ]);
    let here = repo_identity(repo.path()).unwrap();
    assert_eq!(
        (
            here.local_email.as_deref(),
            here.email.as_deref(),
            here.name.as_deref()
        ),
        (None, Some("maya@acme-studio.example"), Some("Maya Chen"))
    );
    let _ = std::fs::remove_file(&included);
}

/// Settings that aren't set are normal: reading them on every return to the window mustn't
/// fill the activity log, or Diagnostics, with commands that failed.
#[test]
fn reading_who_you_are_isnt_logged() {
    let repo = TempRepo::new("identity-unlogged");
    repo_identity(repo.path()).unwrap();
    signing_settings(repo.path()).unwrap();
    let folder = repo.path().display().to_string();
    let read: Vec<_> = tributary_lib::git::activity()
        .into_iter()
        .filter(|entry| entry.folder == folder && entry.args.iter().any(|arg| arg == "--get"))
        .collect();
    assert!(read.is_empty(), "{read:?}");
}
