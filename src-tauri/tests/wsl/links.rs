//! Repositories inside WSL opened through a symbolic link on a Windows drive, to keep every
//! repository in one folder.

use std::path::{Path, PathBuf};

use tributary_lib::actions::{self, Action, CloneOptions};
use tributary_lib::{git, repo};

use crate::{Inside, named};

/// A folder on a Windows drive with links into WSL, removed (the links, not where they lead)
/// at the end.
struct Links(PathBuf);

impl Links {
    fn new(name: &str) -> Self {
        let folder =
            std::env::temp_dir().join(format!("tributary-links-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        Links(folder)
    }

    fn to(&self, name: &str, target: &Path) -> PathBuf {
        let link = self.0.join(name);
        std::os::windows::fs::symlink_dir(target, &link)
            .expect("Windows lets administrators make links, or anyone in developer mode");
        link
    }
}

impl Drop for Links {
    fn drop(&mut self) {
        for link in std::fs::read_dir(&self.0).into_iter().flatten().flatten() {
            let _ = std::fs::remove_dir(link.path());
        }
        let _ = std::fs::remove_dir(&self.0);
    }
}

/// Opened through the link, it's the repository inside WSL, whose git runs there.
#[test]
fn opens_the_repository_where_a_link_leads() {
    let Some(distro) = named("TRIBUTARY_WSL_DISTRO") else {
        return;
    };
    let inside = Inside::repo(&distro, "linked");
    inside.sh(
        "mkdir docs && printf 'one\\n' > docs/guide.txt && git add docs \
         && git commit --quiet -m Guide \
         && printf '#!/bin/sh\\nuname -s > .git/hook-ran\\n' > .git/hooks/pre-commit \
         && chmod +x .git/hooks/pre-commit",
    );
    let links = Links::new("open");
    let link = links.to("notebook", &inside.path);

    let snapshot = repo::load(&link, 100, true).unwrap();
    let direct = repo::load(&inside.path, 100, true).unwrap();
    assert!(snapshot.path.starts_with(r"\\wsl"), "{}", snapshot.path);
    assert_eq!(snapshot.name, direct.name);
    let wsl = snapshot.wsl.expect("not seen as inside WSL");
    assert_eq!((&wsl.distro, &wsl.path), (&distro, &inside.linux));
    assert!(wsl.git.is_some());
    assert!(snapshot.worktree.is_none(), "{:?}", snapshot.worktree);

    // From a folder in it, and through a link to the folder it's in.
    let folder = repo::load(&link.join("docs"), 100, false).unwrap();
    assert_eq!(folder.path, snapshot.path);
    let all = links.to("all", inside.path.parent().unwrap());
    let within = repo::load(&all.join(&snapshot.name), 100, false).unwrap();
    assert_eq!(within.wsl.unwrap().path, inside.linux);

    // What's done with the link's path (a tab from before, fetched on its own) is done there.
    std::fs::write(link.join("a.txt"), "changed\n").unwrap();
    actions::run(
        &link,
        Action::Stage {
            paths: vec!["a.txt".into()],
        },
    )
    .unwrap();
    actions::run(
        &link,
        Action::Commit {
            message: "Through the link".into(),
            amend: false,
            no_verify: false,
        },
    )
    .unwrap();
    assert_eq!(inside.sh("git log --format=%s -1"), "Through the link");
    assert_eq!(inside.read(".git/hook-ran").trim(), "Linux");
    let ran = git::activity();
    let commit = ran
        .iter()
        .rev()
        .find(|entry| entry.args.iter().any(|arg| arg == "Through the link"))
        .expect("the commit isn't in the activity log");
    assert!(commit.folder.starts_with(r"\\wsl"), "{}", commit.folder);
}

/// A repository made in a linked folder, and one cloned into it, are made by its own git.
#[test]
fn makes_repositories_where_a_link_leads() {
    let Some(distro) = named("TRIBUTARY_WSL_DISTRO") else {
        return;
    };
    let from = Inside::repo(&distro, "link-source");
    let folder = Inside::folder(&distro, "link-target");
    let links = Links::new("make");
    let link = links.to("sources", &folder.path);

    let cloned = actions::clone_repository(
        &from.linux,
        &link,
        "cloned",
        &CloneOptions::default(),
        &|_| {},
    )
    .unwrap();
    assert_eq!(folder.sh("git -C cloned log --format=%s"), "First");
    let snapshot = repo::load(&cloned, 100, false).unwrap();
    assert_eq!(
        snapshot.wsl.unwrap().path,
        format!("{}/cloned", folder.linux)
    );

    std::fs::create_dir(link.join("made")).unwrap();
    actions::init_repository(&link.join("made")).unwrap();
    assert_eq!(
        folder.sh("git -C made rev-parse --show-toplevel"),
        format!("{}/made", folder.linux)
    );
}

/// A link to a folder on a Windows drive stays as it is, with Windows' git.
#[test]
fn leaves_links_that_stay_on_windows() {
    if named("TRIBUTARY_WSL_DISTRO").is_none() {
        return;
    }
    let links = Links::new("windows");
    let folder = std::env::temp_dir().join(format!("tributary-links-{}-plain", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    actions::init_repository(&folder).unwrap();
    let link = links.to("plain", &folder);
    let snapshot = repo::load(&link, 100, false).unwrap();
    assert!(snapshot.wsl.is_none());
    assert_eq!(PathBuf::from(&snapshot.path), link);
    std::fs::remove_dir_all(&folder).unwrap();
}
