//! Discarding files and everything, and putting them back; ignoring files and stopping.

use super::*;

#[test]
fn discards_files_and_puts_them_back() {
    let mut repo = TempRepo::new("discard");
    with_identity(&repo);
    repo.commit("a.txt", "original");
    repo.commit("keep.txt", "keep");
    std::fs::write(repo.path().join("a.txt"), "edited").unwrap();
    std::fs::write(repo.path().join("keep.txt"), "also edited").unwrap();
    std::fs::write(repo.path().join("new.log"), "new").unwrap();

    let discarded = outcome(
        &repo,
        Action::DiscardFiles {
            paths: vec!["a.txt".into(), "new.log".into()],
        },
    );
    assert_eq!(discarded.message, "Discarded the changes to 2 files");
    assert_eq!(read(&repo, "a.txt"), "original");
    assert!(!repo.path().join("new.log").exists());
    // Other changes stay, and the stash list isn't touched.
    assert_eq!(read(&repo, "keep.txt"), "also edited");
    assert_eq!(stash_count(&repo), 0);

    let reference = discarded.backup.expect("kept for undo");
    assert!(reference.starts_with("refs/tributary/discarded/"));
    assert_eq!(
        run(
            &repo,
            Action::RestoreDiscarded {
                reference: reference.clone()
            }
        )
        .unwrap(),
        "Put the discarded changes back"
    );
    assert_eq!(read(&repo, "a.txt"), "edited");
    assert_eq!(read(&repo, "new.log"), "new");
    assert!(run(&repo, Action::RestoreDiscarded { reference }).is_err());
    assert!(
        run(
            &repo,
            Action::DiscardFiles {
                paths: vec!["unchanged.txt".into()]
            }
        )
        .is_err()
    );
}

/// Hundreds of files, more than fit on one command line on Windows, among others that stay.
#[test]
fn discards_hundreds_of_files_and_puts_them_all_back() {
    let mut repo = TempRepo::new("discard-hundreds");
    with_identity(&repo);
    let folder = "Content/__ExternalActors__/Maps/TheForgottenHarbour/0/AB";
    std::fs::create_dir_all(repo.path().join(folder)).unwrap();
    let path = |n: usize| format!("{folder}/ACTOR{n:040}.uasset");
    for n in 0..400 {
        std::fs::write(repo.path().join(path(n)), "original").unwrap();
    }
    repo.git(&["add", "-A"]);
    repo.commit("keep.txt", "keep");
    // The last hundred are new, and some are staged.
    for n in 0..500 {
        std::fs::write(repo.path().join(path(n)), format!("edited {n}")).unwrap();
    }
    repo.git(&["add", "--", &path(0), &path(450)]);
    std::fs::write(repo.path().join("keep.txt"), "also edited").unwrap();
    let paths: Vec<String> = (0..500).map(path).collect();
    assert!(paths.iter().map(String::len).sum::<usize>() > 32_000);

    let discarded = outcome(
        &repo,
        Action::DiscardFiles {
            paths: paths.clone(),
        },
    );
    assert_eq!(discarded.message, "Discarded the changes to 500 files");
    assert!((0..400).all(|n| read(&repo, &path(n)) == "original"));
    assert!((400..500).all(|n| !repo.path().join(path(n)).exists()));
    assert_eq!(read(&repo, "keep.txt"), "also edited");
    assert_eq!(stash_count(&repo), 0);

    let reference = discarded.backup.expect("kept for undo");
    run(
        &repo,
        Action::RestoreDiscarded {
            reference: reference.clone(),
        },
    )
    .unwrap();
    assert!((0..500).all(|n| read(&repo, &path(n)) == format!("edited {n}")));
    assert_eq!(read(&repo, "keep.txt"), "also edited");
    // Nothing is left behind of any batch.
    assert_eq!(repo.git(&["for-each-ref", "refs/tributary/discarded/"]), "");
    assert!(run(&repo, Action::RestoreDiscarded { reference }).is_err());
}

#[test]
fn discards_everything_and_puts_it_back() {
    let mut repo = TempRepo::new("discard-all");
    with_identity(&repo);
    repo.commit(".gitignore", "*.tmp\n");
    repo.commit("a.txt", "original");
    std::fs::write(repo.path().join("a.txt"), "edited").unwrap();
    std::fs::write(repo.path().join("staged.txt"), "staged").unwrap();
    repo.git(&["add", "staged.txt"]);
    std::fs::write(repo.path().join("new.log"), "new").unwrap();
    std::fs::create_dir_all(repo.path().join("Art/Props")).unwrap();
    std::fs::write(repo.path().join("Art/Props/crate.uasset"), "art").unwrap();
    std::fs::write(repo.path().join("cache.tmp"), "ignored").unwrap();

    let discarded = outcome(&repo, Action::DiscardAll);
    assert_eq!(discarded.message, "Discarded all uncommitted changes");
    assert_eq!(read(&repo, "a.txt"), "original");
    // New files go, staged or not, folders and all; ignored ones stay.
    assert!(!repo.path().join("staged.txt").exists());
    assert!(!repo.path().join("new.log").exists());
    assert!(!repo.path().join("Art").exists());
    assert_eq!(read(&repo, "cache.tmp"), "ignored");
    assert_eq!(
        repo.git(&["status", "--porcelain", "--untracked-files=all"]),
        ""
    );
    assert_eq!(stash_count(&repo), 0);

    let reference = discarded.backup.expect("kept for undo");
    run(&repo, Action::RestoreDiscarded { reference }).unwrap();
    assert_eq!(read(&repo, "a.txt"), "edited");
    assert_eq!(read(&repo, "new.log"), "new");
    assert_eq!(read(&repo, "Art/Props/crate.uasset"), "art");
    // Staged again, as it was.
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "staged.txt");

    run(&repo, Action::DiscardAll).unwrap();
    assert!(run(&repo, Action::DiscardAll).is_err());
}

#[test]
fn ignores_files_and_stops_ignoring_them() {
    let mut repo = TempRepo::new("ignore");
    repo.commit("a.txt", "First");
    std::fs::write(repo.path().join("debug.log"), "noise").unwrap();
    std::fs::create_dir_all(repo.path().join("Saved")).unwrap();
    std::fs::write(repo.path().join("Saved/autosave.uasset"), "noise").unwrap();
    let untracked = |repo: &TempRepo| repo.git(&["status", "--porcelain", "--untracked-files=all"]);
    assert!(untracked(&repo).contains("debug.log"));

    run(
        &repo,
        Action::IgnorePaths {
            patterns: vec!["*.log".into(), "Saved/".into()],
        },
    )
    .unwrap();
    assert_eq!(read(&repo, ".gitignore"), "*.log\nSaved/\n");
    assert_eq!(untracked(&repo), "?? .gitignore");
    // Already there: not added twice.
    run(
        &repo,
        Action::IgnorePaths {
            patterns: vec!["*.log".into()],
        },
    )
    .unwrap();
    assert_eq!(read(&repo, ".gitignore"), "*.log\nSaved/\n");

    run(
        &repo,
        Action::UnignorePaths {
            patterns: vec!["*.log".into(), "Saved/".into()],
        },
    )
    .unwrap();
    assert!(!repo.path().join(".gitignore").exists());
}

#[test]
fn says_why_a_file_is_ignored_and_stages_it_anyway() {
    let mut repo = TempRepo::new("ignored");
    with_identity(&repo);
    repo.commit(".gitignore", "*.tmp\nSaved/\n");
    std::fs::create_dir_all(repo.path().join("Saved/Logs")).unwrap();
    std::fs::write(repo.path().join("Saved/Logs/editor.log"), "log").unwrap();
    std::fs::write(repo.path().join("keep.txt"), "kept").unwrap();

    let absolute = repo.path().join("Saved/Logs/editor.log");
    let reason =
        tributary_lib::actions::ignore_reason(repo.path(), &absolute.to_string_lossy()).unwrap();
    assert_eq!(reason.path, "Saved/Logs/editor.log");
    let rule = reason.rule.unwrap();
    assert_eq!(
        (rule.source.as_str(), rule.line, rule.pattern.as_str()),
        (".gitignore", 2, "Saved/")
    );
    assert!(
        tributary_lib::actions::ignore_reason(repo.path(), "keep.txt")
            .unwrap()
            .rule
            .is_none()
    );

    run(
        &repo,
        Action::StageIgnored {
            paths: vec!["Saved/Logs/editor.log".into()],
        },
    )
    .unwrap();
    assert_eq!(
        repo.git(&["diff", "--cached", "--name-only"]),
        "Saved/Logs/editor.log"
    );
    assert!(
        tributary_lib::actions::ignore_reason(repo.path(), "Saved/Logs/editor.log")
            .unwrap()
            .tracked
    );
}
