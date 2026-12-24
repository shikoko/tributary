//! What a rebase changed, stacked branches, and release notes between tags.

use super::*;

#[test]
fn shows_what_a_rebase_changed() {
    use tributary_lib::actions::PairStatus;
    let mut repo = TempRepo::new("range-diff");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("door.txt", "creak");
    std::fs::write(
        repo.path().join("hinge.txt"),
        "top hinge\nmiddle hinge\nbottom hinge\noil\n",
    )
    .unwrap();
    repo.git(&["add", "hinge.txt"]);
    repo.git(&["commit", "--quiet", "-m", "oil"]);
    let old = head(&repo);
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("b.txt", "main moves on");
    repo.git(&["switch", "--quiet", "feature"]);
    repo.git(&["rebase", "--quiet", "main"]);
    // Reword nothing, but change the last commit's content.
    std::fs::write(
        repo.path().join("hinge.txt"),
        "top hinge\nmiddle hinge\nbottom hinge\nmore oil\n",
    )
    .unwrap();
    repo.git(&["commit", "--quiet", "--all", "--amend", "--no-edit"]);

    let versions = actions::branch_versions(repo.path(), "feature").unwrap();
    assert!(versions[0].rewritten, "{versions:?}");
    assert!(versions.iter().any(|version| version.id == old));

    let diff = actions::range_diff(repo.path(), &old, "feature", Some("main"), None).unwrap();
    let statuses: Vec<PairStatus> = diff.pairs.iter().map(|pair| pair.status).collect();
    assert_eq!(
        statuses,
        vec![PairStatus::Same, PairStatus::Changed],
        "{diff:?}"
    );
    assert_eq!(diff.pairs[1].summary, "oil");
    assert!(
        diff.pairs[1]
            .changes
            .iter()
            .any(|line| line.contains("more oil"))
    );
    // main's own new commit isn't part of it; without a base, main is found by itself.
    let found = actions::range_diff(repo.path(), &old, "feature", None, Some("feature")).unwrap();
    assert_eq!(found.base.as_deref(), Some("main"));
    assert_eq!(found.pairs.len(), 2);
}

#[test]
fn moves_stacked_branches_along_and_restacks() {
    use tributary_lib::actions::{RebaseStep, StepAction};
    let mut repo = TempRepo::new("stacks");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feat/api"]);
    repo.commit("api.txt", "api one");
    repo.commit("api2.txt", "api two");
    repo.git(&["switch", "--quiet", "--create", "feat/menu"]);
    repo.commit("menu.txt", "menu");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("main.txt", "main moves on");

    let stacks = actions::branch_stacks(repo.path()).unwrap();
    assert_eq!(stacks.len(), 1, "{stacks:?}");
    assert_eq!(
        (
            stacks[0].branch.as_str(),
            stacks[0].on.as_str(),
            stacks[0].moved
        ),
        ("feat/menu", "feat/api", false)
    );

    // Rebasing the top of the stack onto main moves feat/api along.
    repo.git(&["switch", "--quiet", "feat/menu"]);
    let message = run(
        &repo,
        Action::Rebase {
            onto: "main".into(),
        },
    )
    .unwrap();
    assert!(message.contains("moved feat/api along"), "{message}");
    assert_eq!(
        repo.git(&["rev-parse", "feat/api"]),
        repo.git(&["rev-parse", "feat/menu~1"])
    );
    assert!(
        repo.git(&["merge-base", "--is-ancestor", "main", "feat/api"])
            .is_empty()
    );

    // Rewording a commit below feat/api, from the top, moves it too.
    let first = repo.git(&["rev-parse", "feat/api~1"]);
    let second = repo.git(&["rev-parse", "feat/api"]);
    let menu = repo.git(&["rev-parse", "feat/menu"]);
    let steps = vec![
        RebaseStep {
            id: first,
            action: StepAction::Reword,
            message: Some("API, the first part".into()),
        },
        RebaseStep {
            id: second,
            action: StepAction::Pick,
            message: None,
        },
        RebaseStep {
            id: menu,
            action: StepAction::Pick,
            message: None,
        },
    ];
    let onto = repo.git(&["rev-parse", "main"]);
    run(&repo, Action::InteractiveRebase { onto, steps }).unwrap();
    assert_eq!(
        repo.git(&["log", "-1", "--format=%s", "feat/api~1"]),
        "API, the first part"
    );
    assert_eq!(
        repo.git(&["rev-parse", "feat/api"]),
        repo.git(&["rev-parse", "feat/menu~1"])
    );

    // feat/api amended on its own: feat/menu is built on its old version, and moves onto the new.
    repo.git(&["switch", "--quiet", "feat/api"]);
    std::fs::write(repo.path().join("api2.txt"), "api two, better").unwrap();
    repo.git(&["commit", "--quiet", "--all", "--amend", "--no-edit"]);
    let stacks = actions::branch_stacks(repo.path()).unwrap();
    let menu = stacks
        .iter()
        .find(|s| s.branch == "feat/menu")
        .expect("feat/menu is stacked");
    assert!(menu.moved, "{stacks:?}");
    let old = menu.old.clone().unwrap();
    repo.git(&["switch", "--quiet", "feat/menu"]);
    let message = run(
        &repo,
        Action::Restack {
            onto: "feat/api".into(),
            old,
        },
    )
    .unwrap();
    assert!(
        message.starts_with("Moved feat/menu onto the new feat/api"),
        "{message}"
    );
    assert_eq!(
        repo.git(&["rev-parse", "feat/api"]),
        repo.git(&["rev-parse", "feat/menu~1"])
    );
    assert_eq!(read(&repo, "api2.txt"), "api two, better");
}

#[test]
fn writes_release_notes_between_tags() {
    let mut repo = TempRepo::new("release-notes");
    with_identity(&repo);
    repo.commit("a.txt", "First version");
    repo.git(&["tag", "v0.1.0"]);
    repo.git(&["switch", "--quiet", "--create", "feature/sync"]);
    repo.commit("sync.txt", "Sync notes");
    repo.commit("sync2.txt", "Sync faster");
    repo.git(&["switch", "--quiet", "main"]);
    repo.git(&[
        "merge",
        "--quiet",
        "--no-ff",
        "-m",
        "Merge pull request #18 from studio/feature/sync\n\nSync notes between devices",
        "feature/sync",
    ]);
    repo.commit("b.txt", "Pad the stool's seat (#21)");
    repo.commit("c.txt", "Fix the counter");
    repo.git(&["tag", "v0.2.0"]);

    let notes = actions::release_notes(repo.path(), "v0.2.0", None).unwrap();
    assert_eq!(notes.from.as_deref(), Some("v0.1.0"));
    assert_eq!(notes.earlier, vec!["v0.1.0".to_owned()]);
    let titles: Vec<(&str, Option<&str>)> = notes
        .items
        .iter()
        .map(|i| (i.title.as_str(), i.number.as_deref()))
        .collect();
    assert_eq!(
        titles,
        vec![
            ("Fix the counter", None),
            ("Pad the stool's seat", Some("#21")),
            ("Sync notes between devices", Some("#18"))
        ]
    );
    assert_eq!(notes.commits, 5);
    assert_eq!(notes.contributors.len(), 1);
    // From the very start, without an earlier tag.
    let all = actions::release_notes(repo.path(), "v0.1.0", None).unwrap();
    assert_eq!((all.from, all.items.len()), (None, 1));
}
