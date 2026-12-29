use super::reading::{kind_of, last_drawn, plain};
use super::*;

fn line(text: &str, kind: LogLineKind) -> LogLine {
    LogLine {
        text: text.to_owned(),
        kind,
    }
}

#[test]
fn splits_a_bitbucket_steps_log_by_its_commands() {
    // Written as Pipelines writes a step's log; the test that failed is made up.
    let log = include_str!("../../tests/bitbucket/step-log.txt");
    let commands = [
        "pip install -r test/requirements.txt".to_owned(),
        "flake8 --ignore E501,E125".to_owned(),
        "pytest test/test.py --verbose --capture=no".to_owned(),
        "echo done".to_owned(),
    ];
    let (steps, step, lines, cut) = bitbucket_log(log, &commands, Some(CheckState::Failure));
    let states: Vec<_> = steps
        .iter()
        .map(|step| (step.name.as_str(), step.state))
        .collect();
    assert_eq!(
        states,
        [
            ("Build setup", Some(CheckState::Success)),
            (
                "pip install -r test/requirements.txt",
                Some(CheckState::Success)
            ),
            ("flake8 --ignore E501,E125", Some(CheckState::Success)),
            (
                "pytest test/test.py --verbose --capture=no",
                Some(CheckState::Failure)
            ),
            ("echo done", None),
        ]
    );
    assert_eq!(
        step.as_deref(),
        Some("pytest test/test.py --verbose --capture=no")
    );
    assert!(!cut);
    // From the command that failed on: its line, what it wrote, and the teardown after.
    assert_eq!(
        lines[0],
        line(
            "+ pytest test/test.py --verbose --capture=no",
            LogLineKind::Command
        )
    );
    assert!(
        lines
            .iter()
            .any(|line| line.text.starts_with("FAILED test/test.py"))
    );
    assert!(!lines.iter().any(|line| line.text.contains("Cloning into")));

    // A step that passed: every command did.
    let (steps, step, lines, _) = bitbucket_log(log, &commands, Some(CheckState::Success));
    assert!(
        steps
            .iter()
            .all(|step| step.state == Some(CheckState::Success))
    );
    assert_eq!(step, None);
    assert_eq!(lines[0].text, "+ umask 000");

    // A step that failed before its commands: in its setup.
    let (steps, step, _, _) = bitbucket_log(
        "+ umask 000\nfatal: could not read Username\n",
        &commands,
        Some(CheckState::Failure),
    );
    assert_eq!(step.as_deref(), Some("Build setup"));
    assert_eq!(steps[0].state, Some(CheckState::Failure));
    assert_eq!(steps[1].state, None);

    // A log that names no commands: the last one is blamed, and all of it is shown.
    let (_, step, lines, _) = bitbucket_log(
        "Error: out of memory\n",
        &commands,
        Some(CheckState::Failure),
    );
    assert_eq!(step.as_deref(), Some("echo done"));
    assert_eq!(lines, [line("Error: out of memory", LogLineKind::Error)]);

    // A step someone stopped while its tests ran: stopped there, not failed, and the
    // command after it didn't run.
    let (steps, step, lines, _) = bitbucket_log(log, &commands, Some(CheckState::Cancelled));
    assert_eq!(
        step.as_deref(),
        Some("pytest test/test.py --verbose --capture=no")
    );
    assert_eq!(
        steps.iter().map(|step| step.state).collect::<Vec<_>>(),
        [
            Some(CheckState::Success),
            Some(CheckState::Success),
            Some(CheckState::Success),
            Some(CheckState::Cancelled),
            None
        ]
    );
    assert_eq!(
        lines[0].text,
        "+ pytest test/test.py --verbose --capture=no"
    );
    // A step still waiting to start, or one that didn't run: nothing stopped.
    let (steps, step, _, _) = bitbucket_log("", &commands, None);
    assert_eq!(step, None);
    assert!(
        steps
            .iter()
            .all(|step| step.state == Some(CheckState::Success))
    );
}

fn step(name: &str, state: Option<CheckState>) -> LogStep {
    LogStep {
        name: name.to_owned(),
        state,
        started_at: None,
        finished_at: None,
    }
}

#[test]
fn finds_the_step_a_job_stopped_at() {
    let (success, failure, cancelled) = (
        Some(CheckState::Success),
        Some(CheckState::Failure),
        Some(CheckState::Cancelled),
    );
    let name = |steps: &[LogStep]| stopped_at(steps).map(|step| step.name.clone());
    // As GitHub gave a build cancelled by a newer one: the step it was on is cancelled,
    // the ones after it skipped, and its clean-up ran.
    let cancelled_build = [
        step("Set up job", success),
        step("Run actions/checkout@v7", success),
        step("Run actions/setup-node@v7", cancelled),
        step("Install dependencies", None),
        step("Post Run actions/checkout@v7", success),
        step("Complete job", success),
    ];
    assert_eq!(
        name(&cancelled_build).as_deref(),
        Some("Run actions/setup-node@v7")
    );
    // One that failed: the failed step, even with cancelled ones after it.
    let failed = [
        step("Set up job", success),
        step("Test", failure),
        step("Upload", cancelled),
    ];
    assert_eq!(name(&failed).as_deref(), Some("Test"));
    // One that passed, and one no machine took (no steps at all).
    assert_eq!(name(&[step("Set up job", success)]), None);
    assert_eq!(name(&[]), None);
}

#[test]
fn finds_a_github_actions_job_in_its_address() {
    let url = "https://github.com/Example/Feast/actions/runs/41/job/7";
    assert_eq!(github_job(url, "example/feast"), Some(7));
    assert_eq!(
        github_job(
            "https://github.com/example/feast/actions/runs/41/job/123?pr=12",
            "example/feast"
        ),
        Some(123)
    );
    // Another repository's job, a check run by another app, and a run's page.
    assert_eq!(github_job(url, "example/other"), None);
    assert_eq!(
        github_job("https://ci.example.com/build/7", "example/feast"),
        None
    );
    assert_eq!(
        github_job(
            "https://github.com/example/feast/actions/runs/41",
            "example/feast"
        ),
        None
    );
}

#[test]
fn finds_a_gitlab_job_in_its_address() {
    assert_eq!(
        gitlab_job("https://gitlab.com/group/app/-/jobs/123", "gitlab.com"),
        Some(123)
    );
    assert_eq!(
        gitlab_job(
            "https://gitlab.example.com/a/b/c/-/jobs/9",
            "gitlab.example.com"
        ),
        Some(9)
    );
    assert_eq!(
        gitlab_job(
            "https://gitlab.com/group/app/-/jobs/123",
            "gitlab.example.com"
        ),
        None
    );
    assert_eq!(
        gitlab_job("https://gitlab.com/group/app/-/pipelines/5", "gitlab.com"),
        None
    );
}

#[test]
fn reads_times_with_and_without_offsets() {
    assert_eq!(seconds("1970-01-01T00:00:00Z"), Some(0));
    assert_eq!(seconds("2026-11-15T17:00:07Z"), Some(1_794_762_007));
    assert_eq!(seconds("2026-11-15T17:00:07.1234567Z"), Some(1_794_762_007));
    assert_eq!(
        seconds("2026-11-15T10:00:07.000-07:00"),
        Some(1_794_762_007)
    );
    assert_eq!(seconds("2024-02-29T00:00:00+01:00"), Some(1_709_161_200));
    assert_eq!(seconds("yesterday"), None);
}

#[test]
fn keeps_a_redrawn_line_as_it_ends_and_drops_colours() {
    assert_eq!(
        plain(last_drawn("Downloading 10%\rDownloading 100%")),
        "Downloading 100%"
    );
    assert_eq!(
        plain("\u{1b}[31mred\u{1b}[0m and \u{1b}[1;32mgreen\u{1b}[m"),
        "red and green"
    );
    assert_eq!(last_drawn("done\r"), "done");
}

#[test]
fn tells_errors_and_warnings_apart() {
    assert_eq!(
        kind_of("error[E0308]: mismatched types"),
        LogLineKind::Error
    );
    assert_eq!(kind_of("  Error: 2 files are too loud"), LogLineKind::Error);
    assert_eq!(
        kind_of("src/app.ts(3,5): error TS2322: Type 'string'"),
        LogLineKind::Error
    );
    assert_eq!(kind_of("fatal: not a git repository"), LogLineKind::Error);
    assert_eq!(kind_of("warning: unused variable"), LogLineKind::Warning);
    // Words that only start like them.
    assert_eq!(kind_of("errors: 0, warnings: 0"), LogLineKind::Plain);
    assert_eq!(kind_of("Checked 214 files"), LogLineKind::Plain);
}

const GITHUB: &str = "\u{feff}2026-11-15T17:00:01.0000000Z ##[group]Run actions/checkout@v4\n\
        2026-11-15T17:00:01.1000000Z with:\n\
        2026-11-15T17:00:02.0000000Z ##[endgroup]\n\
        2026-11-15T17:00:05.0000000Z Checked out\n\
        2026-11-15T17:00:10.0000000Z ##[group]Run python tools/check_loudness.py\n\
        2026-11-15T17:00:10.5000000Z \u{1b}[36;1mpython tools/check_loudness.py\u{1b}[0m\n\
        2026-11-15T17:00:11.0000000Z ##[endgroup]\n\
        2026-11-15T17:00:20.0000000Z   TOO LOUD  Tavern/door_slam.wav\n\
        2026-11-15T17:00:21.0000000Z ##[error]2 files are louder than -14 LUFS\n\
        2026-11-15T17:00:21.0100000Z ##[error]Process completed with exit code 1.\n\
        2026-11-15T17:00:22.0000000Z Post job cleanup.\n";

#[test]
fn reads_the_failed_steps_lines_of_a_github_log() {
    let from = seconds("2026-11-15T17:00:10Z").unwrap();
    let to = seconds("2026-11-15T17:00:21Z").unwrap();
    let (lines, cut) = github_lines(GITHUB, Some((from, to)));
    assert!(!cut);
    assert_eq!(
        lines,
        vec![
            line("Run python tools/check_loudness.py", LogLineKind::Command),
            line("python tools/check_loudness.py", LogLineKind::Plain),
            line("  TOO LOUD  Tavern/door_slam.wav", LogLineKind::Plain),
            line("2 files are louder than -14 LUFS", LogLineKind::Error),
            line("Process completed with exit code 1.", LogLineKind::Error),
        ]
    );
}

#[test]
fn reads_all_of_a_github_log_without_the_steps_times() {
    let (lines, _) = github_lines(GITHUB, None);
    assert_eq!(
        lines.first(),
        Some(&line("Run actions/checkout@v4", LogLineKind::Command))
    );
    assert_eq!(
        lines.last(),
        Some(&line("Post job cleanup.", LogLineKind::Plain))
    );
    // Times that don't match the log's: all of it rather than nothing.
    let (lines, _) = github_lines(GITHUB, Some((0, 10)));
    assert_eq!(lines.len(), 9);
}

#[test]
fn keeps_the_end_of_a_long_log() {
    let log: String = (0..250)
        .map(|n| format!("2026-11-15T17:00:00.0000000Z line {n}\n"))
        .collect();
    let (lines, cut) = github_lines(&log, None);
    assert!(cut);
    assert_eq!(lines.len(), MOST_LINES);
    assert_eq!(lines.last().unwrap().text, "line 249");
}

#[test]
fn reads_a_gitlab_jobs_sections_as_its_steps() {
    let trace = "\u{1b}[0Ksection_start:1700000000:prepare_executor\r\u{1b}[0K\u{1b}[0;1mPreparing the \"docker\" executor\u{1b}[0;m\n\
            Using docker image node:22\n\
            \u{1b}[0Ksection_end:1700000005:prepare_executor\r\u{1b}[0K\u{1b}[0Ksection_start:1700000005:step_script\r\u{1b}[0K\u{1b}[0;1mExecuting \"step_script\" stage of the job script\u{1b}[0;m\n\
            $ npm test\n\
            \u{1b}[31merror: 2 tests failed\u{1b}[0m\n\
            \u{1b}[0Ksection_end:1700000020:step_script\r\u{1b}[0K\u{1b}[0Ksection_start:1700000020:my_upload[collapsed=true]\r\u{1b}[0K\u{1b}[0;1mUploading reports\u{1b}[0;m\n\
            \u{1b}[0Ksection_end:1700000021:my_upload\r\u{1b}[0K\u{1b}[31;1mERROR: Job failed: exit code 1\u{1b}[0;m\n";
    let (steps, step, lines, cut) = gitlab_log(trace);
    let names: Vec<&str> = steps.iter().map(|step| step.name.as_str()).collect();
    assert_eq!(
        names,
        ["Prepare the executor", "Script", "Uploading reports"]
    );
    assert_eq!(step.as_deref(), Some("Script"));
    assert_eq!(steps[1].state, Some(CheckState::Failure));
    assert_eq!(steps[2].state, Some(CheckState::Success));
    assert!(!cut);
    assert_eq!(
        lines,
        vec![
            line("Using docker image node:22", LogLineKind::Plain),
            line("$ npm test", LogLineKind::Plain),
            line("error: 2 tests failed", LogLineKind::Error),
            line("ERROR: Job failed: exit code 1", LogLineKind::Error),
        ]
    );
}

#[test]
fn reads_a_forgejo_steps_lines() {
    // As Forgejo 17 and its runner 13 write a failed step's part of the log.
    let log = "2026-12-22T22:44:47.8766630Z ##[group]Run cargo test\n\
        2026-12-22T22:44:47.8766640Z cargo test\n\
        2026-12-22T22:44:47.8766650Z ##[endgroup]\n\
        2026-12-22T22:44:47.8766660Z \u{1b}[1mtest tags\u{1b}[0m ... FAILED\n\
        2026-12-22T22:44:47.8767439Z ::error file=src/tags.rs,line=3::The tags were lost\n\
        2026-12-22T22:44:47.8767440Z ::warning::It took a while\n\
        2026-12-22T22:44:47.8767441Z ::notice title=Tip::Try again\n\
        2026-12-22T22:44:47.8767442Z ::debug::Nothing to see\n\
        2026-12-22T22:44:47.8767443Z std::fs::read failed\n\
        2026-12-22T22:44:47.8767444Z ::not a command\n\
        2026-12-22T22:44:47.8769166Z \u{2699}\u{fe0f} [runner]: RUN exit status 3\n";
    let (lines, cut) = forgejo_lines(log);
    assert_eq!(
        lines,
        [
            line("Run cargo test", LogLineKind::Command),
            line("cargo test", LogLineKind::Plain),
            line("test tags ... FAILED", LogLineKind::Plain),
            line("The tags were lost", LogLineKind::Error),
            line("It took a while", LogLineKind::Warning),
            line("Try again", LogLineKind::Plain),
            line("std::fs::read failed", LogLineKind::Plain),
            line("::not a command", LogLineKind::Plain),
            line(
                "\u{2699}\u{fe0f} [runner]: RUN exit status 3",
                LogLineKind::Error
            ),
        ]
    );
    assert!(!cut);
    assert_eq!(forgejo_lines(""), (Vec::new(), false));
}

#[test]
fn keeps_the_end_of_a_long_forgejo_log() {
    let log: String = (0..MOST_LINES + 5)
        .map(|n| format!("2026-12-22T22:44:47.8766630Z line {n}\n"))
        .collect();
    let (lines, cut) = forgejo_lines(&log);
    assert!(cut);
    assert_eq!(lines.len(), MOST_LINES);
    assert_eq!(lines[0].text, "line 5");
}

#[test]
fn reads_one_steps_part_of_a_gitea_log() {
    let log = "2026-12-29T01:14:42.4070487Z ::group::Run echo getting ready
2026-12-29T01:14:42.4071182Z ::endgroup::
2026-12-29T01:14:42.4100587Z getting ready
2026-12-29T01:14:44.4106884Z ::group::Run cc lantern.c
2026-12-29T01:14:44.4107225Z ::endgroup::
2026-12-29T01:14:45.4120812Z ::error file=lantern.c,line=3::no wick
2026-12-29T01:14:45.4121476Z   \u{274c}  Failure - Main Compile
2026-12-29T01:14:47.4154730Z \u{1f3c1}  Job failed
";
    let at = |time: &str| seconds(time).unwrap();
    let step = (at("2026-12-29T01:14:44Z"), at("2026-12-29T01:14:45Z"));
    let compile = [
        line("Run cc lantern.c", LogLineKind::Command),
        line("no wick", LogLineKind::Error),
        line("  \u{274c}  Failure - Main Compile", LogLineKind::Error),
    ];
    assert_eq!(gitea_lines(log, Some(step)), (compile.to_vec(), false));
    // All of it when the step's times are unknown, or aren't the log's.
    let (whole, _) = gitea_lines(log, None);
    assert_eq!(whole.len(), 6);
    assert_eq!(whole[1], line("getting ready", LogLineKind::Plain));
    assert_eq!(gitea_lines(log, Some((0, 0))).0, whole);
}
