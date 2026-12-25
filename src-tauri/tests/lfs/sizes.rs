//! The sizes of files stored with Git LFS: their own, not their pointers'.

use super::*;
use tributary_lib::actions::{DiffSource, FileSize, file_sizes};
use tributary_lib::repo;

#[test]
fn files_in_git_lfs_have_their_own_size() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    let repo = TempRepo::new("lfs-sizes");
    with_identity(&repo);
    repo.git(&["lfs", "install", "--local"]);
    repo.git(&["lfs", "track", "*.umap"]);
    let write = |file: &str, bytes: usize| {
        std::fs::write(repo.path().join(file), vec![7u8; bytes]).unwrap();
    };
    let of = |source: DiffSource, file: &str| -> Option<FileSize> {
        let status = repo::uncommitted_changes(repo.path())
            .unwrap()
            .unwrap_or_default();
        let files = match source {
            DiffSource::Staged => status.staged,
            _ => status.unstaged,
        };
        file_sizes(repo.path(), &source, &files)
            .unwrap()
            .get(file)
            .map(|size| FileSize {
                changed_at: None,
                ..*size
            })
    };
    let size = |before, after, lfs| {
        Some(FileSize {
            before,
            after,
            lfs,
            changed_at: None,
        })
    };
    write("level.umap", 50_000);
    write("plain.bin", 60_000);
    repo.git(&["add", "--all"]);
    assert_eq!(
        of(DiffSource::Staged, "level.umap"),
        size(None, Some(50_000), true)
    );
    assert_eq!(
        of(DiffSource::Staged, "plain.bin"),
        size(None, Some(60_000), false)
    );
    repo.git(&["commit", "--quiet", "-m", "Add a level"]);

    write("level.umap", 80_000);
    // Whether Git LFS stores it is only looked up for bigger files, until it's staged.
    assert_eq!(
        of(DiffSource::Unstaged, "level.umap"),
        size(Some(50_000), Some(80_000), false)
    );
    repo.git(&["add", "--all"]);
    assert_eq!(
        of(DiffSource::Staged, "level.umap"),
        size(Some(50_000), Some(80_000), true)
    );
    repo.git(&["commit", "--quiet", "-m", "Light the level"]);
    let id = repo.git(&["rev-parse", "HEAD"]);
    assert_eq!(
        of(DiffSource::Commit { id }, "level.umap"),
        size(Some(50_000), Some(80_000), true)
    );

    // One that isn't downloaded is a pointer on disk: the old version's, put there by hand.
    let pointer = repo.git(&["show", "HEAD~1:level.umap"]);
    std::fs::write(repo.path().join("level.umap"), format!("{pointer}\n")).unwrap();
    assert_eq!(
        of(DiffSource::Unstaged, "level.umap"),
        size(Some(80_000), Some(50_000), false)
    );

    // Deleted, it still says what it was.
    std::fs::remove_file(repo.path().join("level.umap")).unwrap();
    repo.git(&["add", "--all"]);
    assert_eq!(
        of(DiffSource::Staged, "level.umap"),
        size(Some(80_000), None, true)
    );
}

#[test]
fn big_unstaged_files_say_whether_theyll_go_to_git_lfs() {
    let repo = TempRepo::new("lfs-sizes-unstaged");
    let write = |file: &str, content: &[u8]| {
        let path = repo.path().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    };
    write("Plain/first.txt", b"one");
    repo.git(&["add", "--all"]);
    repo.git(&["commit", "--quiet", "-m", "First"]);
    let big = vec![7u8; 1_000_000];
    write(
        "Art/.gitattributes",
        b"*.umap filter=lfs diff=lfs merge=lfs -text\n",
    );
    write("Art/Maps/level.umap", &big);
    write("Art/level.bin", &big);
    write("Plain/level.umap", &big);
    write("small.umap", b"small");
    write(
        ".gitattributes",
        b"[attr]stored filter=lfs -text\n*.wav stored\n*.mp3 -filter\n",
    );
    write("Sounds/wind.wav", &big);
    write("Sounds/wind.mp3", &big);
    let files = repo::uncommitted_changes(repo.path())
        .unwrap()
        .unwrap()
        .unstaged;
    let sizes = file_sizes(repo.path(), &DiffSource::Unstaged, &files).unwrap();
    let mut in_lfs: Vec<&str> = sizes
        .iter()
        .filter(|(_, size)| size.lfs)
        .map(|(path, _)| path.as_str())
        .collect();
    in_lfs.sort_unstable();
    assert_eq!(sizes.len(), 8);
    assert_eq!(in_lfs, ["Art/Maps/level.umap", "Sounds/wind.wav"]);
}
