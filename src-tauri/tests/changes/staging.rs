//! Staging changes nothing but the uncommitted changes, which is why only they are read again
//! after it.

use tributary_lib::actions::{Action, LineMode, MergeMode};
use tributary_lib::repo;

use crate::common::{TempRepo, run, with_identity};

#[path = "staging/conflicts.rs"]
mod conflicts;

/// All of the repository as the app shows it: its uncommitted changes, and the rest.
fn loaded(repo: &TempRepo) -> (serde_json::Value, serde_json::Value) {
    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    let mut all = serde_json::to_value(snapshot).unwrap();
    let changes = all["worktree"].take();
    // The changes' row in the history has the time it was loaded.
    for row in all["commits"].as_array_mut().unwrap() {
        if row["kind"] == "worktree" {
            row["time"].take();
            row["commitTime"].take();
        }
    }
    (changes, all)
}

/// After each of `actions`, the uncommitted changes read on their own are the ones a load of
/// everything finds, and nothing else in it is different.
fn changes_only(repo: &TempRepo, actions: Vec<Action>) {
    let (_, before) = loaded(repo);
    for action in actions {
        assert!(action.info().changes_only, "{action:?}");
        let what = format!("{action:?}");
        run(repo, action).unwrap();
        let alone = serde_json::to_value(repo::uncommitted_changes(repo.path()).unwrap()).unwrap();
        let (changes, rest) = loaded(repo);
        assert_eq!(alone, changes, "{what}");
        assert_eq!(rest, before, "{what}");
    }
}

#[test]
fn staging_changes_only_the_uncommitted_changes() {
    let mut repo = TempRepo::new("staging-only");
    repo.commit("a.txt", "one\ntwo\nthree\n");
    repo.commit("b.txt", "one\n");
    repo.git(&["tag", "v1"]);
    assert!(repo::uncommitted_changes(repo.path()).unwrap().is_none());

    std::fs::write(repo.path().join(".gitignore"), "*.log\n").unwrap();
    std::fs::write(repo.path().join("build.log"), "built\n").unwrap();
    std::fs::write(repo.path().join("a.txt"), "ONE\ntwo\nTHREE\n").unwrap();
    std::fs::write(repo.path().join("new.txt"), "new\n").unwrap();
    std::fs::remove_file(repo.path().join("b.txt")).unwrap();
    let paths = |path: &str| vec![path.to_owned()];
    let lines = |mode, line| Action::ApplyLines {
        file: "a.txt".into(),
        mode,
        added: vec![line],
        removed: vec![line],
    };
    changes_only(
        &repo,
        vec![
            Action::Stage {
                paths: paths("new.txt"),
            },
            Action::Stage {
                paths: paths("b.txt"),
            },
            lines(LineMode::Stage, 1),
            lines(LineMode::Unstage, 1),
            lines(LineMode::Discard, 3),
            Action::StageIgnored {
                paths: paths("build.log"),
            },
            Action::StageAll,
            Action::Unstage {
                paths: paths("a.txt"),
            },
        ],
    );
}

#[test]
fn staging_during_a_merge_keeps_the_merge() {
    let mut repo = TempRepo::new("staging-merge");
    with_identity(&repo);
    repo.commit("a.txt", "one\n");
    repo.git(&["switch", "--quiet", "--create", "theirs"]);
    repo.commit("a.txt", "theirs\n");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("a.txt", "ours\n");
    let merge = Action::Merge {
        target: "theirs".into(),
        mode: MergeMode::Default,
    };
    assert!(run(&repo, merge).is_err());
    std::fs::write(repo.path().join("b.txt"), "new\n").unwrap();
    let (_, before) = loaded(&repo);
    assert!(!before["operation"].is_null(), "no merge under way");
    changes_only(
        &repo,
        vec![Action::Stage {
            paths: vec!["b.txt".into()],
        }],
    );
}

#[test]
fn reads_changes_only_of_a_repository() {
    let folder = std::env::temp_dir().join(format!("tributary-no-repo-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    assert!(repo::uncommitted_changes(&folder).is_err());
    std::fs::remove_dir(&folder).unwrap();
    // One without a working tree has none.
    let bare = TempRepo::bare("staging-bare");
    assert!(repo::uncommitted_changes(bare.path()).unwrap().is_none());
}
