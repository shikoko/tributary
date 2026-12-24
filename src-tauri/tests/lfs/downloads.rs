//! Git LFS files left as pointers: finding and downloading them, only in chosen folders, or a
//! commit's all at once.

use super::*;

/// A clone without its Git LFS files has pointer files where they should be; downloading
/// them puts the real files there.
#[test]
fn finds_and_downloads_git_lfs_files_left_as_pointers() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let _turn = remote_turn();
    let remote = TempRepo::bare("pointers-remote.git");
    let alice = TempRepo::new("pointers-alice");
    alice.git(&["lfs", "install", "--local"]);
    alice.git(&["lfs", "track", "*.bin"]);
    alice.git(&["remote", "add", "origin", remote.url()]);
    std::fs::write(alice.path().join("one.bin"), vec![1u8; 40_000]).unwrap();
    std::fs::write(alice.path().join("two.bin"), vec![2u8; 40_000]).unwrap();
    alice.git(&["add", ".gitattributes", "one.bin", "two.bin"]);
    alice.git(&["commit", "--quiet", "-m", "Add two files"]);
    alice.git(&["push", "--quiet", "origin", "main"]);
    assert_eq!(
        actions::lfs_health(alice.path()).unwrap().unwrap().pointers,
        0
    );

    let parent = TempRepo::empty("pointers-parent");
    let options = CloneOptions {
        skip_lfs: true,
        ..CloneOptions::default()
    };
    let clone =
        actions::clone_repository(remote.url(), parent.path(), "copy", &options, &|_| {}).unwrap();
    let health = actions::lfs_health(&clone).unwrap().unwrap();
    assert_eq!(health.pointers, 2);
    assert_eq!(health.examples, vec!["one.bin", "two.bin"]);
    assert!(std::fs::metadata(clone.join("one.bin")).unwrap().len() < 1000);

    let message = actions::run(&clone, Action::DownloadLfsFiles).unwrap();
    assert_eq!(message, "Downloaded 2 files");
    assert_eq!(
        std::fs::read(clone.join("one.bin")).unwrap(),
        vec![1u8; 40_000]
    );
    assert_eq!(actions::lfs_health(&clone).unwrap().unwrap().pointers, 0);
    let again = actions::run(&clone, Action::DownloadLfsFiles).unwrap();
    assert_eq!(again, "Every file stored with Git LFS is already here");

    // A repository without Git LFS has nothing to report.
    let mut plain = TempRepo::new("pointers-plain");
    plain.commit("a.txt", "First");
    assert!(actions::lfs_health(plain.path()).unwrap().is_none());
}

#[test]
fn downloads_only_the_git_lfs_files_in_chosen_folders() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let _turn = remote_turn();
    let remote = TempRepo::bare("folders-remote.git");
    let alice = TempRepo::new("folders-alice");
    alice.git(&["lfs", "install", "--local"]);
    alice.git(&["lfs", "track", "*.bin"]);
    alice.git(&["remote", "add", "origin", remote.url()]);
    for (folder, byte) in [("Art", 1u8), ("Audio", 2u8)] {
        std::fs::create_dir_all(alice.path().join(folder)).unwrap();
        std::fs::write(
            alice.path().join(folder).join("big.bin"),
            vec![byte; 30_000],
        )
        .unwrap();
    }
    alice.git(&["add", "."]);
    alice.git(&["commit", "--quiet", "-m", "Art and audio"]);
    alice.git(&["push", "--quiet", "origin", "main"]);

    let parent = TempRepo::empty("folders-parent");
    let options = CloneOptions {
        skip_lfs: true,
        ..CloneOptions::default()
    };
    let clone =
        actions::clone_repository(remote.url(), parent.path(), "copy", &options, &|_| {}).unwrap();
    let settings = actions::lfs_settings(&clone).unwrap();
    let folders: Vec<(&str, usize, usize)> = settings
        .folders
        .iter()
        .map(|f| (f.path.as_str(), f.files, f.downloaded))
        .collect();
    assert_eq!(folders, vec![("Art", 1, 0), ("Audio", 1, 0)]);
    assert!(settings.fetch_include.is_empty());

    let message = actions::run(
        &clone,
        Action::SetLfsFetchFolders {
            include: vec!["Art".into()],
            exclude: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(message, "Git LFS files are downloaded only from Art");
    assert_eq!(
        actions::lfs_settings(&clone).unwrap().fetch_include,
        vec!["Art"]
    );
    // Audio isn't wanted, so its pointer file doesn't count as missing.
    assert_eq!(actions::lfs_health(&clone).unwrap().unwrap().pointers, 1);

    assert_eq!(
        actions::run(&clone, Action::DownloadLfsFiles).unwrap(),
        "Downloaded 1 file"
    );
    assert_eq!(
        std::fs::read(clone.join("Art/big.bin")).unwrap(),
        vec![1u8; 30_000]
    );
    assert!(
        std::fs::metadata(clone.join("Audio/big.bin"))
            .unwrap()
            .len()
            < 1000
    );
    assert_eq!(actions::lfs_health(&clone).unwrap().unwrap().pointers, 0);

    // Commas would split a folder in two.
    assert!(
        actions::run(
            &clone,
            Action::SetLfsFetchFolders {
                include: vec!["Art,Audio".into()],
                exclude: Vec::new(),
            },
        )
        .is_err()
    );
    assert_eq!(
        actions::run(
            &clone,
            Action::SetLfsFetchFolders {
                include: Vec::new(),
                exclude: Vec::new(),
            },
        )
        .unwrap(),
        "Git LFS files are downloaded from every folder again"
    );
    assert!(
        actions::lfs_settings(&clone)
            .unwrap()
            .fetch_include
            .is_empty()
    );
}

/// Looking at a commit's files downloads its Git LFS files all at once beforehand: what it
/// changed, as it is in it and as it was before it, and nothing else. Without them here,
/// each would download as it's opened, one at a time.
#[test]
fn downloads_a_commits_git_lfs_files_all_at_once() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let _turn = remote_turn();
    let remote = TempRepo::bare("prefetch-remote.git");
    let alice = TempRepo::new("prefetch-alice");
    alice.git(&["lfs", "install", "--local"]);
    alice.git(&["lfs", "track", "*.bin"]);
    alice.git(&["remote", "add", "origin", remote.url()]);
    for (name, byte) in [("door.bin", 1u8), ("chair.bin", 2)] {
        std::fs::write(alice.path().join(name), vec![byte; 20_000]).unwrap();
    }
    alice.git(&["add", "."]);
    alice.git(&["commit", "--quiet", "-m", "Door and chair"]);
    // The door painted again, and a sign: the chair is left as it was.
    std::fs::write(alice.path().join("door.bin"), vec![3u8; 20_000]).unwrap();
    std::fs::write(alice.path().join("sign.bin"), vec![4u8; 20_000]).unwrap();
    alice.git(&["add", "."]);
    alice.git(&["commit", "--quiet", "-m", "Paint the door, hang a sign"]);
    alice.git(&["push", "--quiet", "-u", "origin", "main"]);
    // Each version's Git LFS object id, as Alice has them.
    let oids = |at: &str| -> Vec<(String, String)> {
        alice
            .git(&["lfs", "ls-files", "--long", at])
            .lines()
            .filter_map(|line| {
                let (oid, rest) = line.split_once(' ')?;
                Some((rest.rsplit(' ').next()?.to_owned(), oid.to_owned()))
            })
            .collect()
    };
    let before = oids("HEAD~1");
    let after = oids("HEAD");
    let oid = |list: &[(String, String)], name: &str| {
        list.iter()
            .find(|(file, _)| file == name)
            .map(|(_, oid)| oid.clone())
            .unwrap()
    };

    // A copy without its Git LFS files.
    let parent = TempRepo::empty("prefetch-parent");
    let options = CloneOptions {
        skip_lfs: true,
        ..CloneOptions::default()
    };
    let clone =
        actions::clone_repository(remote.url(), parent.path(), "copy", &options, &|_| {}).unwrap();
    let here = |oid: &str| {
        clone
            .join(".git/lfs/objects")
            .join(&oid[..2])
            .join(&oid[2..4])
            .join(oid)
            .exists()
    };
    for (_, oid) in before.iter().chain(&after) {
        assert!(!here(oid), "{oid} shouldn't be here before");
    }

    let commit = alice.git(&["rev-parse", "HEAD"]);
    actions::prefetch_lfs(&clone, commit.trim()).unwrap();
    assert!(here(&oid(&after, "door.bin")), "the door as it is");
    assert!(here(&oid(&before, "door.bin")), "the door as it was");
    assert!(here(&oid(&after, "sign.bin")), "the sign");
    assert!(
        !here(&oid(&after, "chair.bin")),
        "the chair, which the commit didn't change"
    );
    // Asked again, it isn't fetched again (and doesn't fail).
    actions::prefetch_lfs(&clone, commit.trim()).unwrap();
}
