//! How big changed files are, before the change and after it.

use super::*;
use tributary_lib::actions::{DiffSource, FileSize, file_sizes};

fn write(repo: &TempRepo, file: &str, bytes: usize) {
    let path = repo.path().join(file);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, vec![b'x'; bytes]).unwrap();
}

fn commit_all(repo: &TempRepo, message: &str) -> String {
    repo.git(&["add", "--all"]);
    repo.git(&["commit", "--quiet", "-m", message]);
    head(repo)
}

fn size(before: Option<u64>, after: Option<u64>) -> FileSize {
    FileSize {
        before,
        after,
        lfs: false,
    }
}

/// The sizes of `source`'s files, by name.
fn sizes(repo: &TempRepo, source: &DiffSource) -> Vec<(String, FileSize)> {
    let status = repo::uncommitted_changes(repo.path())
        .unwrap()
        .unwrap_or_default();
    let files = match source {
        DiffSource::Staged => status.staged,
        DiffSource::Unstaged => status.unstaged,
        _ => Vec::new(),
    };
    let mut found: Vec<_> = file_sizes(repo.path(), source, &files)
        .unwrap()
        .into_iter()
        .collect();
    found.sort_by(|a, b| a.0.cmp(&b.0));
    found
}

fn named(file: &str, size: FileSize) -> (String, FileSize) {
    (file.to_owned(), size)
}

fn commit(id: &str) -> DiffSource {
    DiffSource::Commit { id: id.to_owned() }
}

#[test]
fn sizes_of_unstaged_and_staged_files() {
    let repo = TempRepo::new("sizes-changes");
    write(&repo, "grows.txt", 2000);
    write(&repo, "gone.txt", 3000);
    write(&repo, "both.txt", 100);
    commit_all(&repo, "First");
    write(&repo, "grows.txt", 5000);
    std::fs::remove_file(repo.path().join("gone.txt")).unwrap();
    write(&repo, "Art/new.txt", 700);
    write(&repo, "both.txt", 200);
    repo.git(&["add", "both.txt"]);
    write(&repo, "both.txt", 400);
    assert_eq!(
        sizes(&repo, &DiffSource::Unstaged),
        [
            named("Art/new.txt", size(None, Some(700))),
            // From what's staged to what's on disk.
            named("both.txt", size(Some(200), Some(400))),
            named("gone.txt", size(Some(3000), None)),
            named("grows.txt", size(Some(2000), Some(5000))),
        ]
    );
    // From the last commit to what's staged, not to what's on disk since.
    assert_eq!(
        sizes(&repo, &DiffSource::Staged),
        [named("both.txt", size(Some(100), Some(200)))]
    );
    repo.git(&["add", "--all"]);
    write(&repo, "grows.txt", 9000);
    assert_eq!(
        sizes(&repo, &DiffSource::Staged),
        [
            named("Art/new.txt", size(None, Some(700))),
            named("both.txt", size(Some(100), Some(400))),
            named("gone.txt", size(Some(3000), None)),
            named("grows.txt", size(Some(2000), Some(5000))),
        ]
    );
}

#[test]
fn sizes_before_the_first_commit() {
    let repo = TempRepo::new("sizes-unborn");
    write(&repo, "a.txt", 10);
    write(&repo, "empty.txt", 0);
    repo.git(&["add", "--all"]);
    write(&repo, "b.txt", 20);
    assert_eq!(
        sizes(&repo, &DiffSource::Staged),
        [
            named("a.txt", size(None, Some(10))),
            named("empty.txt", size(None, Some(0))),
        ]
    );
    assert_eq!(
        sizes(&repo, &DiffSource::Unstaged),
        [named("b.txt", size(None, Some(20)))]
    );
}

#[test]
fn a_commits_files_and_a_comparisons() {
    let repo = TempRepo::new("sizes-commits");
    write(&repo, "a.txt", 1000);
    write(&repo, "Deep/Down/b.txt", 50);
    let first = commit_all(&repo, "First");
    write(&repo, "a.txt", 1500);
    let second = commit_all(&repo, "Second");
    std::fs::remove_file(repo.path().join("a.txt")).unwrap();
    write(&repo, "c.txt", 7);
    let third = commit_all(&repo, "Third");
    assert_eq!(
        sizes(&repo, &commit(&first)),
        [
            named("Deep/Down/b.txt", size(None, Some(50))),
            named("a.txt", size(None, Some(1000))),
        ]
    );
    assert_eq!(
        sizes(&repo, &commit(&second)),
        [named("a.txt", size(Some(1000), Some(1500)))]
    );
    let range = |from: &str, to: &str| DiffSource::Range {
        from: from.to_owned(),
        to: to.to_owned(),
    };
    assert_eq!(
        sizes(&repo, &range(&first, &third)),
        [
            named("a.txt", size(Some(1000), None)),
            named("c.txt", size(None, Some(7))),
        ]
    );
    assert_eq!(
        sizes(&repo, &range(&third, &first)),
        [
            named("a.txt", size(None, Some(1000))),
            named("c.txt", size(Some(7), None)),
        ]
    );
    // Every file listed has its size, under the same name.
    for id in [&first, &second, &third] {
        let listed: Vec<String> = repo::details(repo.path(), id)
            .unwrap()
            .files
            .into_iter()
            .map(|file| file.path)
            .collect();
        let sized: Vec<String> = sizes(&repo, &commit(id))
            .into_iter()
            .map(|(path, _)| path)
            .collect();
        assert_eq!(listed, sized);
    }
    assert!(file_sizes(repo.path(), &commit("nope"), &[]).is_err());
}

#[test]
fn a_renamed_file_has_its_old_size() {
    let repo = TempRepo::new("sizes-renamed");
    let text: String = (0..200).map(|line| format!("Line {line}\n")).collect();
    std::fs::write(repo.path().join("old.txt"), &text).unwrap();
    commit_all(&repo, "First");
    let before = text.len() as u64;
    std::fs::remove_file(repo.path().join("old.txt")).unwrap();
    std::fs::write(repo.path().join("new.txt"), format!("{text}One more\n")).unwrap();
    repo.git(&["add", "--all"]);
    let wanted = [named("new.txt", size(Some(before), Some(before + 9)))];
    assert_eq!(sizes(&repo, &DiffSource::Staged), wanted);
    let id = commit_all(&repo, "Rename it");
    assert_eq!(sizes(&repo, &commit(&id)), wanted);
}

#[test]
fn a_stashs_new_files_are_in_it() {
    let repo = TempRepo::new("sizes-stash");
    with_identity(&repo);
    write(&repo, "a.txt", 10);
    commit_all(&repo, "First");
    write(&repo, "a.txt", 30);
    write(&repo, "new.txt", 40);
    repo.git(&["stash", "push", "--quiet", "--include-untracked"]);
    let stash = repo.git(&["rev-parse", "stash@{0}"]);
    assert_eq!(
        sizes(&repo, &commit(&stash)),
        [
            named("a.txt", size(Some(10), Some(30))),
            named("new.txt", size(None, Some(40))),
        ]
    );
}

#[test]
fn windows_line_endings_arent_a_change_in_size() {
    let repo = TempRepo::new("sizes-crlf");
    repo.git(&["config", "core.autocrlf", "true"]);
    let lines = |count: usize| "Hello\r\n".repeat(count);
    std::fs::write(repo.path().join("a.txt"), lines(100)).unwrap();
    commit_all(&repo, "First");
    // git has it without the 100 carriage returns.
    assert_eq!(repo.git(&["cat-file", "-s", "HEAD:a.txt"]), "600");
    std::fs::write(repo.path().join("a.txt"), lines(101)).unwrap();
    let wanted = [named("a.txt", size(Some(700), Some(707)))];
    assert_eq!(sizes(&repo, &DiffSource::Unstaged), wanted);
    // Unstaging it, git forgets how big it was on disk.
    repo.git(&["add", "a.txt"]);
    repo.git(&["reset", "--quiet"]);
    assert_eq!(sizes(&repo, &DiffSource::Unstaged), wanted);
}

#[test]
fn what_has_no_size_is_left_out() {
    let mut inner = TempRepo::new("sizes-submodule");
    inner.commit("a.txt", "Inside");
    let repo = TempRepo::new("sizes-left-out");
    write(&repo, "a.txt", 10);
    repo.git(&[
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "--quiet",
        "add",
        inner.url(),
        "vendor",
    ]);
    let id = commit_all(&repo, "First");
    let names: Vec<String> = sizes(&repo, &commit(&id))
        .into_iter()
        .map(|(path, _)| path)
        .collect();
    assert_eq!(names, [".gitmodules", "a.txt"]);
    // A folder with too many new files is listed whole.
    for n in 0..=NEW_FOLDER_FILES_LISTED {
        write(&repo, &format!("Renders/{n}.txt"), 1);
    }
    // Marked to be added, with nothing staged yet: all of it is new.
    write(&repo, "later.txt", 25);
    repo.git(&["add", "--intent-to-add", "later.txt"]);
    assert_eq!(
        sizes(&repo, &DiffSource::Unstaged),
        [named("later.txt", size(None, Some(25)))]
    );
}

#[test]
fn a_long_list_has_every_size() {
    let repo = TempRepo::new("sizes-many");
    for n in 0..500 {
        write(&repo, &format!("Files/{}/{n}.txt", n % 7), n);
    }
    commit_all(&repo, "First");
    for n in 0..500 {
        write(&repo, &format!("Files/{}/{n}.txt", n % 7), n + 1);
    }
    let found = sizes(&repo, &DiffSource::Unstaged);
    assert_eq!(found.len(), 500);
    for (path, size) in found {
        let n: u64 = path
            .rsplit('/')
            .next()
            .and_then(|name| name.strip_suffix(".txt")?.parse().ok())
            .unwrap();
        assert_eq!((size.before, size.after), (Some(n), Some(n + 1)), "{path}");
    }
}

#[cfg(unix)]
#[test]
fn a_link_has_its_own_size() {
    let repo = TempRepo::new("sizes-link");
    write(&repo, "big.txt", 5000);
    std::os::unix::fs::symlink("big.txt", repo.path().join("link")).unwrap();
    assert_eq!(
        sizes(&repo, &DiffSource::Unstaged),
        [
            named("big.txt", size(None, Some(5000))),
            named("link", size(None, Some(7))),
        ]
    );
}
