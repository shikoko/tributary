//! Cloning and creating repositories, smaller clones, and the git commands it logs.

use super::*;

#[test]
fn clones_and_creates_repositories() {
    let _turn = remote_turn();
    let mut source = TempRepo::new("clone-source");
    source.commit("a.txt", "First");
    let parent = TempRepo::empty("clone-parent");

    let cloned = actions::clone_repository(
        source.url(),
        parent.path(),
        "copy",
        &CloneOptions::default(),
        &|_| {},
    )
    .unwrap();
    assert_eq!(cloned, parent.path().join("copy"));
    let snapshot = repo::load(&cloned, 100, false).unwrap();
    assert_eq!(snapshot.commits.len(), 1);
    assert_eq!(snapshot.remotes, vec!["origin"]);

    let again = actions::clone_repository(
        source.url(),
        parent.path(),
        "copy",
        &CloneOptions::default(),
        &|_| {},
    );
    assert!(again.unwrap_err().to_string().contains("already exists"));
    let missing = actions::clone_repository(
        "/no/such/repo.git",
        parent.path(),
        "broken",
        &CloneOptions::default(),
        &|_| {},
    );
    assert!(missing.is_err());
    assert!(
        !parent.path().join("broken").exists(),
        "a failed clone leaves nothing behind"
    );
    for name in ["", "a/b", ".."] {
        assert!(
            actions::clone_repository(
                source.url(),
                parent.path(),
                name,
                &CloneOptions::default(),
                &|_| {}
            )
            .is_err()
        );
    }
    assert!(
        actions::clone_repository(
            "--upload-pack=x",
            parent.path(),
            "x",
            &CloneOptions::default(),
            &|_| {}
        )
        .is_err()
    );

    let fresh = parent.path().join("fresh");
    std::fs::create_dir(&fresh).unwrap();
    actions::init_repository(&fresh).unwrap();
    assert!(fresh.join(".git").is_dir());
    assert!(repo::load(&fresh, 100, true).unwrap().commits.is_empty());
    assert!(
        actions::init_repository(&fresh)
            .unwrap_err()
            .to_string()
            .contains("already")
    );
}

#[test]
fn logs_the_git_commands_it_runs() {
    let mut repo = TempRepo::new("activity");
    with_identity(&repo);
    repo.commit("a.txt", "First");
    std::fs::write(repo.path().join("b.txt"), "b").unwrap();
    run(&repo, Action::StageAll).unwrap();
    assert!(
        run(
            &repo,
            Action::CheckoutBranch {
                name: "nope".into()
            }
        )
        .is_err()
    );

    let folder = repo.path().display().to_string();
    let mine: Vec<_> = git::activity()
        .into_iter()
        .filter(|entry| entry.folder == folder)
        .collect();
    assert_eq!(
        mine.len(),
        1,
        "the failed checkout never reached git: {mine:?}"
    );
    assert_eq!(mine[0].args, vec!["add", "--all"]);
    assert!(mine[0].success);
    assert!(!mine[0].background);
}

#[test]
fn clones_only_recent_history_or_some_folders() {
    let _turn = remote_turn();
    let mut source = TempRepo::new("partial-source");
    std::fs::create_dir_all(source.path().join("art")).unwrap();
    std::fs::create_dir_all(source.path().join("code")).unwrap();
    source.commit("art/hero.txt", "Draw the hero");
    source.commit("code/main.txt", "Write the main loop");
    source.commit("readme.txt", "Explain it all");
    // Shallow and partial clones need a URL: a plain path makes a local copy instead.
    let url = format!("file://{}", source.url());
    let parent = TempRepo::empty("partial-parent");

    let recent = CloneOptions {
        depth: Some(1),
        ..CloneOptions::default()
    };
    let shallow =
        actions::clone_repository(&url, parent.path(), "recent", &recent, &|_| {}).unwrap();
    let snapshot = repo::load(&shallow, 100, true).unwrap();
    assert_eq!(snapshot.commits.len(), 1, "only the latest commit");
    assert!(shallow.join("art/hero.txt").exists());

    let some = CloneOptions {
        folders: vec!["code/".into(), " code ".into()],
        ..CloneOptions::default()
    };
    let sparse = actions::clone_repository(&url, parent.path(), "code", &some, &|_| {}).unwrap();
    assert!(sparse.join("code/main.txt").exists());
    assert!(
        sparse.join("readme.txt").exists(),
        "files at the top come along"
    );
    assert!(
        !sparse.join("art/hero.txt").exists(),
        "other folders stay out"
    );
    assert_eq!(repo::load(&sparse, 100, true).unwrap().commits.len(), 3);

    let outside = CloneOptions {
        folders: vec!["../elsewhere".into()],
        ..CloneOptions::default()
    };
    assert!(actions::clone_repository(&url, parent.path(), "bad", &outside, &|_| {}).is_err());
    let nothing = CloneOptions {
        depth: Some(0),
        ..CloneOptions::default()
    };
    assert!(actions::clone_repository(&url, parent.path(), "none", &nothing, &|_| {}).is_err());
    assert!(!parent.path().join("bad").exists() && !parent.path().join("none").exists());
}
