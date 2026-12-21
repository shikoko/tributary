//! Git LFS files uploaded with a push and downloaded with a pull, a checkout or a rebased
//! branch's version, with progress.

use super::*;

/// Git LFS uploads its files before git's own push, and says nothing about it unless it's
/// writing to a terminal. The push reports those uploads too. Skipped without Git LFS.
#[test]
fn reports_git_lfs_uploads_while_pushing() {
    let installed = Command::new("git")
        .args(["lfs", "version"])
        .output()
        .is_ok_and(|output| output.status.success());
    if !installed {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let _turn = remote_turn();
    let remote = TempRepo::bare("lfs-remote.git");
    let alice = TempRepo::new("lfs-alice");
    alice.git(&["lfs", "install", "--local"]);
    alice.git(&["lfs", "track", "*.bin"]);
    alice.git(&["remote", "add", "origin", remote.url()]);
    std::fs::write(alice.path().join("video.bin"), vec![7u8; 3_000_000]).unwrap();
    alice.git(&["add", ".gitattributes", "video.bin"]);
    alice.git(&["commit", "--quiet", "-m", "Add a video"]);

    let reports = std::cell::RefCell::new(Vec::new());
    actions::run_with_progress(
        alice.path(),
        Action::Push {
            force: false,
            no_verify: false,
            overwrite: false,
        },
        &|progress| reports.borrow_mut().push(progress),
    )
    .unwrap();
    let reports = reports.into_inner();
    let uploads: Vec<_> = reports
        .iter()
        .filter(|progress| progress.phase == "Uploading LFS files")
        .collect();
    assert!(!uploads.is_empty(), "no LFS progress in {reports:?}");
    assert_eq!(uploads.last().unwrap().percent, Some(100));
    assert_eq!(
        uploads.last().unwrap().detail.as_deref(),
        Some("1 of 1 files")
    );
    assert!(
        remote.path().join("lfs/objects").is_dir(),
        "the file reached the remote"
    );
}

/// A pull checks out each Git LFS file in turn, and LFS downloads it then, knowing only
/// that one: the pull counts them all from the commits it brings in.
#[test]
fn counts_the_git_lfs_files_a_pull_downloads() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let _turn = remote_turn();
    let remote = TempRepo::bare("count-remote.git");
    let alice = TempRepo::new("count-alice");
    alice.git(&["lfs", "install", "--local"]);
    alice.git(&["lfs", "track", "*.bin"]);
    alice.git(&["remote", "add", "origin", remote.url()]);
    std::fs::write(alice.path().join("first.bin"), vec![1u8; 30_000]).unwrap();
    alice.git(&["add", ".gitattributes", "first.bin"]);
    alice.git(&["commit", "--quiet", "-m", "First file"]);
    alice.git(&["push", "--quiet", "-u", "origin", "main"]);

    let bob = TempRepo::clone_of("count-bob", &remote);
    bob.git(&["lfs", "install", "--local"]);
    bob.git(&["lfs", "pull"]);
    // Three new files, and one already here (the same content as first.bin).
    for (name, byte) in [("a.bin", 2u8), ("b.bin", 3), ("c.bin", 4)] {
        std::fs::write(alice.path().join(name), vec![byte; 30_000]).unwrap();
    }
    std::fs::write(alice.path().join("again.bin"), vec![1u8; 30_000]).unwrap();
    alice.git(&["add", "a.bin", "b.bin", "c.bin", "again.bin"]);
    alice.git(&["commit", "--quiet", "-m", "More files"]);
    alice.git(&["push", "--quiet", "origin", "main"]);

    let reports = std::cell::RefCell::new(Vec::new());
    actions::run_with_progress(bob.path(), Action::Pull, &|progress| {
        reports.borrow_mut().push(progress)
    })
    .unwrap();
    let reports = reports.into_inner();
    let counted: Vec<_> = reports
        .iter()
        .filter_map(|progress| progress.files)
        .collect();
    let story = what_happened(&bob, &reports);
    assert!(!counted.is_empty(), "no file counts while pulling\n{story}");
    // At the end, exactly: the three new files (again.bin's content was here already).
    let last = counted.last().unwrap();
    assert_eq!((last.done, last.total), (3, 3), "{counted:?}\n{story}");
    assert!(counted.iter().all(|count| count.done <= count.total));
    assert_eq!(
        std::fs::read(bob.path().join("c.bin")).unwrap(),
        vec![4u8; 30_000]
    );
}

/// Checking out a remote branch downloads the Git LFS files it needs first, all together,
/// so the checkout finds them here.
#[test]
fn downloads_a_branchs_git_lfs_files_before_checking_it_out() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let _turn = remote_turn();
    let remote = TempRepo::bare("switch-remote.git");
    let alice = TempRepo::new("switch-alice");
    alice.git(&["lfs", "install", "--local"]);
    alice.git(&["lfs", "track", "*.bin"]);
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.git(&["add", ".gitattributes"]);
    alice.git(&["commit", "--quiet", "-m", "Track bins"]);
    alice.git(&["push", "--quiet", "-u", "origin", "main"]);
    alice.git(&["switch", "--quiet", "-c", "art"]);
    for (name, byte) in [("one.bin", 5u8), ("two.bin", 6)] {
        std::fs::write(alice.path().join(name), vec![byte; 20_000]).unwrap();
    }
    alice.git(&["add", "one.bin", "two.bin"]);
    alice.git(&["commit", "--quiet", "-m", "Art"]);
    alice.git(&["push", "--quiet", "origin", "art"]);

    let bob = TempRepo::clone_of("switch-bob", &remote);
    bob.git(&["lfs", "install", "--local"]);
    let reports = std::cell::RefCell::new(Vec::new());
    actions::run_with_progress(
        bob.path(),
        Action::CheckoutRemoteBranch {
            name: "origin/art".into(),
        },
        &|progress| reports.borrow_mut().push(progress),
    )
    .unwrap();
    let reports = reports.into_inner();
    let counted: Vec<_> = reports
        .iter()
        .filter_map(|progress| progress.files)
        .collect();
    assert_eq!(
        counted.last().map(|count| (count.done, count.total)),
        Some((2, 2)),
        "{counted:?}\n{}",
        what_happened(&bob, &reports)
    );
    assert_eq!(
        std::fs::read(bob.path().join("two.bin")).unwrap(),
        vec![6u8; 20_000]
    );
}

/// Taking the rebased version of the branch that's checked out (it was rebased on its remote,
/// onto commits with Git LFS files) downloads those files first, all together, and says how
/// far it's got, as a checkout does. The branch still tracks its remote branch, and undoing
/// it puts the files back as they were.
#[test]
fn taking_a_rebased_branchs_version_downloads_its_git_lfs_files_with_progress() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let _turn = remote_turn();
    let remote = TempRepo::bare("rebased-lfs-remote.git");
    let mut alice = TempRepo::new("rebased-lfs-alice");
    with_identity(&alice);
    alice.git(&["lfs", "install", "--local"]);
    alice.git(&["lfs", "track", "*.bin"]);
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.git(&["add", ".gitattributes"]);
    alice.git(&["commit", "--quiet", "-m", "Track bins"]);
    alice.git(&["push", "--quiet", "-u", "origin", "main"]);
    alice.git(&["switch", "--quiet", "-c", "art"]);
    alice.commit("notes.txt", "Sketch the art");
    alice.git(&["push", "--quiet", "-u", "origin", "art"]);

    let bob = TempRepo::clone_of("rebased-lfs-bob", &remote);
    with_identity(&bob);
    bob.git(&["lfs", "install", "--local"]);
    bob.git(&["switch", "--quiet", "art"]);

    // Two textures on main, and art rebased onto it, elsewhere.
    alice.git(&["switch", "--quiet", "main"]);
    for (name, byte) in [("one.bin", 5u8), ("two.bin", 6)] {
        std::fs::write(alice.path().join(name), vec![byte; 20_000]).unwrap();
    }
    alice.git(&["add", "one.bin", "two.bin"]);
    alice.git(&["commit", "--quiet", "-m", "Textures"]);
    alice.git(&["push", "--quiet", "origin", "main"]);
    alice.git(&["switch", "--quiet", "art"]);
    alice.git(&["rebase", "--quiet", "main"]);
    alice.git(&["push", "--quiet", "--force", "origin", "art"]);
    bob.git(&["fetch", "--quiet", "origin"]);

    let found = actions::rebased_upstream(bob.path(), "art")
        .unwrap()
        .unwrap();
    assert!(found.current);
    let reports = std::cell::RefCell::new(Vec::new());
    let done = actions::run_with_progress(
        bob.path(),
        Action::TakeUpstream {
            branch: "art".into(),
            from: found.from.clone(),
            to: found.to.clone(),
            keep: vec![],
            checkout: false,
        },
        &|progress| reports.borrow_mut().push(progress),
    )
    .unwrap();
    assert_eq!(done.message, "art now matches origin/art");
    let reports = reports.into_inner();
    let counted: Vec<_> = reports
        .iter()
        .filter_map(|progress| progress.files)
        .collect();
    assert_eq!(
        counted.last().map(|count| (count.done, count.total)),
        Some((2, 2)),
        "{counted:?}\n{}",
        what_happened(&bob, &reports)
    );
    assert_eq!(
        std::fs::read(bob.path().join("two.bin")).unwrap(),
        vec![6u8; 20_000]
    );
    assert_eq!(bob.git(&["rev-parse", "HEAD"]), found.to);
    assert_eq!(
        bob.git(&["rev-parse", "--abbrev-ref", "art@{upstream}"]),
        "origin/art"
    );

    run(&bob, done.undo.unwrap()).unwrap();
    assert_eq!(bob.git(&["rev-parse", "HEAD"]), found.from);
    assert!(!bob.path().join("two.bin").exists());
}

/// For a failed count, what went on: every progress report, and each git command the app ran
/// in `repo` (in order, with whether it worked and what it said). The counts come from
/// commands whose failures are otherwise passed over quietly, so this says which one it was.
fn what_happened(repo: &TempRepo, reports: &[Progress]) -> String {
    let mut story = String::from("Progress reports:\n");
    for report in reports {
        story.push_str(&format!(
            "  {} {:?} {:?} files {:?}\n",
            report.phase, report.percent, report.detail, report.files
        ));
    }
    story.push_str("Git commands here:\n");
    let here = repo.path().to_string_lossy().into_owned();
    for entry in git::activity()
        .into_iter()
        .filter(|entry| entry.folder == here)
    {
        story.push_str(&format!(
            "  git {} ({}, {} ms)\n",
            entry.args.join(" "),
            if entry.success { "worked" } else { "FAILED" },
            entry.duration_ms
        ));
        for line in entry.output.lines().take(12) {
            story.push_str(&format!("    | {line}\n"));
        }
    }
    story
}
