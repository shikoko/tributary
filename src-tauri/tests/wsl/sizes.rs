//! The sizes of changed files of a repository inside WSL.

use std::time::Instant;

use tributary_lib::actions::{DiffSource, FileSize, file_sizes};
use tributary_lib::repo;

use crate::{Inside, named};

/// The sizes are the ones the distribution sees, and a long list's are read in moments, though
/// each file is a trip into the distribution (the test prints how long it took).
#[test]
fn reads_the_sizes_of_many_files() {
    let Some(distro) = named("TRIBUTARY_WSL_DISTRO") else {
        return;
    };
    let repo = Inside::repo(&distro, "sizes");
    repo.sh(
        "mkdir -p Art/Rocks Art/Trees && for n in $(seq 1 1000); do \
             printf 'a rock' > Art/Rocks/$n.txt; printf 'a tall tree' > Art/Trees/$n.txt; done \
             && git add . && git commit --quiet -m Art \
             && for n in $(seq 1 1000); do printf 'a bigger rock' > Art/Rocks/$n.txt; done \
             && rm Art/Trees/1.txt && printf 'new' > Art/new.txt",
    );
    let status = repo::uncommitted_changes(&repo.path).unwrap().unwrap();
    let started = Instant::now();
    let sizes = file_sizes(&repo.path, &DiffSource::Unstaged, &status.unstaged).unwrap();
    println!(
        "The sizes of {} files inside WSL: {:?}",
        sizes.len(),
        started.elapsed()
    );
    let of = |path: &str| {
        sizes.get(path).map(|size| FileSize {
            changed_at: None,
            ..*size
        })
    };
    let size = |before, after| {
        Some(FileSize {
            before,
            after,
            lfs: false,
            changed_at: None,
        })
    };
    assert_eq!(sizes.len(), 1002);
    assert_eq!(of("Art/Rocks/1000.txt"), size(Some(6), Some(13)));
    assert_eq!(of("Art/Trees/1.txt"), size(Some(11), None));
    assert_eq!(of("Art/new.txt"), size(None, Some(3)));
    assert!(sizes["Art/new.txt"].changed_at.is_some());

    let id = repo.sh("git rev-parse HEAD");
    let started = Instant::now();
    let sizes = file_sizes(&repo.path, &DiffSource::Commit { id }, &[]).unwrap();
    println!(
        "The sizes of a commit's {} files inside WSL: {:?}",
        sizes.len(),
        started.elapsed()
    );
    assert_eq!(sizes.len(), 2000);
}
