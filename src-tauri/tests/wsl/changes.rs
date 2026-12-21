//! The uncommitted changes of a repository inside WSL.

use tributary_lib::actions::Action;
use tributary_lib::repo;

use crate::{Inside, named};

/// The uncommitted changes are the ones the distribution's git lists, and reading them leaves
/// nothing in the activity log.
#[test]
fn lists_uncommitted_changes() {
    let Some(distro) = named("TRIBUTARY_WSL_DISTRO") else {
        return;
    };
    let repo = Inside::repo(&distro, "changes");
    let list = || -> Vec<String> {
        let Some(changes) = repo::uncommitted_changes(&repo.path).unwrap() else {
            return Vec::new();
        };
        let tell = |side: &str, change: &repo::FileChange| {
            let from = change.old_path.as_deref().unwrap_or("-");
            format!("{side} {:?} {} {from}", change.status, change.path)
        };
        changes
            .staged
            .iter()
            .map(|change| tell("staged", change))
            .chain(
                changes
                    .unstaged
                    .iter()
                    .map(|change| tell("unstaged", change)),
            )
            .collect()
    };
    assert_eq!(list(), Vec::<String>::new());

    repo.sh("printf 'a\nb\nc\n' > old.txt && printf 'x\n' > gone.txt \
             && printf '#!/bin/sh\n' > run.sh && chmod +x run.sh \
             && git add . && git commit --quiet -m More");
    // A file Linux says can be run, and one only touched, haven't changed.
    repo.sh("touch a.txt");
    assert_eq!(list(), Vec::<String>::new());

    repo.sh(
        "git mv old.txt 'new name.txt' && rm gone.txt && mkdir -p docs/deep \
             && printf 'one\n' > docs/deep/new.txt && printf 'changed\n' > a.txt",
    );
    assert_eq!(
        list(),
        [
            "staged Renamed new name.txt old.txt",
            "unstaged Modified a.txt -",
            "unstaged Untracked docs/deep/new.txt -",
            "unstaged Deleted gone.txt -",
        ]
    );
    repo.run(Action::Stage {
        paths: vec!["a.txt".into()],
    });
    assert!(list().contains(&"staged Modified a.txt -".to_owned()));
    // The same as when the whole repository is loaded.
    let snapshot = repo::load(&repo.path, 100, true).unwrap();
    assert_eq!(snapshot.worktree.unwrap().staged.len(), 2);

    repo.sh("git reset --quiet --hard && git clean --quiet -fd \
             && git switch --quiet --create theirs && printf 'theirs\n' > a.txt \
             && git commit --quiet --all -m Theirs && git switch --quiet main \
             && printf 'ours\n' > a.txt && git commit --quiet --all -m Ours \
             && ! git merge theirs > /dev/null");
    assert_eq!(list(), ["unstaged Conflicted a.txt -"]);
}
