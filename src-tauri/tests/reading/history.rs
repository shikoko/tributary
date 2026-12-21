//! Reading a repository's branches, merges and tags, in order, and what's shown of them.

use super::*;

#[test]
fn reads_branches_merges_and_tags() {
    let mut repo = TempRepo::new("merge");
    let root = repo.commit("readme.md", "Initial commit");
    repo.git(&["checkout", "--quiet", "-b", "feature"]);
    let feature = repo.commit("feature.txt", "Add feature");
    repo.git(&["checkout", "--quiet", "main"]);
    let fix = repo.commit("readme.md", "Fix readme");
    repo.clock += 60;
    repo.git(&[
        "merge",
        "--quiet",
        "--no-ff",
        "feature",
        "-m",
        "Merge feature\n\nWith a body.",
    ]);
    let merge = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["tag", "-a", "v1.0", "-m", "Release 1.0"]);

    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    let ids: Vec<&str> = snapshot.commits.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(
        ids,
        vec![
            merge.as_str(),
            fix.as_str(),
            feature.as_str(),
            root.as_str()
        ]
    );
    assert_eq!(snapshot.head_branch.as_deref(), Some("main"));
    assert_eq!(snapshot.head_commit.as_deref(), Some(merge.as_str()));
    assert_eq!(snapshot.lane_count, 2);
    assert!(!snapshot.truncated);

    let top = &snapshot.commits[0];
    assert_eq!(top.summary, "Merge feature");
    assert_eq!(top.author_name, "Test Author");
    assert_eq!(top.parents, vec![fix.clone(), feature.clone()]);
    let labels: Vec<(&str, RefKind, bool)> = top
        .refs
        .iter()
        .map(|r| (r.name.as_str(), r.kind, r.current))
        .collect();
    assert_eq!(
        labels,
        vec![
            ("main", RefKind::Branch, true),
            ("v1.0", RefKind::Tag, false)
        ]
    );
    assert_eq!(snapshot.commits[2].refs[0].name, "feature");
    assert!(!snapshot.commits[2].refs[0].current);
    assert_eq!(snapshot.commits[2].graph.column, 1);

    let details = repo::details(repo.path(), &merge).unwrap();
    assert_eq!(details.summary, "Merge feature");
    assert_eq!(details.body, "With a body.");
    assert_eq!(details.committer.email, "committer@example.com");
    let files: Vec<(&str, FileStatus)> = details
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.status))
        .collect();
    assert_eq!(files, vec![("feature.txt", FileStatus::Added)]);

    let details = repo::details(repo.path(), &fix).unwrap();
    let files: Vec<(&str, FileStatus)> = details
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.status))
        .collect();
    assert_eq!(files, vec![("readme.md", FileStatus::Modified)]);
}

#[test]
fn children_come_before_parents_even_with_skewed_clocks() {
    let mut repo = TempRepo::new("skew");
    repo.commit("a.txt", "First");
    let parent = repo.commit("b.txt", "Second");
    // A commit dated a day before its parent.
    std::fs::write(repo.path().join("c.txt"), "third").unwrap();
    repo.git(&["add", "c.txt"]);
    repo.git_at(&["commit", "--quiet", "-m", "Third"], repo.clock - 86_400);
    let child = repo.git(&["rev-parse", "HEAD"]);

    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    let child_row = snapshot.commits.iter().position(|c| c.id == child).unwrap();
    let parent_row = snapshot
        .commits
        .iter()
        .position(|c| c.id == parent)
        .unwrap();
    assert!(child_row < parent_row);
}

#[test]
fn respects_the_commit_limit() {
    let mut repo = TempRepo::new("limit");
    for i in 0..5 {
        repo.commit("file.txt", &format!("Commit {i}"));
    }
    let snapshot = repo::load(repo.path(), 3, true).unwrap();
    assert_eq!(snapshot.commits.len(), 3);
    assert!(snapshot.truncated);
    assert_eq!(snapshot.commits[0].summary, "Commit 4");
}

#[test]
fn opens_from_a_subdirectory_and_handles_detached_head() {
    let mut repo = TempRepo::new("detached");
    let first = repo.commit("a.txt", "First");
    repo.commit("a.txt", "Second");
    repo.git(&["checkout", "--quiet", "--detach", &first]);
    std::fs::create_dir_all(repo.path().join("nested/dir")).unwrap();

    let snapshot = repo::load(&repo.path().join("nested/dir"), 100, true).unwrap();
    assert_eq!(snapshot.head_branch, None);
    let head_row = snapshot.commits.iter().find(|c| c.id == first).unwrap();
    assert!(head_row.refs.iter().any(|r| r.kind == RefKind::Head));
}

#[test]
fn reports_folders_that_are_not_repositories() {
    let dir =
        std::env::temp_dir().join(format!("tributary-test-{}-not-a-repo", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let error = repo::load(&dir, 100, true).unwrap_err();
    assert!(matches!(error, Error::NotARepository { .. }), "{error}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn loads_only_the_checked_out_branch() {
    let mut repo = TempRepo::new("first-parent");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("b.txt", "feature work");
    repo.git(&["switch", "--quiet", "--create", "unrelated", "main"]);
    repo.commit("d.txt", "elsewhere");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("c.txt", "main work");
    repo.git(&["merge", "--quiet", "--no-ff", "--no-edit", "feature"]);

    let all = repo::load(repo.path(), 100, false).unwrap();
    assert_eq!(all.commits.len(), 5);
    let options = LoadOptions {
        limit: 100,
        include_status: false,
        first_parent: true,
        ..LoadOptions::default()
    };
    let own = repo::load_with(repo.path(), options).unwrap();
    let summaries: Vec<&str> = own.commits.iter().map(|c| c.summary.as_str()).collect();
    assert_eq!(
        summaries,
        vec!["Merge branch 'feature'", "main work", "base"]
    );
    assert!(own.first_parent);
    assert_eq!(own.lane_count, 1, "a straight line");
    assert_eq!(
        own.commits[0].parents.len(),
        2,
        "the merge still knows both parents"
    );
}

#[test]
fn hides_and_solos_branches() {
    let mut repo = TempRepo::new("hide");
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("b.txt", "feature work");
    repo.git(&["tag", "v1"]);
    repo.git(&["switch", "--quiet", "--create", "old", "main"]);
    repo.commit("c.txt", "old work");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("d.txt", "main work");

    let summaries = |snapshot: &repo::RepoSnapshot| -> Vec<String> {
        snapshot.commits.iter().map(|c| c.summary.clone()).collect()
    };
    let labels = |snapshot: &repo::RepoSnapshot| -> Vec<String> {
        let mut names: Vec<String> = snapshot
            .commits
            .iter()
            .flat_map(|c| c.refs.iter().map(|r| r.name.clone()))
            .collect();
        names.sort();
        names
    };

    let hidden = repo::load_with(
        repo.path(),
        LoadOptions {
            hidden: vec!["refs/heads/old".into(), "refs/heads/main".into()],
            ..options(100)
        },
    )
    .unwrap();
    assert!(!summaries(&hidden).contains(&"old work".to_owned()));
    assert_eq!(
        labels(&hidden),
        vec!["feature", "main", "v1"],
        "the checked-out branch stays"
    );
    assert_eq!(hidden.hidden_refs.len(), 1);
    assert_eq!(hidden.hidden_refs[0].name, "old");
    assert_eq!(hidden.hidden_refs[0].kind, RefKind::Branch);

    let solo = repo::load_with(
        repo.path(),
        LoadOptions {
            solo: vec!["refs/heads/feature".into()],
            ..options(100)
        },
    )
    .unwrap();
    assert_eq!(
        summaries(&solo),
        vec!["main work", "feature work", "base"],
        "the soloed branch and the checked-out one"
    );
    assert_eq!(labels(&solo), vec!["feature", "main"]);
    let hidden_names: Vec<&str> = solo.hidden_refs.iter().map(|r| r.name.as_str()).collect();
    assert_eq!(hidden_names, vec!["old", "v1"]);
}

#[test]
fn reports_commit_times_identity_links_and_fetch_time() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("links-remote.git");
    let mut repo = TempRepo::new("links");
    with_identity(&repo);
    repo.git(&["remote", "add", "origin", remote.url()]);
    repo.commit("a.txt", "First");
    repo.git(&["push", "--quiet", "origin", "main"]);

    let before = repo::load(repo.path(), 100, false).unwrap();
    assert_eq!(before.last_fetched, None);
    assert!(
        before.web_remotes.is_empty(),
        "a local path has no web page"
    );
    let user = before.user.as_ref().unwrap();
    assert_eq!(user.email.as_deref(), Some("committer@example.com"));
    assert_eq!(before.commits[0].commit_time, before.commits[0].time);

    run(
        &repo,
        Action::Fetch {
            background: false,
            update_others: false,
        },
    )
    .unwrap();
    repo.git(&[
        "remote",
        "set-url",
        "origin",
        "git@github.com:owner/repo.git",
    ]);
    let after = repo::load(repo.path(), 100, false).unwrap();
    assert!(after.last_fetched.is_some());
    assert_eq!(after.web_remotes.len(), 1);
    assert_eq!(after.web_remotes[0].name, "origin");
    assert_eq!(after.web_remotes[0].url, "https://github.com/owner/repo");
}

#[test]
fn lists_what_moved_head_and_what_arrived_on_branches() {
    let mut repo = TempRepo::new("reflog");
    with_identity(&repo);
    let first = repo.commit("a.txt", "First");
    let lost = repo.commit("b.txt", "Soon lost");
    repo.git(&["reset", "--quiet", "--hard", &first]);

    let entries = repo::reflog(repo.path(), 10).unwrap();
    assert!(
        entries[0].message.starts_with("reset: moving to"),
        "{:?}",
        entries[0]
    );
    assert_eq!(entries[0].previous.as_deref(), Some(lost.as_str()));
    assert!(
        entries
            .iter()
            .any(|entry| entry.id == lost && entry.summary == "Soon lost")
    );
    assert_eq!(repo::reflog(repo.path(), 1).unwrap().len(), 1);

    // Commits between two points, for "new commits" notices.
    let mut other = TempRepo::new("reflog-between");
    with_identity(&other);
    let start = other.commit("a.txt", "Start");
    other.commit("b.txt", "One");
    other.commit("c.txt", "Two");
    let end = head(&other);
    let news = repo::commits_between(other.path(), &start, &end).unwrap();
    assert_eq!(news.count, 2);
    assert_eq!(news.authors, vec!["Test Author"]);
}

#[test]
fn reports_where_remote_branches_are() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("state-remote.git");
    let mut alice = TempRepo::new("state-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    let tip = alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "-u", "origin", "main"]);
    let state = repo::remote_state(alice.path()).unwrap();
    assert_eq!(state.tips.get("origin/main"), Some(&tip));
    assert_eq!(state.upstream.as_deref(), Some("origin/main"));
    assert_eq!(state.remotes, vec!["origin"]);
}
