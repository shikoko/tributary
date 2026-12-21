use super::runs::pipeline;
use super::*;
use crate::bitbucket::site::BitbucketSite;
use crate::forgejo::site::ForgejoSite;
use crate::github::site::GitHubSite;
use crate::gitlab::site::GitLabSite;

#[test]
fn links_a_commits_checks_on_each_site() {
    let id = "4f2a9c1";
    let github = Site::GitHub(GitHubSite {
        remote: "origin".into(),
        full_name: "acme/notebook".into(),
        token: None,
    });
    assert_eq!(
        checks_page(&github, id).as_deref(),
        Some("https://github.com/acme/notebook/commit/4f2a9c1/checks")
    );
    let forgejo = Site::Forgejo(ForgejoSite {
        repo: crate::forgejo::Repo {
            remote: "origin".into(),
            host: "codeberg.org".into(),
            base: "https://codeberg.org".into(),
            full_name: "acme/notebook".into(),
        },
        sign_in: None,
    });
    assert_eq!(
        checks_page(&forgejo, id).as_deref(),
        Some("https://codeberg.org/acme/notebook/commit/4f2a9c1")
    );
    let bitbucket = Site::Bitbucket(BitbucketSite {
        repo: crate::bitbucket::Repo {
            remote: "origin".into(),
            workspace: "northwind".into(),
            slug: "atlas-ui".into(),
        },
        sign_in: None,
    });
    assert_eq!(
        checks_page(&bitbucket, id).as_deref(),
        Some("https://bitbucket.org/northwind/atlas-ui/commits/4f2a9c1")
    );
    // GitLab's is its latest pipeline's page, which comes with the pipeline.
    let gitlab = Site::GitLab(GitLabSite {
        project: crate::gitlab::Project {
            remote: "origin".into(),
            host: "gitlab.com".into(),
            api: "https://gitlab.com/api/v4/projects/acme%2Fnotebook".into(),
        },
        token: None,
    });
    assert_eq!(checks_page(&gitlab, id), None);
}

#[test]
fn says_what_was_run_again() {
    let rerun = |failed, cancelled, runs| Rerun {
        failed,
        cancelled,
        runs,
    };
    // A run with a job no machine was free to run: cancelled, not failed.
    assert_eq!(
        rerun(false, true, 1).said(false),
        "Running the cancelled jobs again"
    );
    assert_eq!(
        rerun(true, false, 1).said(false),
        "Running the failed jobs again"
    );
    assert_eq!(
        rerun(true, true, 1).said(false),
        "Running the failed and cancelled jobs again"
    );
    assert_eq!(
        rerun(true, true, 3).said(false),
        "Running the failed and cancelled jobs of 3 workflows again"
    );
    // Bitbucket runs whole pipelines again.
    assert_eq!(
        rerun(false, true, 1).said(true),
        "Running the cancelled pipeline again"
    );
    assert_eq!(
        rerun(true, false, 2).said(true),
        "Running the 2 failed pipelines again"
    );
    assert_eq!(
        Rerun::default().said(false),
        "There was nothing to run again"
    );
    assert_eq!(
        Rerun::default().said(true),
        "There was nothing to run again"
    );
}

#[test]
fn tells_what_running_jobs_again_would_run() {
    let (success, failure, cancelled, pending) = (
        Some(CheckState::Success),
        Some(CheckState::Failure),
        Some(CheckState::Cancelled),
        Some(CheckState::Pending),
    );
    assert_eq!(
        failed_and_cancelled([success, None, pending]),
        (false, false)
    );
    assert_eq!(failed_and_cancelled([success, cancelled]), (false, true));
    assert_eq!(failed_and_cancelled([failure, success]), (true, false));
    assert_eq!(failed_and_cancelled([cancelled, failure]), (true, true));
    assert_eq!(failed_and_cancelled([]), (false, false));
}

#[test]
fn counts_only_runs_with_something_to_run_again() {
    let mut rerun = Rerun::default();
    rerun.add(false, false);
    assert_eq!(rerun, Rerun::default());
    rerun.add(false, true);
    rerun.add(true, false);
    assert_eq!(
        rerun,
        Rerun {
            failed: true,
            cancelled: true,
            runs: 2
        }
    );
}

#[test]
fn asks_again_soon_about_failed_checks() {
    // Failed ones get run again, so they're asked about again almost as soon as running ones.
    let hold = |state| holds_for(Some(state));
    assert!(hold(CheckState::Failure) <= Duration::from_secs(60));
    assert!(hold(CheckState::Pending) < hold(CheckState::Failure));
    assert!(hold(CheckState::Failure) < hold(CheckState::Success));
}

fn check(state: Option<CheckState>) -> Check {
    Check {
        name: "build".into(),
        state,
        ..Check::default()
    }
}

#[test]
fn sums_up_checks() {
    assert_eq!(summary(&[]), None);
    assert_eq!(
        summary(&[check(Some(CheckState::Success)), check(None)]),
        Some(CheckState::Success)
    );
    assert_eq!(
        summary(&[
            check(Some(CheckState::Pending)),
            check(Some(CheckState::Success))
        ]),
        Some(CheckState::Pending)
    );
    assert_eq!(
        summary(&[
            check(Some(CheckState::Pending)),
            check(Some(CheckState::Failure))
        ]),
        Some(CheckState::Failure)
    );
}

#[test]
fn makes_a_gitlab_pipelines_stages_its_groups_each_after_the_last() {
    let job = |name: &str, stage: &str, state: CheckState| Check {
        name: name.into(),
        state: Some(state),
        workflow: Some(stage.into()),
        started_at: Some(format!("2026-11-14T10:0{}:00Z", name.len() % 10)),
        ..Check::default()
    };
    let run = pipeline(
        Some("https://gitlab.example/p/-/pipelines/7".into()),
        vec![
            job("lint", "test", CheckState::Success),
            job("unit", "test", CheckState::Success),
            job("package", "build", CheckState::Pending),
            job("deploy", "release", CheckState::Pending),
        ],
    );
    let groups: Vec<(&str, Vec<String>, usize)> = run
        .groups
        .iter()
        .map(|group| (group.key.as_str(), group.needs.clone(), group.jobs.len()))
        .collect();
    assert_eq!(
        groups,
        [
            ("test", vec![], 2),
            ("build", vec!["test".to_owned()], 1),
            ("release", vec!["build".to_owned()], 1)
        ]
    );
    assert_eq!(run.state, Some(CheckState::Pending));
    assert_eq!(run.finished_at, None);
    assert!(run.groups.iter().all(|group| group.matrix));
}
