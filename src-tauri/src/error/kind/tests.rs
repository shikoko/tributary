use super::*;

/// git's messages for the failures recognised here, as git words them.
const FETCH_FIRST: &str = "To github.com:shikoko/notebook.git
 ! [rejected]        main -> main (fetch first)
error: failed to push some refs to 'github.com:shikoko/notebook.git'
hint: Updates were rejected because the remote contains work that you do not
hint: have locally.";
const STALE: &str = "To https://github.com/shikoko/notebook.git
 ! [rejected]        HEAD -> feat/environment-materials (stale info)
error: failed to push some refs to 'https://github.com/shikoko/notebook.git'";
const NOT_FF: &str = "hint: Diverging branches can't be fast-forwarded, you need to either:
fatal: Not possible to fast-forward, aborting.";
const PROTECTED: &str = "remote: error: GH006: Protected branch update failed for refs/heads/main.
To github.com:shikoko/notebook.git
 ! [remote rejected] main -> main (protected branch hook declined)";
const LARGE: &str = "remote: error: File assets/hall.psd is 120.00 MB; this exceeds GitHub's file size limit of 100.00 MB
remote: error: GH001: Large files detected. You may want to try Git Large File Storage.
To github.com:shikoko/notebook.git
 ! [remote rejected] main -> main (pre-receive hook declined)";
const OFFLINE: &str = "fatal: unable to access 'https://github.com/shikoko/notebook.git/': Could not resolve host: github.com";
const LOCAL_CHANGES: &str =
    "error: Your local changes to the following files would be overwritten by checkout:
\tREADME.md
\tsrc/main.rs
Please commit your changes or stash them before you switch branches.
Aborting";
const UNTRACKED: &str =
    "error: The following untracked working tree files would be overwritten by checkout:
\tnotes.txt
Please move or remove them before you switch branches.
Aborting";
const GONE: &str = "Your configuration specifies to merge with the ref 'refs/heads/master'
from the remote, but no such ref was fetched.";

#[test]
fn knows_a_rejected_push_and_whose_branch() {
    assert_eq!(
        classify(FETCH_FIRST),
        Some(ErrorKind::PushRejected {
            branch: "main".into()
        })
    );
    assert_eq!(
        classify(STALE),
        Some(ErrorKind::StaleLease {
            branch: "feat/environment-materials".into()
        })
    );
    // A tag that's there already isn't a branch with others' commits.
    assert_eq!(
        classify(" ! [rejected]        v1.0 -> v1.0 (already exists)"),
        None
    );
}

#[test]
fn knows_the_hosts_answers() {
    assert_eq!(
        classify(PROTECTED),
        Some(ErrorKind::Protected {
            host: Some("github.com".into())
        })
    );
    assert_eq!(
        classify(LARGE),
        Some(ErrorKind::TooLarge {
            file: Some("assets/hall.psd".into()),
            host: Some("github.com".into())
        })
    );
    assert_eq!(
        classify(OFFLINE),
        Some(ErrorKind::Unreachable {
            host: Some("github.com".into())
        })
    );
    assert_eq!(
        classify("fatal: Authentication failed for 'https://gitlab.com/team/game.git/'"),
        Some(ErrorKind::SignIn {
            host: Some("gitlab.com".into()),
            ssh: false
        })
    );
    assert_eq!(
        classify(
            "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository."
        ),
        Some(ErrorKind::SignIn {
            host: Some("github.com".into()),
            ssh: true
        })
    );
    assert_eq!(
        classify(
            "remote: Repository not found.\nfatal: repository 'https://github.com/team/gone.git/' not found"
        ),
        Some(ErrorKind::RepositoryNotFound {
            host: Some("github.com".into())
        })
    );
    // The app's own words about credentials, before git's.
    assert_eq!(
        classify(
            "Git needs your credentials for this remote, and couldn't ask for them.\n\n\
             fatal: could not read Username for 'https://gitlab.com': terminal prompts disabled"
        ),
        Some(ErrorKind::SignIn {
            host: Some("gitlab.com".into()),
            ssh: false
        })
    );
    assert_eq!(
        classify(
            "remote: error: File Content/Maps/Tavern.umap is 142.31 MB; this exceeds GitHub's \
             file size limit of 100.00 MB\nremote: error: GH001: Large files detected."
        ),
        Some(ErrorKind::TooLarge {
            file: Some("Content/Maps/Tavern.umap".into()),
            host: None
        })
    );
    assert_eq!(
        classify("fatal: the remote end hung up unexpectedly"),
        Some(ErrorKind::ConnectionDropped { host: None })
    );
}

#[test]
fn knows_changes_in_the_way_and_counts_them() {
    assert_eq!(
        classify(LOCAL_CHANGES),
        Some(ErrorKind::ChangesInTheWay {
            files: 2,
            untracked: false
        })
    );
    assert_eq!(
        classify(UNTRACKED),
        Some(ErrorKind::ChangesInTheWay {
            files: 1,
            untracked: true
        })
    );
    assert_eq!(
        classify("error: cannot pull with rebase: You have unstaged changes."),
        Some(ErrorKind::ChangesInTheWay {
            files: 0,
            untracked: false
        })
    );
}

#[test]
fn knows_the_rest() {
    assert_eq!(
        classify(GONE),
        Some(ErrorKind::UpstreamGone {
            branch: "master".into()
        })
    );
    assert_eq!(classify(NOT_FF), Some(ErrorKind::NotFastForward));
    assert_eq!(
        classify("There is no tracking information for the current branch."),
        Some(ErrorKind::NoUpstream)
    );
    assert_eq!(
        classify("fatal: Unable to create '/work/notebook/.git/index.lock': File exists."),
        Some(ErrorKind::IndexLocked)
    );
    assert_eq!(
        classify("fatal: refusing to merge unrelated histories"),
        Some(ErrorKind::UnrelatedHistories)
    );
    assert_eq!(
        classify("error: unable to write file x: No space left on device"),
        Some(ErrorKind::DiskFull)
    );
    assert_eq!(
        classify("git: 'lfs' is not a git command. See 'git --help'."),
        Some(ErrorKind::NoLfs)
    );
    assert_eq!(
        classify("error: the branch 'art/barber' is not fully merged."),
        Some(ErrorKind::NotFullyMerged)
    );
    assert_eq!(
        classify("fatal: 'art/barber' is already used by worktree at '/work/barber'"),
        Some(ErrorKind::CheckedOutElsewhere {
            path: "/work/barber".into()
        })
    );
    assert_eq!(classify("pick-target already has the commit"), None);
    assert_eq!(classify("fatal: not a git repository"), None);
}

#[test]
fn finds_the_host_in_any_kind_of_address() {
    assert_eq!(
        host("To github.com:team/game.git").as_deref(),
        Some("github.com")
    );
    assert_eq!(
        host("To ssh://git@gitlab.example.com:2222/team/game.git").as_deref(),
        Some("gitlab.example.com")
    );
    assert_eq!(
        host("fatal: unable to access 'https://bob@bitbucket.org/team/game.git/': x").as_deref(),
        Some("bitbucket.org")
    );
    assert_eq!(
        host("fatal: Could not read from git@github.com:team/game.git").as_deref(),
        Some("github.com")
    );
    assert_eq!(host("fatal: nothing to see"), None);
}
