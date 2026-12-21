//! A public repository on Bitbucket, read signed in only if the `account_` test has signed in
//! by then: pull requests for the branch labels and in full, a commit's builds, pipeline
//! steps side by side, a fork compared with git, and Team activity.

use super::*;

/// Atlassian's interface library: public, with open pull requests and builds on them.
const PUBLIC_REPO: &str = "https://bitbucket.org/atlassian/aui.git";

const PUBLIC_API: &str = "https://api.bitbucket.org/2.0/repositories/atlassian/aui";

/// One of Atlassian's pipes: public, with Pipelines builds whose steps run side by side.
const PIPELINES_REPO: &str = "https://bitbucket.org/atlassian/aws-s3-deploy.git";

/// A commit of it on master, and its pipeline: a step, then three side by side, then one.
const PIPELINES_COMMIT: &str = "fdd0efb820730333c541a6828dcf06a944d9ae6f";

fn on_bitbucket(name: &str) -> TempRepo {
    let repo = TempRepo::new(name);
    repo.git(&["remote", "add", "origin", PUBLIC_REPO]);
    repo
}

/// Whether Bitbucket said there were too many requests from this computer: not something
/// these tests can do anything about.
fn slowed_down(error: &impl std::fmt::Display) -> bool {
    let slowed = error.to_string().contains("slow down");
    if slowed {
        println!("Bitbucket asked to slow down: stopping here. {error}");
    }
    slowed
}

/// The open pull requests from the repository's own branches, newest first: their numbers,
/// straight from Bitbucket's API.
fn open_pulls() -> Option<Vec<u64>> {
    // As the app does before its first request.
    tributary_lib::github::install_tls_provider();
    wait(async {
        let answer = reqwest::Client::builder()
            .user_agent("Tributary tests")
            .build()
            .unwrap()
            .get(format!(
                "{PUBLIC_API}/pullrequests?state=OPEN&pagelen=10&fields=values.id,values.source.repository.full_name"
            ))
            .send()
            .await
            .unwrap();
        if answer.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
            println!("Bitbucket asked to slow down: stopping here.");
            return None;
        }
        let page: serde_json::Value = answer.json().await.unwrap();
        Some(
            page["values"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|pull| pull["source"]["repository"]["full_name"] == "atlassian/aui")
                .map(|pull| pull["id"].as_u64().unwrap())
                .collect(),
        )
    })
}

#[test]
#[ignore = "reads Bitbucket"]
fn bitbucket_pull_requests_for_the_branch_labels() {
    let repo = on_bitbucket("bitbucket-pulls");
    let pulls = match wait(open_requests(repo.path())) {
        Ok(pulls) => pulls,
        Err(error) if slowed_down(&error) => return,
        Err(error) => panic!("{error}"),
    };
    println!(
        "{} open pull requests from the repository's own branches",
        pulls.len()
    );
    for pull in &pulls {
        assert_eq!(pull.forge, Forge::Bitbucket);
        assert_eq!(pull.remote, "origin");
        assert!(!pull.branch.is_empty() && !pull.author.is_empty());
        assert!(
            pull.url
                .starts_with("https://bitbucket.org/atlassian/aui/pull-requests/"),
            "{}",
            pull.url
        );
    }
    println!(
        "{} with builds",
        pulls.iter().filter(|pull| pull.checks.is_some()).count()
    );
}

#[test]
#[ignore = "reads Bitbucket"]
fn bitbucket_pull_request_view() {
    let repo = on_bitbucket("bitbucket-view");
    let Some(pulls) = open_pulls() else { return };
    let number = *pulls.first().expect("an open pull request");
    let details = match wait(request_details(repo.path(), number)) {
        Ok(details) => details,
        Err(error) if slowed_down(&error) => return,
        Err(error) => panic!("{error}"),
    };
    assert_eq!(details.number, number);
    assert_eq!(details.forge, Forge::Bitbucket);
    assert!(matches!(
        details.state,
        RequestState::Open | RequestState::Draft
    ));
    assert!(!details.title.is_empty() && !details.author.is_empty());
    assert!(!details.base.is_empty() && !details.branch.is_empty());
    // Whole ids, from the changed files' links: the commits aren't fetched here.
    for id in [&details.base_sha, &details.head_sha].into_iter().flatten() {
        assert!(id.len() == 40 || id.len() == 12, "{id}");
    }
    println!(
        "#{number}: {} reviews, {} builds, {:?} files, mergeable {:?}",
        details.reviews.len(),
        details.checks.len(),
        details.files,
        details.mergeable
    );

    let talk = match wait(reviews::conversation(repo.path(), number)) {
        Ok(talk) => talk,
        Err(error) if slowed_down(&error) => return,
        Err(error) => panic!("{error}"),
    };
    // Who `you` are isn't checked: the `account_` test, in this same process, may have
    // signed in by now.
    assert!(!talk.merge_methods.is_empty());
    for comment in &talk.comments {
        assert!(!comment.author.is_empty() && !comment.created.is_empty());
        assert!(comment.line.is_none() || comment.path.is_some());
    }
    println!(
        "#{number}: {} comments; merges with {:?}",
        talk.comments.len(),
        talk.merge_methods
    );
}

#[test]
#[ignore = "reads Bitbucket"]
fn bitbucket_commit_builds() {
    let repo = on_bitbucket("bitbucket-builds");
    let Some(pulls) = open_pulls() else { return };
    // The first open pull request with builds: its last commit's.
    for number in pulls.into_iter().take(3) {
        let details = match wait(request_details(repo.path(), number)) {
            Ok(details) => details,
            Err(error) if slowed_down(&error) => return,
            Err(error) => panic!("{error}"),
        };
        let Some(head) = details.head_sha else {
            continue;
        };
        let checks = match wait(tributary_lib::ci::commit_checks(repo.path(), head)) {
            Ok(checks) => checks,
            Err(error) if slowed_down(&error) => return,
            Err(error) => panic!("{error}"),
        };
        if checks.checks.is_empty() {
            continue;
        }
        assert_eq!(checks.site, "Bitbucket");
        assert!(!checks.can_rerun);
        for check in &checks.checks {
            assert!(!check.name.is_empty());
            let url = check.url.as_deref().unwrap_or_default();
            assert!(url.is_empty() || url.starts_with("https://"), "{url}");
            println!(
                "{:?} / {} ({:?}): {:?}",
                check.workflow, check.name, check.trigger, check.state
            );
        }
        return;
    }
    println!("None of the first open pull requests had builds.");
}

#[test]
#[ignore = "reads Bitbucket"]
fn bitbucket_pipeline_steps_side_by_side() {
    let repo = TempRepo::new("bitbucket-pipelines");
    repo.git(&["remote", "add", "origin", PIPELINES_REPO]);
    let runs = match wait(tributary_lib::ci::commit_runs(
        repo.path(),
        PIPELINES_COMMIT.into(),
    )) {
        Ok(runs) => runs,
        Err(error) if slowed_down(&error) => return,
        Err(error) => panic!("{error}"),
    };
    assert_eq!(runs.site, "Bitbucket");
    let Some(run) = runs.runs.iter().find(|run| run.name == "Pipeline #189") else {
        // Bitbucket answers no pipelines when it has slowed this computer down, too.
        println!(
            "No pipeline #189 now: {:?}",
            runs.runs.iter().map(|run| &run.name).collect::<Vec<_>>()
        );
        return;
    };
    assert_eq!(run.trigger.as_deref(), Some("on push to master"));
    assert_eq!(run.state, Some(CheckState::Success));
    // From the commit's bitbucket-pipelines.yml.
    assert_eq!(
        run.groups
            .iter()
            .map(|group| group.jobs.len())
            .collect::<Vec<_>>(),
        [1, 3, 1]
    );
    assert!(run.groups[1].matrix);
    for job in run.groups.iter().flat_map(|group| &group.jobs) {
        let url = job.url.as_deref().unwrap_or_default();
        assert!(
            url.starts_with(
                "https://bitbucket.org/atlassian/aws-s3-deploy/pipelines/results/189/steps/%7B"
            ),
            "{url}"
        );
        assert!(job.started_at.is_some() && job.finished_at.is_some());
    }
    println!(
        "{}: {:?}",
        run.name,
        run.groups
            .iter()
            .map(|group| group
                .jobs
                .iter()
                .map(|job| job.name.as_str())
                .collect::<Vec<_>>())
            .collect::<Vec<_>>()
    );
}

#[test]
#[ignore = "reads Bitbucket"]
fn bitbucket_fork_compared_with_git() {
    common::sign_ins_kept_apart();
    let fork = Fork {
        forge: ForkForge::Bitbucket,
        server: "bitbucket.org".into(),
        site: "Bitbucket".into(),
        id: 0,
        owner: "atlassian".into(),
        name: "atlassian-pocketknife-dynamic-modules".into(),
        branch: "master".into(),
        private: false,
        url: "https://bitbucket.org/atlassian/atlassian-pocketknife-dynamic-modules".into(),
        git_url: "https://bitbucket.org/atlassian/atlassian-pocketknife-dynamic-modules.git".into(),
        pushed: None,
        compare_url: String::new(),
        sync_by: SyncBy::Git,
        parent: ForkParent {
            id: 0,
            owner: "atlassian".into(),
            name: "atlassian-pocketknife".into(),
            branch: "master".into(),
            url: "https://bitbucket.org/atlassian/atlassian-pocketknife".into(),
            git_url: "https://bitbucket.org/atlassian/atlassian-pocketknife.git".into(),
        },
    };
    let status = wait(tributary_lib::forks::status(&fork)).unwrap();
    // They went separate ways long ago.
    assert!(status.new > 0 && status.own > 0, "{status:?}");
    assert_eq!(status.commits.len(), (status.new as usize).min(20));
    for commit in &status.commits {
        assert_eq!(commit.id.len(), 40);
        assert!(!commit.summary.is_empty() && !commit.date.is_empty());
    }
    println!(
        "{} new, {} of its own; newest: {}",
        status.new, status.own, status.commits[0].summary
    );
}

#[test]
#[ignore = "reads Bitbucket"]
fn bitbucket_pull_requests_for_team_activity() {
    let repo = on_bitbucket("bitbucket-team");
    let recent = match wait(recent_requests(repo.path())) {
        Ok(recent) => recent,
        Err(error) if slowed_down(&error) => return,
        Err(error) => panic!("{error}"),
    };
    if recent.is_empty() {
        println!("Bitbucket gave none (slowed down?)");
        return;
    }
    for request in &recent {
        assert!(!request.title.is_empty() && !request.created.is_empty());
        if let Some(merged) = &request.merged {
            assert!(merged.as_str() >= request.created.as_str().get(..10).unwrap_or_default());
            assert_eq!(request.closed.as_ref(), Some(merged));
        }
    }
    println!(
        "{} pull requests: {} merged, {} open",
        recent.len(),
        recent
            .iter()
            .filter(|request| request.merged.is_some())
            .count(),
        recent
            .iter()
            .filter(|request| request.merged.is_none() && request.closed.is_none())
            .count()
    );
}
