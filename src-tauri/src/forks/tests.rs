use super::*;

pub(crate) fn fork_at(url: &str) -> Fork {
    Fork {
        forge: ForkForge::GitLab,
        server: "gitlab.com".into(),
        site: "GitLab".into(),
        id: 2,
        owner: "rosa-bell".into(),
        name: "notebook-sync".into(),
        branch: "main".into(),
        private: false,
        url: String::new(),
        git_url: url.into(),
        pushed: None,
        compare_url: String::new(),
        sync_by: SyncBy::Git,
        parent: ForkParent {
            id: 1,
            owner: "mayachen".into(),
            name: "notebook-sync".into(),
            branch: "main".into(),
            url: String::new(),
            git_url: String::new(),
        },
    }
}

/// Run git in `at`, as Maya, returning what it printed.
fn git(at: &std::path::Path, args: &[&str]) -> String {
    let out = std::process::Command::new("git")
        .args(args)
        .current_dir(at)
        .env("GIT_AUTHOR_NAME", "Maya Chen")
        .env("GIT_AUTHOR_EMAIL", "maya@example.com")
        .env("GIT_COMMITTER_NAME", "Maya Chen")
        .env("GIT_COMMITTER_EMAIL", "maya@example.com")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

/// A commit on top of `parent` (or a first one), in the work repository at `work`.
fn commit(work: &std::path::Path, parent: Option<&str>, message: &str) -> String {
    let tree = git(work, &["write-tree"]);
    let mut args = vec!["commit-tree", tree.as_str(), "-m", message];
    if let Some(parent) = parent {
        args.extend(["-p", parent]);
    }
    git(work, &args)
}

#[test]
fn syncs_a_fork_with_git_only_when_it_has_nothing_of_its_own() {
    let dir = scratch_folder();
    let (work, original, copy) = (
        dir.join("work"),
        dir.join("original.git"),
        dir.join("fork.git"),
    );
    for repo in [&original, &copy] {
        std::fs::create_dir_all(repo).unwrap();
        git(repo, &["init", "--bare", "--quiet"]);
    }
    std::fs::create_dir_all(&work).unwrap();
    git(&work, &["init", "--quiet"]);
    let push = |repo: &std::path::Path, commit: &str| {
        git(
            &work,
            &[
                "push",
                "--quiet",
                "--force",
                &repo.to_string_lossy(),
                &format!("{commit}:refs/heads/main"),
            ],
        );
    };
    let first = commit(&work, None, "First");
    push(&original, &first);
    push(&copy, &first);
    let second = commit(&work, Some(&first), "Second");
    push(&original, &second);

    let mut fork = fork_at(&copy.to_string_lossy());
    fork.parent.git_url = original.to_string_lossy().into_owned();
    let sync = |name: &str| {
        let folder = dir.join(name);
        std::fs::create_dir_all(&folder).unwrap();
        sync_in(&folder, &fork).unwrap()
    };
    // Behind, with nothing of its own: it moves on to the original's commit.
    assert_eq!(sync("a").outcome, SyncOutcome::FastForward);
    assert_eq!(git(&copy, &["rev-parse", "main"]), second);
    assert_eq!(sync("b").outcome, SyncOutcome::UpToDate);
    // With a commit of its own, it's left as it is.
    let own = commit(&work, Some(&second), "Its own");
    push(&copy, &own);
    push(&original, &commit(&work, Some(&second), "Third"));
    let refused = sync("c");
    assert_eq!(refused.outcome, SyncOutcome::Refused);
    assert!(
        refused.message.contains("commits of its own"),
        "{}",
        refused.message
    );
    assert_eq!(git(&copy, &["rev-parse", "main"]), own);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn compares_a_fork_with_its_original_with_git() {
    let dir = scratch_folder();
    let (work, original, copy) = (
        dir.join("work"),
        dir.join("original.git"),
        dir.join("fork.git"),
    );
    for repo in [&original, &copy] {
        std::fs::create_dir_all(repo).unwrap();
        git(repo, &["init", "--bare", "--quiet"]);
    }
    std::fs::create_dir_all(&work).unwrap();
    git(&work, &["init", "--quiet"]);
    let push = |repo: &std::path::Path, commit: &str| {
        git(
            &work,
            &[
                "push",
                "--quiet",
                "--force",
                &repo.to_string_lossy(),
                &format!("{commit}:refs/heads/main"),
            ],
        );
    };
    let first = commit(&work, None, "First");
    push(&original, &first);
    push(&copy, &first);

    let mut fork = fork_at(&copy.to_string_lossy());
    fork.forge = ForkForge::Bitbucket;
    fork.parent.git_url = original.to_string_lossy().into_owned();
    let status = |name: &str| {
        let folder = dir.join(name);
        std::fs::create_dir_all(&folder).unwrap();
        status_in(&folder, &fork).unwrap()
    };
    let same = status("a");
    assert_eq!((same.new, same.own, same.commits.len()), (0, 0, 0));

    // Two new commits on the original, and one of the fork's own.
    let second = commit(&work, Some(&first), "Second\n\nWhy it changed.");
    let third = commit(&work, Some(&second), "Third");
    push(&original, &third);
    push(&copy, &commit(&work, Some(&first), "Its own"));
    let behind = status("b");
    assert_eq!((behind.new, behind.own), (2, 1));
    let summaries: Vec<_> = behind.commits.iter().map(|c| c.summary.as_str()).collect();
    assert_eq!(summaries, ["Third", "Second"]);
    assert_eq!(behind.commits[0].id, third);
    assert_eq!(
        (
            behind.commits[0].author.as_str(),
            behind.commits[0].email.as_str()
        ),
        ("Maya Chen", "maya@example.com")
    );
    assert!(
        behind.commits[0].date.starts_with("20"),
        "{}",
        behind.commits[0].date
    );

    // A branch that isn't there says which repository it couldn't fetch.
    fork.branch = "gone".into();
    let folder = dir.join("c");
    std::fs::create_dir_all(&folder).unwrap();
    let error = status_in(&folder, &fork).unwrap_err().to_string();
    assert!(
        error.contains("Git couldn't fetch rosa-bell/notebook-sync"),
        "{error}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn says_what_a_servers_listing_came_to() {
    let signed_out = listed(ForkForge::GitLab, "gitlab.com", "GitLab", Ok(None));
    assert!(!signed_out.signed_in && signed_out.forks.is_empty() && signed_out.error.is_none());
    let failed = listed(
        ForkForge::GitLab,
        "gitlab.com",
        "GitLab",
        Err("GitLab said no.".into()),
    );
    assert_eq!(failed.error.as_deref(), Some("GitLab said no."));
    let mut b = fork_at("b");
    b.name = "Beta".into();
    let mut a = fork_at("a");
    a.name = "alpha".into();
    let sorted = listed(
        ForkForge::GitLab,
        "gitlab.com",
        "GitLab",
        Ok(Some(vec![b, a])),
    );
    assert_eq!(sorted.forks[0].name, "alpha");
}
