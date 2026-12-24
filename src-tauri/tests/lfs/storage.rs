//! Big files: moving them into Git LFS, the file types to track, what makes a repository
//! big, a game project's setup, and pruning local copies.

use super::*;

#[test]
fn moves_staged_files_into_git_lfs() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let mut repo = TempRepo::new("track-lfs");
    with_identity(&repo);
    repo.commit("a.txt", "First");
    std::fs::write(repo.path().join("level.umap"), vec![7u8; 5000]).unwrap();
    repo.git(&["add", "level.umap"]);
    assert_eq!(
        run(
            &repo,
            Action::TrackWithLfs {
                patterns: vec!["*.umap".into()],
                paths: vec!["level.umap".into()],
            },
        )
        .unwrap(),
        "Now storing *.umap with Git LFS"
    );
    // The index now holds a small pointer to the LFS file, and .gitattributes is staged.
    let staged = repo.git(&["show", ":level.umap"]);
    assert!(staged.starts_with("version https://git-lfs"), "{staged}");
    assert!(
        repo.git(&["show", ":.gitattributes"])
            .contains("*.umap filter=lfs")
    );
    let files = vec!["level.umap".to_owned()];
    assert!(
        actions::file_checks(repo.path(), &files, &[], 1000)
            .unwrap()
            .large
            .is_empty()
    );
}

#[test]
fn measures_and_prunes_local_git_lfs_files() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let repo = TempRepo::new("lfs-prune");
    with_identity(&repo);
    repo.git(&["lfs", "install", "--local"]);
    repo.git(&["lfs", "track", "*.bin"]);
    std::fs::write(repo.path().join("video.bin"), vec![3u8; 20_000]).unwrap();
    repo.git(&["add", ".gitattributes", "video.bin"]);
    repo.git(&["commit", "--quiet", "-m", "Add a video"]);
    let storage = actions::lfs_storage_of(repo.path())
        .unwrap()
        .expect("uses LFS");
    assert!(storage.bytes >= 20_000, "{storage:?}");
    assert_eq!(storage.files, 1);
    // The checked-out file's copy is kept.
    let message = run(&repo, Action::PruneLfs).unwrap();
    assert!(message.starts_with("Freed "), "{message}");
    assert_eq!(
        actions::lfs_storage_of(repo.path()).unwrap().unwrap().files,
        1
    );
    // Without LFS, there's nothing to measure.
    let mut plain = TempRepo::new("lfs-prune-plain");
    plain.commit("a.txt", "First");
    assert!(actions::lfs_storage_of(plain.path()).unwrap().is_none());
}

#[test]
fn suggests_big_file_types_and_tracks_and_untracks_them() {
    if !lfs_installed() {
        return;
    }
    let mut repo = TempRepo::new("lfs-settings");
    repo.commit("notes.txt", "notes");
    std::fs::write(repo.path().join("Hero.psd"), vec![7u8; 2 * 1024 * 1024]).unwrap();
    std::fs::write(repo.path().join("Theme.wav"), vec![1u8; 3 * 1024 * 1024]).unwrap();
    std::fs::write(repo.path().join("small.png"), vec![1u8; 1000]).unwrap();

    let settings = actions::lfs_settings(repo.path()).unwrap();
    assert!(settings.installed);
    assert!(settings.patterns.is_empty());
    let suggested: Vec<(&str, usize)> = settings
        .suggestions
        .iter()
        .map(|s| (s.pattern.as_str(), s.files))
        .collect();
    // The biggest first; small files aren't suggested.
    assert_eq!(suggested, vec![("*.wav", 1), ("*.psd", 1)]);

    let track = Action::TrackWithLfs {
        patterns: vec!["*.psd".into()],
        paths: Vec::new(),
    };
    assert_eq!(run(&repo, track).unwrap(), "Tracking *.psd with Git LFS");
    let settings = actions::lfs_settings(repo.path()).unwrap();
    assert_eq!(settings.patterns, vec!["*.psd"]);
    assert_eq!(settings.suggestions.len(), 1);

    let untrack = Action::UntrackWithLfs {
        patterns: vec!["*.psd".into()],
    };
    assert_eq!(
        run(&repo, untrack).unwrap(),
        "No longer storing *.psd with Git LFS"
    );
    assert!(
        actions::lfs_settings(repo.path())
            .unwrap()
            .patterns
            .is_empty()
    );
}

#[test]
fn finds_what_makes_the_repository_big_and_moves_it_into_lfs() {
    if !common::lfs_installed() {
        return;
    }
    let mut repo = TempRepo::new("repo-size");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    std::fs::write(repo.path().join("old.bin"), vec![7u8; 300_000]).unwrap();
    repo.git(&["add", "old.bin"]);
    repo.git(&["commit", "--quiet", "-m", "A big file"]);
    repo.git(&["rm", "--quiet", "old.bin"]);
    repo.git(&["commit", "--quiet", "-m", "Gone again"]);
    std::fs::write(repo.path().join("art.psd"), vec![1u8; 200_000]).unwrap();
    repo.git(&["add", "art.psd"]);
    repo.git(&["commit", "--quiet", "-m", "Art"]);

    let size = actions::repo_size(repo.path()).unwrap();
    let names: Vec<(&str, bool)> = size
        .biggest
        .iter()
        .take(2)
        .map(|f| (f.path.as_str(), f.current))
        .collect();
    assert_eq!(names, vec![("old.bin", false), ("art.psd", true)]);
    assert!(size.kinds.iter().any(|k| k.name == "*.bin"));
    assert!(size.history_bytes > 0);

    // Not pushed anywhere: the branch's commits are all rewritten.
    let message = run(
        &repo,
        Action::MigrateToLfs {
            patterns: vec!["*.psd".into(), "*.bin".into()],
            everything: false,
        },
    )
    .unwrap();
    assert!(
        message.starts_with("Moved *.psd, *.bin into Git LFS"),
        "{message}"
    );
    let pointer = repo.git(&["cat-file", "-p", "HEAD:art.psd"]);
    assert!(pointer.starts_with("version https://git-lfs"), "{pointer}");
    let size = actions::repo_size(repo.path()).unwrap();
    assert!(size.biggest.iter().any(|f| f.path == "art.psd" && f.in_lfs));
    // Uncommitted changes stop it.
    std::fs::write(repo.path().join("a.txt"), "changed").unwrap();
    assert!(
        run(
            &repo,
            Action::MigrateToLfs {
                patterns: vec!["*.txt".into()],
                everything: false
            }
        )
        .is_err()
    );
}

/// An Unreal project set up badly: the engine's folders committed and not ignored, assets
/// outside Git LFS, line endings left to each computer, two names differing in capitals.
/// The check finds each, and its fixes put them right.
#[test]
fn checks_and_fixes_a_game_projects_setup() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let repo = TempRepo::new("setup-check");
    let files = [
        "Game/Game.uproject",
        "Game/Intermediate/Build/Makefile.bin",
        "Game/Content/Props/Chair.uasset",
        "Game/Content/props/Stool.uasset",
        "Game/Source/Game.cpp",
    ];
    for file in files {
        let full = repo.path().join(file);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(full, "x\n").unwrap();
    }
    repo.git(&["add", "."]);
    if common::ignores_case(repo.path()) {
        // Props and props are one folder here, so Stool.uasset went into Props. Commit it
        // the way a teammate on Linux would have: this is what a clone here then looks like.
        repo.git(&[
            "rm",
            "--cached",
            "--quiet",
            "Game/Content/Props/Stool.uasset",
        ]);
        let blob = repo.git(&["hash-object", "-w", "Game/Content/Props/Stool.uasset"]);
        repo.git(&[
            "update-index",
            "--add",
            "--cacheinfo",
            &format!("100644,{blob},Game/Content/props/Stool.uasset"),
        ]);
    }
    repo.git(&["commit", "--quiet", "-m", "Start the game"]);

    let setup = actions::project_setup(repo.path()).unwrap();
    assert_eq!(setup.engine, Some(actions::Engine::Unreal));
    assert_eq!(setup.project.as_deref(), Some("Game"));
    let status = |setup: &actions::ProjectSetup, id: &str| {
        setup
            .checks
            .iter()
            .find(|check| check.id == id)
            .map(|check| check.status)
    };
    use actions::CheckStatus::{Good, Problem, Warning};
    assert_eq!(status(&setup, "ignore"), Some(Problem));
    assert_eq!(status(&setup, "committed"), Some(Problem));
    assert_eq!(status(&setup, "lfs"), Some(Problem));
    assert_eq!(status(&setup, "lockable"), Some(Warning));
    assert_eq!(status(&setup, "text"), Some(Warning));
    assert_eq!(status(&setup, "case"), Some(Problem));

    // Each fix it offers, in turn.
    for id in [
        "lfs-installed",
        "ignore",
        "committed",
        "lfs",
        "lockable",
        "text",
    ] {
        let setup = actions::project_setup(repo.path()).unwrap();
        if let Some(fix) = setup
            .checks
            .iter()
            .find(|check| check.id == id)
            .and_then(|check| check.fix.clone())
        {
            actions::run(repo.path(), Action::FixSetup { fix }).unwrap();
        }
    }
    let after = actions::project_setup(repo.path()).unwrap();
    assert_eq!(status(&after, "ignore"), Some(Good));
    assert_eq!(status(&after, "committed"), None);
    assert_eq!(status(&after, "lfs"), Some(Good));
    assert_eq!(status(&after, "lockable"), Some(Good));
    assert_eq!(status(&after, "text"), Some(Good));
    // Renaming is up to you.
    assert_eq!(status(&after, "case"), Some(Problem));
    let attributes = std::fs::read_to_string(repo.path().join(".gitattributes")).unwrap();
    assert!(attributes.starts_with("* text=auto\n"), "{attributes}");
    assert!(
        attributes.contains("*.uasset filter=lfs diff=lfs merge=lfs -text lockable"),
        "{attributes}"
    );
    // The engine's files are still on disk.
    assert!(
        repo.path()
            .join("Game/Intermediate/Build/Makefile.bin")
            .exists()
    );
}
