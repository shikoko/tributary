//! Uncommitted changes: staging, committing, stashing, discarding and ignoring.

mod common;

use common::{TempRepo, outcome, read, run, stash_count, with_identity};
use tributary_lib::actions::{self, Action};

#[path = "changes/discarding.rs"]
mod discarding;
#[path = "changes/staging.rs"]
mod staging;
#[path = "changes/stashing.rs"]
mod stashing;

#[test]
fn stages_unstages_commits_and_undoes() {
    let mut repo = TempRepo::new("commit");
    with_identity(&repo);
    let first = repo.commit("a.txt", "first");
    std::fs::write(repo.path().join("a.txt"), "changed").unwrap();
    std::fs::write(repo.path().join("b.txt"), "new").unwrap();
    let staged = |repo: &TempRepo| repo.git(&["diff", "--cached", "--name-only"]);

    run(
        &repo,
        Action::Stage {
            paths: vec!["a.txt".into()],
        },
    )
    .unwrap();
    assert_eq!(staged(&repo), "a.txt");
    run(
        &repo,
        Action::Unstage {
            paths: vec!["a.txt".into()],
        },
    )
    .unwrap();
    assert_eq!(staged(&repo), "");
    run(&repo, Action::StageAll).unwrap();
    assert_eq!(staged(&repo), "a.txt\nb.txt");
    run(&repo, Action::UnstageAll).unwrap();
    assert_eq!(staged(&repo), "");
    assert!(run(&repo, Action::Stage { paths: vec![] }).is_err());

    run(&repo, Action::StageAll).unwrap();
    assert!(
        run(
            &repo,
            Action::Commit {
                message: "  ".into(),
                amend: false,
                no_verify: false,
            }
        )
        .is_err()
    );
    let message = run(
        &repo,
        Action::Commit {
            message: "Second\n\nWith a body.".into(),
            amend: false,
            no_verify: false,
        },
    )
    .unwrap();
    assert!(
        message.starts_with("Committed ") && message.ends_with(": Second"),
        "{message}"
    );
    assert_eq!(
        repo.git(&["log", "-1", "--format=%s|%b"]),
        "Second|With a body."
    );

    let message = run(
        &repo,
        Action::Commit {
            message: "Second, amended".into(),
            amend: true,
            no_verify: false,
        },
    )
    .unwrap();
    assert!(message.starts_with("Amended "), "{message}");
    assert_eq!(repo.git(&["rev-list", "--count", "HEAD"]), "2");
    assert_eq!(repo.git(&["log", "-1", "--format=%s"]), "Second, amended");

    // Undo: the commit goes away, its changes stay staged.
    run(&repo, Action::ResetSoft { id: first.clone() }).unwrap();
    assert_eq!(repo.git(&["rev-parse", "HEAD"]), first);
    assert_eq!(staged(&repo), "a.txt\nb.txt");
}

#[test]
fn amending_keeps_a_backup_of_where_the_branch_was() {
    let mut repo = TempRepo::new("amend-backup");
    with_identity(&repo);
    repo.commit("a.txt", "First");
    let second = repo.commit("b.txt", "Second");
    std::fs::write(repo.path().join("b.txt"), "Second, fixed").unwrap();
    repo.git(&["add", "b.txt"]);
    let message = run(
        &repo,
        Action::Commit {
            message: "Second, amended".into(),
            amend: true,
            no_verify: false,
        },
    )
    .unwrap();
    assert!(message.starts_with("Amended "), "{message}");
    assert_ne!(repo.git(&["rev-parse", "HEAD"]), second);
    let backups = actions::backups(repo.path()).unwrap();
    assert_eq!(backups.len(), 1, "{backups:?}");
    assert_eq!(backups[0].name, "main");
    assert_eq!(
        backups[0].id, second,
        "the backup isn't the commit it replaced"
    );
    assert_eq!(backups[0].summary, "Second");

    // A new commit isn't a rewrite: no backup.
    repo.commit("c.txt", "Third");
    std::fs::write(repo.path().join("d.txt"), "Fourth").unwrap();
    repo.git(&["add", "d.txt"]);
    run(
        &repo,
        Action::Commit {
            message: "Fourth".into(),
            amend: false,
            no_verify: false,
        },
    )
    .unwrap();
    assert_eq!(actions::backups(repo.path()).unwrap().len(), 1);

    // Without a branch checked out, the amend still works, with nothing to back up.
    repo.git(&["checkout", "--quiet", "--detach"]);
    run(
        &repo,
        Action::Commit {
            message: "Fourth, amended".into(),
            amend: true,
            no_verify: false,
        },
    )
    .unwrap();
    assert_eq!(repo.git(&["log", "-1", "--format=%s"]), "Fourth, amended");
    assert_eq!(actions::backups(repo.path()).unwrap().len(), 1);
}

#[test]
fn says_which_remote_branch_already_has_a_commit() {
    let origin = TempRepo::bare("pushed-to-origin");
    let mut repo = TempRepo::clone_of("pushed-to", &origin);
    let first = repo.commit("a.txt", "First");
    repo.git(&["push", "--quiet", "-u", "origin", "main"]);
    // origin/HEAD points at main too, and isn't a branch of its own.
    repo.git(&["remote", "set-head", "origin", "main"]);
    assert_eq!(
        actions::pushed_to(repo.path(), &first).unwrap().as_deref(),
        Some("origin/main")
    );

    // Not pushed yet: no remote branch has it, though its parent is pushed.
    let second = repo.commit("b.txt", "Second");
    assert_eq!(actions::pushed_to(repo.path(), &second).unwrap(), None);
    assert_eq!(
        actions::pushed_to(repo.path(), &first).unwrap().as_deref(),
        Some("origin/main")
    );

    // Pushed to another branch than the upstream: that one has it.
    repo.git(&["push", "--quiet", "origin", "HEAD:refs/heads/backup"]);
    assert_eq!(
        actions::pushed_to(repo.path(), &second).unwrap().as_deref(),
        Some("origin/backup")
    );

    // When the upstream has it too, the upstream is the one named, even after others by name.
    repo.git(&["push", "--quiet", "origin", "HEAD:refs/heads/a-copy"]);
    repo.git(&["push", "--quiet", "origin", "main"]);
    assert_eq!(
        actions::pushed_to(repo.path(), &second).unwrap().as_deref(),
        Some("origin/main")
    );

    // It takes a commit's whole id: anything else, a branch's name included, is refused.
    assert!(actions::pushed_to(repo.path(), "main").is_err());
    assert!(actions::pushed_to(repo.path(), &second[..7]).is_err());

    // A repository without remotes has nothing pushed.
    let mut alone = TempRepo::new("pushed-to-alone");
    let only = alone.commit("a.txt", "Only");
    assert_eq!(actions::pushed_to(alone.path(), &only).unwrap(), None);
}

#[test]
fn unstages_before_the_first_commit() {
    let repo = TempRepo::new("unborn");
    std::fs::write(repo.path().join("a.txt"), "new").unwrap();
    run(
        &repo,
        Action::Stage {
            paths: vec!["a.txt".into()],
        },
    )
    .unwrap();
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "a.txt");
    run(
        &repo,
        Action::Unstage {
            paths: vec!["a.txt".into()],
        },
    )
    .unwrap();
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "");
    run(&repo, Action::StageAll).unwrap();
    run(&repo, Action::UnstageAll).unwrap();
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "");
}

#[test]
fn sets_who_commits_are_made_as_in_one_repository() {
    use tributary_lib::actions::repo_identity;
    let mut repo = TempRepo::new("identity");
    repo.commit("a.txt", "a");
    // Nothing set for this repository yet (the usual identity is whatever this computer has).
    assert_eq!(repo_identity(repo.path()).unwrap().local_name, None);

    let set = Action::SetIdentity {
        name: "Maya Chen".into(),
        email: "maya@work.example.com".into(),
    };
    assert_eq!(
        run(&repo, set).unwrap(),
        "Commits here are made as Maya Chen <maya@work.example.com>"
    );
    let here = repo_identity(repo.path()).unwrap();
    assert_eq!(here.local_name.as_deref(), Some("Maya Chen"));
    assert_eq!(here.local_email.as_deref(), Some("maya@work.example.com"));
    repo.git(&["commit", "--quiet", "--allow-empty", "-m", "As Maya"]);

    // Half an identity, or a bad address, isn't taken.
    let half = Action::SetIdentity {
        name: "Maya".into(),
        email: String::new(),
    };
    assert!(run(&repo, half).is_err());
    let bad = Action::SetIdentity {
        name: "Maya".into(),
        email: "not an address".into(),
    };
    assert!(run(&repo, bad).is_err());

    // Both empty: back to the usual one (twice is fine).
    for _ in 0..2 {
        let reset = Action::SetIdentity {
            name: String::new(),
            email: String::new(),
        };
        run(&repo, reset).unwrap();
    }
    assert_eq!(repo_identity(repo.path()).unwrap().local_email, None);
}

#[test]
fn stages_and_unstages_thousands_of_files_at_once() {
    let mut repo = TempRepo::new("stage-many");
    repo.commit("a.txt", "a");
    std::fs::create_dir_all(repo.path().join("Content/Generated/Level01")).unwrap();
    let paths: Vec<String> = (0..3000)
        .map(|i| {
            format!("Content/Generated/Level01/Instance_{i:05}_LongerNameForTheCommandLine.txt")
        })
        .collect();
    for path in &paths {
        std::fs::write(repo.path().join(path), "x").unwrap();
    }
    // Over 200,000 characters of paths: more than one command line takes.
    assert_eq!(
        run(
            &repo,
            Action::Stage {
                paths: paths.clone()
            }
        )
        .unwrap(),
        "Staged 3,000 files"
    );
    assert_eq!(
        repo.git(&["diff", "--cached", "--name-only"])
            .lines()
            .count(),
        3000
    );
    run(&repo, Action::Unstage { paths }).unwrap();
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "");
}

#[test]
fn flags_new_file_names_windows_and_macos_cannot_have() {
    use tributary_lib::actions::Problem;
    let mut repo = TempRepo::new("file-names");
    with_identity(&repo);
    std::fs::create_dir_all(repo.path().join("Content/Maps")).unwrap();
    repo.commit("Content/Maps/Arena.umap", "arena");
    repo.commit("README.md", "readme");
    // Already committed: not news.
    std::fs::write(repo.path().join("README.md"), "changed").unwrap();
    std::fs::create_dir_all(repo.path().join("Content/maps")).unwrap();
    std::fs::write(repo.path().join("Content/maps/Tavern.umap"), "tavern").unwrap();
    std::fs::write(repo.path().join("readme.md"), "another").unwrap();
    std::fs::write(repo.path().join("aux.txt"), "aux").unwrap();
    std::fs::write(repo.path().join("Content/Maps/Fine.umap"), "fine").unwrap();
    // Where capitals don't matter, Tavern.umap went into Content/Maps, and git lists it
    // there, so name the file as it would be on Linux. (There, git lists the new folder.)
    let tavern = if common::ignores_case(repo.path()) {
        "Content/maps/Tavern.umap"
    } else {
        "Content/maps/"
    };

    let changed: Vec<String> = [
        "README.md",
        tavern,
        "readme.md",
        "aux.txt",
        "Content/Maps/Fine.umap",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    let checks =
        tributary_lib::actions::file_checks(repo.path(), &changed, &[], 1_000_000).unwrap();
    let found: Vec<(&str, Problem, &str)> = checks
        .names
        .iter()
        .map(|n| (n.path.as_str(), n.problem, n.detail.as_str()))
        .collect();
    assert_eq!(
        found,
        vec![
            (
                "Content/maps/Tavern.umap",
                Problem::CaseClash,
                "Content/Maps"
            ),
            ("aux.txt", Problem::Reserved, "aux.txt"),
            ("readme.md", Problem::CaseClash, "README.md"),
        ]
    );
}

#[cfg(unix)]
#[test]
fn says_when_a_hook_stops_a_commit_and_commits_without_it() {
    use common::failure;
    use tributary_lib::error::{ErrorKind, Stopped};

    use std::os::unix::fs::PermissionsExt;
    let mut repo = TempRepo::new("hooks");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    let hook = repo.path().join(".git/hooks/pre-commit");
    std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
    std::fs::write(
        &hook,
        "#!/bin/sh\necho 'lint: 2 problems in a.txt'\nexit 1\n",
    )
    .unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::fs::write(repo.path().join("a.txt"), "changed").unwrap();
    repo.git(&["add", "a.txt"]);

    let commit = |no_verify| Action::Commit {
        message: "Change a".into(),
        amend: false,
        no_verify,
    };
    let (error, kind) = failure(&repo, commit(false));
    assert!(
        error.starts_with("The pre-commit hook stopped the commit."),
        "{error}"
    );
    let Some(ErrorKind::HookFailed {
        hook,
        stopped,
        output,
    }) = kind
    else {
        panic!("{kind:?}");
    };
    assert_eq!((hook.as_str(), stopped), ("pre-commit", Stopped::Commit));
    assert!(output.contains("lint: 2 problems in a.txt"), "{output}");
    let message = run(&repo, commit(true)).unwrap();
    assert!(message.starts_with("Committed "), "{message}");
}
