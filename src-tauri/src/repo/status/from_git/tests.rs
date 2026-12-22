use std::fs;
use std::path::Path;
use std::process::Command;

use super::*;
use crate::repo::status::{WorktreeStatus, changes as listed_by_gix, completed};

/// A repository in a temporary folder of its own, removed at the end.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let folder =
            std::env::temp_dir().join(format!("tributary-status-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        let folder = Folder(folder);
        folder.git(&["init", "--quiet", "--initial-branch=main"]);
        folder
    }

    /// git in the folder, without this computer's own settings. Whether it worked. Listing the
    /// changes can leave the index being refreshed in the background, with its lock held: this
    /// waits for that, as Tributary's own commands do.
    fn git_in(folder: &Path, args: &[&str]) -> bool {
        Git::find(folder.to_owned()).unwrap().wait_for_index();
        let output = Command::new("git")
            .arg("-C")
            .arg(folder)
            .args(["-c", "user.name=Maya", "-c", "user.email=maya@example.com"])
            .args([
                "-c",
                "protocol.file.allow=always",
                "-c",
                "core.autocrlf=false",
            ])
            .args(args)
            .env("GIT_CONFIG_GLOBAL", "")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .output()
            .unwrap();
        output.status.success()
    }

    fn git(&self, args: &[&str]) {
        assert!(Self::git_in(&self.0, args), "git {args:?}");
    }

    fn write(&self, file: &str, text: &str) {
        let path = self.0.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn commit(&self, message: &str) {
        self.git(&["add", "--all"]);
        self.git(&["commit", "--quiet", "--message", message]);
    }

    /// The changes, as listed by git and by gix.
    fn both(&self) -> [Vec<String>; 2] {
        let repo = crate::repo::open_at(&self.0).unwrap();
        let git = Git::find(repo.workdir().unwrap().to_owned()).unwrap();
        [changes(&repo, &git.in_background()), listed_by_gix(&repo)]
            .map(|listed| told(completed(&repo, listed.unwrap())))
    }

    /// The changes, after checking that git and gix list the same ones.
    fn changes(&self) -> Vec<String> {
        let [git, gix] = self.both();
        assert_eq!(git, gix, "git's list isn't gix's");
        git
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Each change in words: "staged Renamed new.txt from old.txt".
fn told(status: Option<WorktreeStatus>) -> Vec<String> {
    let Some(status) = status else {
        return Vec::new();
    };
    let tell = |side: &str, change: &FileChange| {
        let from = change
            .old_path
            .as_ref()
            .map(|path| format!(" from {path}"))
            .unwrap_or_default();
        format!("{side} {:?} {}{from}", change.status, change.path)
    };
    status
        .staged
        .iter()
        .map(|change| tell("staged", change))
        .chain(
            status
                .unstaged
                .iter()
                .map(|change| tell("unstaged", change)),
        )
        .collect()
}

#[test]
fn lists_what_gix_lists() {
    let folder = Folder::new("kinds");
    for file in ["both", "deleted", "gone", "modified", "staged", "same"] {
        folder.write(&format!("{file}.txt"), &format!("{file}\n"));
    }
    folder.write("old name.txt", "one\ntwo\nthree\nfour\n");
    folder.commit("First");
    // Written again as it was: it has to be read to tell, and the index is refreshed after.
    folder.write("same.txt", "same\n");
    assert_eq!(folder.changes(), Vec::<String>::new());

    folder.write("both.txt", "staged\n");
    folder.write("staged.txt", "changed\n");
    folder.git(&["add", "both.txt", "staged.txt"]);
    folder.write("both.txt", "and changed again\n");
    folder.write("modified.txt", "changed\n");
    fs::remove_file(folder.0.join("deleted.txt")).unwrap();
    folder.git(&["rm", "--quiet", "gone.txt"]);
    folder.git(&["mv", "old name.txt", "new name.txt"]);
    folder.write("added.txt", "new\n");
    folder.git(&["add", "added.txt"]);
    folder.write("intended.txt", "new\n");
    folder.git(&["add", "--intent-to-add", "intended.txt"]);
    folder.write("untracked été.txt", "new\n");
    folder.write("Art/Sketches/hero.txt", "new\n");
    folder.write("Art/tavern.txt", "new\n");
    assert_eq!(
        folder.changes(),
        [
            "staged Added added.txt",
            "staged Modified both.txt",
            "staged Deleted gone.txt",
            "staged Renamed new name.txt from old name.txt",
            "staged Modified staged.txt",
            "unstaged Untracked Art/Sketches/hero.txt",
            "unstaged Untracked Art/tavern.txt",
            "unstaged Modified both.txt",
            "unstaged Deleted deleted.txt",
            "unstaged Added intended.txt",
            "unstaged Modified modified.txt",
            "unstaged Untracked untracked été.txt",
        ]
    );
}

#[test]
fn lists_files_with_conflicts_once() {
    let folder = Folder::new("conflicts");
    folder.write("both.txt", "one\n");
    folder.write("removed.txt", "one\n");
    folder.commit("First");
    folder.git(&["switch", "--quiet", "--create", "theirs"]);
    folder.write("both.txt", "theirs\n");
    folder.write("removed.txt", "theirs\n");
    folder.write("new.txt", "theirs\n");
    folder.commit("Theirs");
    folder.git(&["switch", "--quiet", "main"]);
    folder.write("both.txt", "ours\n");
    folder.write("new.txt", "ours\n");
    fs::remove_file(folder.0.join("removed.txt")).unwrap();
    folder.commit("Ours");
    assert!(!Folder::git_in(&folder.0, &["merge", "theirs"]));
    assert_eq!(
        folder.changes(),
        [
            "unstaged Conflicted both.txt",
            "unstaged Conflicted new.txt",
            "unstaged Conflicted removed.txt",
        ]
    );
}

#[test]
fn keeps_repositories_and_huge_folders_whole() {
    let folder = Folder::new("whole");
    folder.write("a.txt", "one\n");
    folder.commit("First");
    fs::create_dir_all(folder.0.join("tools/inner")).unwrap();
    let inner = folder.0.join("tools/inner");
    assert!(Folder::git_in(&inner, &["init", "--quiet"]));
    folder.write("tools/inner/a.txt", "one\n");
    assert!(Folder::git_in(&inner, &["add", "a.txt"]));
    assert!(Folder::git_in(
        &inner,
        &["commit", "--quiet", "--message", "Inner"]
    ));
    for number in 0..=crate::repo::NEW_FOLDER_FILES_LISTED {
        folder.write(&format!("Renders/{number}.txt"), "");
    }
    let listed = folder.changes();
    assert!(listed.contains(&"unstaged Untracked Renders/".to_owned()));
    assert!(
        listed.contains(&"unstaged Untracked tools/inner/".to_owned()),
        "{listed:?}"
    );
    assert_eq!(listed.len(), 2, "{listed:?}");
}

#[test]
fn lists_submodules_at_another_commit_only() {
    let library = Folder::new("library");
    library.write("a.txt", "one\n");
    library.commit("First");
    let folder = Folder::new("submodules");
    let from = library.0.display().to_string();
    folder.git(&["submodule", "--quiet", "add", &from, "library"]);
    folder.commit("Add the library");
    let inside = folder.0.join("library");
    // Changed files in it don't count.
    fs::write(inside.join("a.txt"), "changed\n").unwrap();
    assert_eq!(folder.changes(), Vec::<String>::new());
    assert!(Folder::git_in(
        &inside,
        &["commit", "--quiet", "--all", "--message", "Second"]
    ));
    assert_eq!(folder.changes(), ["unstaged Modified library"]);
    folder.git(&["add", "library"]);
    assert_eq!(folder.changes(), ["staged Modified library"]);
}

#[test]
fn reads_what_git_prints() {
    let listed =
        parse("MM both.txt\0R  new.txt\0old.txt\0 T link\0?? Art/\0UU fight.txt\0!! junk\0");
    assert_eq!(
        told(Some(listed.status)),
        [
            "staged Modified both.txt",
            "staged Renamed new.txt from old.txt",
            "unstaged Modified both.txt",
            "unstaged Modified link",
            "unstaged Untracked Art/",
        ]
    );
    assert_eq!(told(Some(parse("").status)), Vec::<String>::new());
}
