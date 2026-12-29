use super::*;

fn repo() -> Repo {
    Repo {
        remote: "origin".into(),
        host: "codeberg.org".into(),
        base: "https://codeberg.org".into(),
        full_name: "maya/notebook".into(),
    }
}

fn check(state: Option<CheckState>, url: &str) -> Check {
    Check {
        name: "test".into(),
        state,
        url: Some(url.to_owned()),
        ..Check::default()
    }
}

#[test]
fn finds_a_job_by_its_pages_address() {
    let page = |url: &str| job_page(&repo(), url).map(|page| (page.run, page.job));
    assert_eq!(
        page("https://codeberg.org/maya/notebook/actions/runs/223682/jobs/2"),
        Some((223_682, 2))
    );
    // With the attempt after it, and whatever the name's case.
    assert_eq!(
        page("https://codeberg.org/Maya/Notebook/actions/runs/7/jobs/0/attempt/3"),
        Some((7, 0))
    );
    assert_eq!(
        page("https://codeberg.org/maya/notebook/actions/runs/7/jobs/1#jobstep-2-14"),
        Some((7, 1))
    );
    // A run's own page, another repository's, another service's, another server's.
    for url in [
        "https://codeberg.org/maya/notebook/actions/runs/7",
        "https://codeberg.org/maya/notebooks/actions/runs/7/jobs/0",
        "https://codeberg.org/maya/actions/runs/7/jobs/0",
        "https://ci.codeberg.org/repos/12/pipeline/7",
        "https://codeberg.organic/maya/notebook/actions/runs/7/jobs/0",
        "https://git.studio.example/maya/notebook/actions/runs/7/jobs/0",
        "https://codeberg.org/maya/notebook/actions/runs/latest/jobs/0",
        "",
    ] {
        assert_eq!(page(url), None, "{url}");
    }
}

#[test]
fn runs_again_the_runs_with_failed_or_cancelled_jobs() {
    let job = |state, run: u64, job: u64| {
        check(
            state,
            &format!("https://codeberg.org/maya/notebook/actions/runs/{run}/jobs/{job}"),
        )
    };
    let failed = Some(CheckState::Failure);
    let checks = [
        job(failed, 9, 0),
        job(failed, 9, 3),
        job(Some(CheckState::Cancelled), 7, 1),
        job(Some(CheckState::Success), 5, 0),
        job(Some(CheckState::Pending), 6, 0),
        job(None, 8, 0),
        // Another service's: it isn't Forgejo's to run again.
        check(failed, "https://ci.codeberg.org/repos/12/pipeline/7"),
        Check {
            state: failed,
            ..Check::default()
        },
    ];
    let runs: Vec<u64> = runs_to_rerun(&repo(), &checks).into_iter().collect();
    assert_eq!(runs, [7, 9]);
    assert!(is_job(&repo(), &checks[0]));
    assert!(!is_job(&repo(), &checks[6]) && !is_job(&repo(), &checks[7]));
}

#[test]
fn reads_a_pages_numbers_whatever_its_server_is_called() {
    let numbers = |url: &str| page_numbers(url).map(|page| (page.run, page.job));
    // Gitea's, by its ids.
    assert_eq!(
        numbers("http://gitea.lan:3000/maya/notebook/actions/runs/1554332/jobs/2443155"),
        Some((1_554_332, 2_443_155))
    );
    // A repository whose own name looks like a run's address.
    assert_eq!(
        numbers("https://git.example.org/actions/runs/actions/runs/7/jobs/2"),
        Some((7, 2))
    );
    for url in ["", "https://git.example.org/maya/notebook/actions/runs/7"] {
        assert_eq!(numbers(url), None, "{url}");
    }
}

#[test]
fn knows_which_versions_run_jobs_again() {
    for (version, runs_again) in [
        (Some(Version::Forgejo(16)), false),
        (Some(Version::Forgejo(17)), true),
        (Some(Version::Gitea(1, 25)), false),
        (Some(Version::Gitea(1, 26)), true),
        (Some(Version::Gitea(28, 0)), true),
        (None, false),
    ] {
        assert_eq!(can_run_again(version), runs_again, "{version:?}");
    }
}

#[test]
fn reads_forgejos_words_for_how_a_job_went() {
    assert_eq!(state("success"), Some(CheckState::Success));
    assert_eq!(state("failure"), Some(CheckState::Failure));
    assert_eq!(state("cancelled"), Some(CheckState::Cancelled));
    assert_eq!(state("skipped"), None);
    for going in ["waiting", "running", "blocked"] {
        assert_eq!(state(going), Some(CheckState::Pending), "{going}");
    }
}

#[test]
fn finds_the_step_a_job_stopped_at() {
    use CheckState::{Cancelled, Failure, Success};
    let stopped = |states: &[Option<CheckState>]| {
        let steps: Vec<LogStep> = states
            .iter()
            .map(|state| LogStep {
                name: "step".into(),
                state: *state,
                started_at: None,
                finished_at: None,
            })
            .collect();
        stopped_in(&steps)
    };
    // "Complete job" fails after the step that did.
    assert_eq!(
        stopped(&[Some(Success), Some(Failure), None, Some(Failure)]),
        Some(1)
    );
    // Getting the job ready failed.
    assert_eq!(stopped(&[Some(Failure), None, Some(Failure)]), Some(0));
    // Cancelled on its first step: "Set up job" says so too.
    assert_eq!(stopped(&[Some(Cancelled); 4]), Some(1));
    assert_eq!(
        stopped(&[
            Some(Success),
            Some(Success),
            Some(Cancelled),
            Some(Cancelled)
        ]),
        Some(2)
    );
    assert_eq!(stopped(&[Some(Cancelled)]), Some(0));
    assert_eq!(stopped(&[Some(Success), Some(Success)]), None);
    assert_eq!(stopped(&[]), None);
}
