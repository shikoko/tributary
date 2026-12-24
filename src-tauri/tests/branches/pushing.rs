//! Tags, and pushing the tags and branches a remote lacks.

use super::*;

#[test]
fn creates_pushes_deletes_and_restores_tags() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("tags-remote.git");
    let mut repo = TempRepo::new("tags");
    with_identity(&repo);
    repo.git(&["remote", "add", "origin", remote.url()]);
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("b.txt", "Second");

    run(
        &repo,
        Action::CreateTag {
            name: "v1".into(),
            id: first.clone(),
            message: None,
        },
    )
    .unwrap();
    run(
        &repo,
        Action::CreateTag {
            name: "v2".into(),
            id: second.clone(),
            message: Some("Release two".into()),
        },
    )
    .unwrap();
    assert_eq!(repo.git(&["rev-parse", "v1^{commit}"]), first);
    assert_eq!(repo.git(&["cat-file", "-t", "v2"]), "tag");
    for (name, error) in [
        ("v1", "already exists"),
        ("bad name", "isn't a valid"),
        ("-x", "isn't a valid"),
    ] {
        let result = run(
            &repo,
            Action::CreateTag {
                name: name.into(),
                id: first.clone(),
                message: None,
            },
        );
        assert!(result.unwrap_err().contains(error), "{name}");
    }

    let snapshot = repo::load(repo.path(), 100, false).unwrap();
    let v2 = snapshot.commits[0]
        .refs
        .iter()
        .find(|r| r.name == "v2")
        .unwrap();
    let tag_object = v2
        .target
        .clone()
        .expect("annotated tags know their tag object");
    assert_eq!(tag_object, repo.git(&["rev-parse", "v2"]));
    let v1 = snapshot.commits[1]
        .refs
        .iter()
        .find(|r| r.name == "v1")
        .unwrap();
    assert_eq!(v1.target, None);

    run(
        &repo,
        Action::PushTag {
            name: "v2".into(),
            remote: None,
        },
    )
    .unwrap();
    assert_eq!(remote.git(&["tag", "--list"]), "v2");
    run(
        &repo,
        Action::DeleteRemoteTag {
            name: "v2".into(),
            remote: "origin".into(),
        },
    )
    .unwrap();
    assert_eq!(remote.git(&["tag", "--list"]), "");

    run(&repo, Action::DeleteTag { name: "v2".into() }).unwrap();
    assert!(run(&repo, Action::DeleteTag { name: "v2".into() }).is_err());
    run(
        &repo,
        Action::RestoreTag {
            name: "v2".into(),
            id: tag_object.clone(),
        },
    )
    .unwrap();
    assert_eq!(
        repo.git(&["rev-parse", "v2"]),
        tag_object,
        "the same annotated tag is back"
    );
    assert_eq!(
        repo.git(&["tag", "--list", "--format=%(contents:subject)", "v2"]),
        "Release two"
    );
}

#[test]
fn lists_the_tags_a_remote_lacks_and_pushes_the_chosen_ones() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("tags-to-push-remote.git");
    let mut repo = TempRepo::new("tags-to-push");
    with_identity(&repo);
    repo.git(&["remote", "add", "origin", remote.url()]);
    repo.commit("a.txt", "First");
    repo.git(&["tag", "v1"]);
    let released = repo.commit("b.txt", "Release two");
    repo.git(&["tag", "-a", "v2", "-m", "Version two"]);
    repo.git(&["push", "--quiet", "origin", "main"]);
    // v1 is on origin already; v3 is on a commit origin hasn't got.
    repo.git(&["push", "--quiet", "origin", "v1"]);
    repo.git(&["checkout", "--quiet", "-b", "idea"]);
    let idea = repo.commit("c.txt", "Try an idea");
    repo.git(&["tag", "v3"]);
    // origin has an "old" tag that's on another commit here.
    repo.git(&["push", "--quiet", "origin", "v1:refs/tags/old"]);
    repo.git(&["tag", "old", &released]);

    let found = actions::tags_to_push(repo.path(), None).unwrap();
    assert_eq!(found.remote, "origin");
    let listed: Vec<(&str, &str, Option<&str>)> = found
        .tags
        .iter()
        .map(|tag| (tag.name.as_str(), tag.id.as_str(), tag.on_remote.as_deref()))
        .collect();
    assert_eq!(
        listed,
        vec![
            ("v3", idea.as_str(), None),
            ("v2", released.as_str(), Some("origin/main")),
        ],
        "newest first; v1 isn't offered, as origin has it"
    );
    assert_eq!(
        found.tags[1].summary, "Release two",
        "the commit's, not the tag's"
    );
    assert_eq!(found.different, vec!["old".to_string()]);

    assert_eq!(
        run(
            &repo,
            Action::PushTags {
                names: vec!["v2".into(), "v3".into()],
                remote: "origin".into(),
            },
        )
        .unwrap(),
        "Pushed tags v2 and v3 to origin"
    );
    assert_eq!(remote.git(&["tag", "--list"]), "old\nv1\nv2\nv3");
    assert!(
        actions::tags_to_push(repo.path(), None)
            .unwrap()
            .tags
            .is_empty()
    );
    assert!(
        run(
            &repo,
            Action::PushTags {
                names: vec!["nope".into()],
                remote: "origin".into(),
            },
        )
        .is_err()
    );
}

#[test]
fn lists_the_branches_a_remote_lacks_and_pushes_the_chosen_ones() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("branches-to-push-remote.git");
    let mut repo = TempRepo::new("branches-to-push");
    with_identity(&repo);
    repo.git(&["remote", "add", "origin", remote.url()]);
    repo.commit("a.txt", "First");
    repo.git(&["push", "--quiet", "-u", "origin", "main"]);
    // feature: on origin, then two commits ahead of it.
    repo.git(&["checkout", "--quiet", "-b", "feature"]);
    repo.git(&["push", "--quiet", "-u", "origin", "feature"]);
    repo.commit("b.txt", "Feature one");
    repo.commit("c.txt", "Feature two");
    // done: on origin as it is here, so nothing to push.
    repo.git(&["branch", "done", "origin/feature"]);
    repo.git(&["push", "--quiet", "-u", "origin", "done"]);
    // idea: never pushed, with a commit of its own.
    repo.git(&["checkout", "--quiet", "-b", "idea", "main"]);
    repo.commit("d.txt", "Try an idea");
    // main: a teammate's commit on origin, and one here: behind and ahead, so refused.
    repo.git(&["checkout", "--quiet", "-b", "teammate", "main"]);
    repo.commit("e.txt", "Teammate's");
    repo.git(&["push", "--quiet", "origin", "teammate:main"]);
    repo.git(&["checkout", "--quiet", "main"]);
    repo.git(&["branch", "--quiet", "-D", "teammate"]);
    repo.git(&["fetch", "--quiet", "origin"]);
    repo.commit("f.txt", "Mine");

    let found = actions::branches_to_push(repo.path(), None).unwrap();
    assert_eq!(found.remote, "origin");
    let mut listed: Vec<(&str, Option<&str>, u32, &str)> = found
        .branches
        .iter()
        .map(|branch| {
            (
                branch.name.as_str(),
                branch.on_remote.as_deref(),
                branch.ahead,
                branch.summary.as_str(),
            )
        })
        .collect();
    listed.sort();
    assert_eq!(
        listed,
        vec![
            ("feature", Some("origin/feature"), 2, "Feature two"),
            ("idea", None, 1, "Try an idea"),
        ],
        "done isn't offered, having nothing to push"
    );
    assert_eq!(found.behind, vec!["main".to_string()]);

    assert_eq!(
        run(
            &repo,
            Action::PushBranches {
                names: vec!["feature".into(), "idea".into()],
                remote: "origin".into(),
                remembered: vec![],
            },
        )
        .unwrap(),
        "Pushed branches feature and idea to origin"
    );
    assert_eq!(
        remote.git(&["for-each-ref", "--format=%(refname:strip=2)", "refs/heads"]),
        "done\nfeature\nidea\nmain"
    );
    assert_eq!(
        repo.git(&["rev-parse", "feature"]),
        remote.git(&["rev-parse", "feature"])
    );
    // A branch pushed for the first time tracks the one it made.
    assert_eq!(
        repo.git(&["rev-parse", "--abbrev-ref", "idea@{upstream}"]),
        "origin/idea"
    );
    let after = actions::branches_to_push(repo.path(), None).unwrap();
    assert!(after.branches.is_empty());
    assert_eq!(after.behind, vec!["main".to_string()]);
    assert!(
        run(
            &repo,
            Action::PushBranches {
                names: vec!["nope".into()],
                remote: "origin".into(),
                remembered: vec![],
            },
        )
        .is_err()
    );
}
