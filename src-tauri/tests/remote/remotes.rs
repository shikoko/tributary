//! Remotes: pushing to another one, adding, renaming, repointing and removing them, and
//! settings kept in a repository.

use super::*;

#[test]
fn keeps_settings_in_a_repository() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("settings-remote.git");
    let identity = [
        ("user.name", "Maya Chen"),
        ("user.email", "maya@example.com"),
        ("commit.gpgsign", "false"),
    ];
    // Nothing there yet, even in an empty repository.
    assert!(
        settings_repo::import(remote.url())
            .unwrap_err()
            .to_string()
            .contains("no Tributary settings yet")
    );
    assert_eq!(
        settings_repo::export(remote.url(), "{\"zoom\": 1}", &identity).unwrap(),
        "Exported your settings to the repository"
    );
    assert_eq!(
        settings_repo::import(remote.url()).unwrap(),
        "{\"zoom\": 1}"
    );
    // The same again changes nothing; new ones are a new commit, beside what else is there.
    assert!(
        settings_repo::export(remote.url(), "{\"zoom\": 1}", &identity)
            .unwrap()
            .contains("already")
    );
    settings_repo::export(remote.url(), "{\"zoom\": 2}", &identity).unwrap();
    assert_eq!(
        settings_repo::import(remote.url()).unwrap(),
        "{\"zoom\": 2}"
    );
    assert_eq!(remote.git(&["rev-list", "--count", "HEAD"]), "2");
    // A link that isn't one.
    assert!(settings_repo::import("--upload-pack=evil").is_err());
}

fn push() -> Action {
    Action::Push {
        force: false,
        no_verify: false,
        overwrite: false,
    }
}

fn push_to(branch: &str, remote: &str) -> Action {
    Action::PushTo {
        branch: branch.into(),
        remote: remote.into(),
        no_verify: false,
    }
}

fn set_push_remote(branch: &str, remote: &str) -> Action {
    Action::SetPushRemote {
        branch: branch.into(),
        remote: remote.into(),
    }
}

#[test]
fn pushes_a_branch_to_another_remote_once_or_from_then_on() {
    let _turn = remote_turn();
    let origin = TempRepo::bare("push-to-origin.git");
    let fork = TempRepo::bare("push-to-fork.git");
    let mut alice = TempRepo::new("push-to-alice");
    alice.git(&["remote", "add", "origin", origin.url()]);
    alice.git(&["remote", "add", "fork", fork.url()]);
    let first = alice.commit("a.txt", "First");
    assert_eq!(run(&alice, push()).unwrap(), "Pushed main to origin");

    // Once: the other remote gets it, and main still goes with origin.
    let second = alice.commit("b.txt", "Second");
    assert_eq!(
        run(&alice, push_to("main", "fork")).unwrap(),
        "Pushed main to fork"
    );
    assert_eq!(fork.git(&["rev-parse", "main"]), second);
    assert_eq!(origin.git(&["rev-parse", "main"]), first);
    assert_eq!(
        alice.git(&["rev-parse", "--abbrev-ref", "main@{upstream}"]),
        "origin/main"
    );
    assert!(
        !alice
            .git(&["config", "--list"])
            .contains("branch.main.pushremote")
    );
    let snapshot = repo::load(alice.path(), 100, false).unwrap();
    assert!(snapshot.push_remotes.is_empty());

    // A branch that isn't checked out, and tracks nothing yet, starts tracking it there.
    alice.git(&["branch", "topic", &first]);
    assert_eq!(
        run(&alice, push_to("topic", "fork")).unwrap(),
        "Pushed topic to fork"
    );
    assert_eq!(fork.git(&["rev-parse", "topic"]), first);
    assert_eq!(
        alice.git(&["rev-parse", "--abbrev-ref", "topic@{upstream}"]),
        "fork/topic"
    );

    // From then on: Push sends main to the fork, and it still pulls from origin.
    assert_eq!(
        run(&alice, set_push_remote("main", "fork")).unwrap(),
        "main pushes to fork from now on"
    );
    assert_eq!(alice.git(&["config", "branch.main.pushRemote"]), "fork");
    let snapshot = repo::load(alice.path(), 100, false).unwrap();
    assert_eq!(
        snapshot.push_remotes.get("main").map(String::as_str),
        Some("fork")
    );
    assert_eq!(snapshot.upstream.unwrap().name, "origin/main");
    let third = alice.commit("c.txt", "Third");
    assert_eq!(run(&alice, push()).unwrap(), "Pushed main to fork");
    assert_eq!(fork.git(&["rev-parse", "main"]), third);
    assert_eq!(origin.git(&["rev-parse", "main"]), first);

    // Choosing where it would go anyway takes the setting away.
    assert_eq!(
        run(&alice, set_push_remote("main", "origin")).unwrap(),
        "main pushes to origin from now on"
    );
    assert!(
        !alice
            .git(&["config", "--list"])
            .contains("branch.main.pushremote")
    );
    assert!(
        repo::load(alice.path(), 100, false)
            .unwrap()
            .push_remotes
            .is_empty()
    );
    assert_eq!(run(&alice, push()).unwrap(), "Pushed main to origin");
    assert_eq!(origin.git(&["rev-parse", "main"]), third);

    // A branch that tracks one with another name: Push still updates that one on its own
    // remote, and takes its own name to the other remote.
    alice.git(&[
        "switch",
        "--quiet",
        "--create",
        "work",
        "--track",
        "origin/main",
    ]);
    let fourth = alice.commit("d.txt", "Fourth");
    assert_eq!(
        run(&alice, push_to("work", "origin")).unwrap(),
        "Pushed work to origin"
    );
    assert_eq!(origin.git(&["rev-parse", "main"]), fourth);
    run(&alice, set_push_remote("work", "fork")).unwrap();
    assert_eq!(run(&alice, push()).unwrap(), "Pushed work to fork");
    assert_eq!(fork.git(&["rev-parse", "work"]), fourth);
    assert_eq!(fork.git(&["rev-parse", "main"]), third);

    // Only remotes and branches there are.
    assert!(
        run(&alice, push_to("work", "nowhere"))
            .unwrap_err()
            .contains("no remote called nowhere")
    );
    assert!(
        run(&alice, push_to("gone", "fork"))
            .unwrap_err()
            .contains("no branch called gone")
    );
    assert!(
        run(&alice, set_push_remote("work", "nowhere"))
            .unwrap_err()
            .contains("no remote called nowhere")
    );
}

#[test]
fn a_branch_never_pushed_with_several_remotes_is_pushed_where_chosen() {
    let _turn = remote_turn();
    let github = TempRepo::bare("choose-github.git");
    let gitlab = TempRepo::bare("choose-gitlab.git");
    let mut repo = TempRepo::new("choose-remote");
    repo.git(&["remote", "add", "github", github.url()]);
    repo.git(&["remote", "add", "gitlab", gitlab.url()]);
    let first = repo.commit("a.txt", "First");

    // Neither is called origin, so Push can't tell which: it says where to choose.
    assert!(
        run(&repo, push())
            .unwrap_err()
            .contains("Choose one with Push to, in the menu next to Push")
    );
    assert_eq!(
        run(&repo, push_to("main", "gitlab")).unwrap(),
        "Pushed main to gitlab"
    );
    assert_eq!(gitlab.git(&["rev-parse", "main"]), first);
    assert_eq!(
        repo.git(&["rev-parse", "--abbrev-ref", "main@{upstream}"]),
        "gitlab/main"
    );

    // A branch set to push to one, but never pushed, goes there.
    repo.git(&["switch", "--quiet", "--create", "topic"]);
    let second = repo.commit("b.txt", "Second");
    repo.git(&["config", "branch.topic.pushRemote", "github"]);
    assert_eq!(run(&repo, push()).unwrap(), "Pushed topic to github");
    assert_eq!(github.git(&["rev-parse", "topic"]), second);
}

#[test]
fn pull_and_push_need_a_branch() {
    let _turn = remote_turn();
    let mut repo = TempRepo::new("detached-actions");
    let id = repo.commit("a.txt", "First");
    repo.git(&["switch", "--quiet", "--detach", &id]);
    assert!(run(&repo, Action::Pull).unwrap_err().contains("detached"));
    assert!(
        run(
            &repo,
            Action::Push {
                force: false,
                no_verify: false,
                overwrite: false,
            }
        )
        .unwrap_err()
        .contains("detached")
    );
    assert!(
        run(
            &repo,
            Action::Fetch {
                background: false,
                update_others: false
            }
        )
        .unwrap_err()
        .contains("no remotes")
    );
}

#[test]
fn adds_renames_repoints_and_removes_remotes() {
    let _turn = remote_turn();
    let mut repo = TempRepo::new("remotes");
    repo.commit("a.txt", "a");
    let origin = TempRepo::bare("remotes-origin");
    let added = run(
        &repo,
        Action::AddRemote {
            name: "origin".into(),
            url: origin.url().into(),
        },
    )
    .unwrap();
    assert_eq!(added, "Added the remote origin");
    assert!(
        run(
            &repo,
            Action::AddRemote {
                name: "origin".into(),
                url: "x".into()
            }
        )
        .unwrap_err()
        .contains("already")
    );
    assert!(
        run(
            &repo,
            Action::AddRemote {
                name: "bad name".into(),
                url: "x".into()
            }
        )
        .unwrap_err()
        .contains("can't be")
    );
    assert!(
        run(
            &repo,
            Action::AddRemote {
                name: "up".into(),
                url: "--upload-pack=evil".into()
            }
        )
        .unwrap_err()
        .contains("isn't")
    );

    // A token in an address stays out of the list (and the activity log).
    run(
        &repo,
        Action::AddRemote {
            name: "fork".into(),
            url: "https://maya:ghp_secret@github.com/maya/app.git".into(),
        },
    )
    .unwrap();
    let list = actions::remotes(repo.path()).unwrap();
    let fork = list.iter().find(|remote| remote.name == "fork").unwrap();
    assert_eq!(fork.url, "https://github.com/maya/app.git");
    assert!(fork.has_credentials);
    let logged: Vec<String> = git::activity()
        .into_iter()
        .flat_map(|entry| entry.args)
        .collect();
    assert!(
        !logged.iter().any(|arg| arg.contains("ghp_secret")),
        "{logged:?}"
    );

    run(
        &repo,
        Action::Push {
            force: false,
            no_verify: false,
            overwrite: false,
        },
    )
    .unwrap();
    assert!(repo.git(&["branch", "-r"]).contains("origin/main"));
    run(
        &repo,
        Action::RenameRemote {
            from: "origin".into(),
            to: "upstream".into(),
        },
    )
    .unwrap();
    assert!(repo.git(&["branch", "-r"]).contains("upstream/main"));
    assert_eq!(repo.git(&["config", "branch.main.remote"]), "upstream");

    run(
        &repo,
        Action::SetRemoteUrl {
            name: "upstream".into(),
            url: "https://example.com/push.git".into(),
            push: true,
        },
    )
    .unwrap();
    let upstream = actions::remotes(repo.path())
        .unwrap()
        .into_iter()
        .find(|r| r.name == "upstream")
        .unwrap();
    assert_eq!(
        upstream.push_url.as_deref(),
        Some("https://example.com/push.git")
    );
    run(
        &repo,
        Action::SetRemoteUrl {
            name: "upstream".into(),
            url: String::new(),
            push: true,
        },
    )
    .unwrap();
    let upstream = actions::remotes(repo.path())
        .unwrap()
        .into_iter()
        .find(|r| r.name == "upstream")
        .unwrap();
    assert_eq!(upstream.push_url, None);

    run(
        &repo,
        Action::RemoveRemote {
            name: "fork".into(),
        },
    )
    .unwrap();
    run(
        &repo,
        Action::RemoveRemote {
            name: "upstream".into(),
        },
    )
    .unwrap();
    assert!(actions::remotes(repo.path()).unwrap().is_empty());
    assert_eq!(repo.git(&["branch", "-r"]), "");
}
