//! Custom commands (Settings → Custom commands): a program run in the repository's folder,
//! with its arguments exactly as they are, never through a shell; what it prints passed on
//! as it comes; its exit code; and stopping it.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::path::Path;

use common::TempRepo;
use tributary_lib::custom_commands::{self, CommandEnd};
use tributary_lib::error::Result;

/// Run a custom command in `folder` as `id`, and what it printed.
fn run(id: u64, folder: &Path, program: &str, args: &[&str]) -> (CommandEnd, String) {
    let printed = RefCell::new(String::new());
    let args: Vec<String> = args.iter().map(|arg| arg.to_string()).collect();
    let end = when_free(|| {
        custom_commands::run(id, folder, program, &args, &|text| {
            printed.borrow_mut().push_str(&text)
        })
    })
    .unwrap();
    (end, printed.into_inner())
}

/// What `start` gives, started again while Linux says the script is busy (ETXTBSY):
/// a test on another thread that starts a program just as a script is written hands the
/// new process its copy of the script's open file, which it holds until its program starts.
fn when_free<T>(mut start: impl FnMut() -> Result<T>) -> Result<T> {
    let mut tries = 0;
    loop {
        match start() {
            Err(error) if error.to_string().contains("Text file busy") && tries < 50 => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            other => return other,
        }
    }
}

/// git, wherever it is: the one program every computer the tests run on has.
const GIT: &str = "git";

#[test]
fn passes_each_argument_as_it_is_without_a_shell() {
    let mut repo = TempRepo::new("custom-args");
    repo.commit("a.txt", "First");
    // Spaces, quotes, a semicolon, a pipe, $(…) and backticks: each one argument, untouched.
    let value = r#"feature/x; echo pwned | cat $(whoami) `id` "quoted" 'single' & more"#;
    let config = format!("custom.value={value}");
    let (end, printed) = run(
        1001,
        repo.path(),
        GIT,
        &["-c", &config, "config", "--get", "custom.value"],
    );
    assert_eq!(
        end,
        CommandEnd {
            code: Some(0),
            stopped: false
        }
    );
    assert_eq!(printed.trim_end(), value);
    // An empty argument is an argument too.
    let (end, printed) = run(
        1002,
        repo.path(),
        GIT,
        &["-c", "custom.empty=", "config", "--get", "custom.empty"],
    );
    assert_eq!(end.code, Some(0));
    assert_eq!(printed.trim_end(), "");
}

#[test]
fn runs_in_the_repositorys_folder() {
    let mut repo = TempRepo::new("custom-folder");
    repo.commit("a.txt", "First");
    let (end, printed) = run(1003, repo.path(), GIT, &["rev-parse", "--show-toplevel"]);
    assert_eq!(end.code, Some(0));
    let shown = std::fs::canonicalize(printed.trim_end()).unwrap();
    assert_eq!(shown, std::fs::canonicalize(repo.path()).unwrap());
}

#[test]
fn says_how_it_ended() {
    let mut repo = TempRepo::new("custom-exit");
    repo.commit("a.txt", "First");
    // `git config --get` of a setting that isn't there ends with 1, and prints nothing.
    let (end, printed) = run(
        1004,
        repo.path(),
        GIT,
        &["config", "--get", "custom.nothing"],
    );
    assert_eq!(
        end,
        CommandEnd {
            code: Some(1),
            stopped: false
        }
    );
    assert_eq!(printed, "");
    // What it says when it fails comes through too (its errors with its output).
    let (end, printed) = run(1005, repo.path(), GIT, &["rev-parse", "no-such-ref"]);
    assert_eq!(end.code, Some(128));
    assert!(printed.contains("no-such-ref"), "printed {printed:?}");
}

#[test]
fn says_when_it_cant_start() {
    let mut repo = TempRepo::new("custom-missing");
    repo.commit("a.txt", "First");
    let error = custom_commands::run(1006, repo.path(), "no-such-tool-anywhere", &[], &|_| {})
        .unwrap_err()
        .to_string();
    assert_eq!(
        error,
        "Couldn't find no-such-tool-anywhere on this computer."
    );
    let error = custom_commands::run(1007, repo.path(), "./tools/missing.sh", &[], &|_| {})
        .unwrap_err()
        .to_string();
    assert!(
        error.starts_with("Couldn't start ./tools/missing.sh:"),
        "{error}"
    );
    let gone = repo.path().join("gone");
    let error = custom_commands::run(1008, &gone, GIT, &[], &|_| {})
        .unwrap_err()
        .to_string();
    assert_eq!(error, format!("There's no folder {}.", gone.display()));
}

#[cfg(unix)]
mod scripts {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::time::{Duration, Instant};

    /// A script in the repository, at `tools/<name>`, that can be run.
    fn script(repo: &TempRepo, name: &str, body: &str) {
        let tools = repo.path().join("tools");
        std::fs::create_dir_all(&tools).unwrap();
        let file = tools.join(name);
        std::fs::write(&file, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[test]
    fn runs_a_script_in_the_repository_by_its_relative_path() {
        let mut repo = TempRepo::new("custom-script");
        repo.commit("a.txt", "First");
        script(
            &repo,
            "deploy.sh",
            r#"printf '%s\n' "$#"; for arg in "$@"; do printf '<%s>\n' "$arg"; done; pwd"#,
        );
        let (end, printed) = run(
            2001,
            repo.path(),
            "./tools/deploy.sh",
            &["staging", "feature/a b", "$(rm -rf /)"],
        );
        assert_eq!(end.code, Some(0));
        let lines: Vec<&str> = printed.lines().collect();
        assert_eq!(
            &lines[..4],
            ["3", "<staging>", "<feature/a b>", "<$(rm -rf /)>"]
        );
        assert_eq!(
            std::fs::canonicalize(lines[4]).unwrap(),
            std::fs::canonicalize(repo.path()).unwrap()
        );
        // Without the "./" too.
        let (end, _) = run(2002, repo.path(), "tools/deploy.sh", &[]);
        assert_eq!(end.code, Some(0));
    }

    #[test]
    fn passes_on_what_it_prints_as_it_comes() {
        let mut repo = TempRepo::new("custom-stream");
        repo.commit("a.txt", "First");
        script(
            &repo,
            "slow.sh",
            "echo first; sleep 1; echo 'on errors' >&2; sleep 1; echo last; exit 3",
        );
        let started = Instant::now();
        let times = RefCell::new(Vec::<(Duration, String)>::new());
        let end = when_free(|| {
            custom_commands::run(2003, repo.path(), "./tools/slow.sh", &[], &|text| {
                times.borrow_mut().push((started.elapsed(), text))
            })
        })
        .unwrap();
        assert_eq!(end.code, Some(3));
        let times = times.into_inner();
        let all: String = times.iter().map(|(_, text)| text.as_str()).collect();
        assert_eq!(all, "first\non errors\nlast\n");
        // "first" came well before the end, not all at once when it finished.
        let first = times
            .iter()
            .find(|(_, text)| text.contains("first"))
            .unwrap();
        assert!(
            first.0 < Duration::from_millis(1500),
            "the first line came after {:?}",
            first.0
        );
    }

    #[test]
    fn stops_it_and_what_it_started() {
        let mut repo = TempRepo::new("custom-stop");
        repo.commit("a.txt", "First");
        let marker = repo.path().join("still-running");
        // It starts a command of its own (sleep), which would write the file if it outlived it.
        script(
            &repo,
            "long.sh",
            &format!(
                "echo started; (sleep 3; touch '{}') & sleep 30",
                marker.display()
            ),
        );
        let folder = repo.path().to_path_buf();
        let runner = std::thread::spawn(move || {
            let started = Instant::now();
            let end =
                when_free(|| custom_commands::run(2004, &folder, "./tools/long.sh", &[], &|_| {}))
                    .unwrap();
            (end, started.elapsed())
        });
        // Once it's running.
        let until = Instant::now() + Duration::from_secs(10);
        while !custom_commands::is_running(2004) {
            assert!(Instant::now() < until, "it never started");
            std::thread::sleep(Duration::from_millis(20));
        }
        // Long enough for the script to have started what it starts.
        std::thread::sleep(Duration::from_millis(500));
        assert!(custom_commands::stop(2004));
        let (end, took) = runner.join().unwrap();
        assert_eq!(
            end,
            CommandEnd {
                code: None,
                stopped: true
            }
        );
        assert!(took < Duration::from_secs(10), "it took {took:?} to stop");
        // What it started was stopped with it.
        std::thread::sleep(Duration::from_secs(4));
        assert!(!marker.exists(), "what it started kept running");
        // It isn't running any more.
        assert!(!custom_commands::stop(2004));
    }

    /// The files apps print to that are left for run `id`, in the temporary folder.
    fn app_files(id: u64) -> Vec<std::path::PathBuf> {
        let mark = format!("tributary-app-{}-{id}-", std::process::id());
        std::fs::read_dir(std::env::temp_dir())
            .unwrap()
            .filter_map(|entry| entry.ok().map(|entry| entry.path()))
            .filter(|path| {
                path.file_name()
                    .unwrap()
                    .to_string_lossy()
                    .starts_with(&mark)
            })
            .collect()
    }

    #[test]
    fn runs_an_app_printing_to_a_file_not_to_tributary() {
        let mut repo = TempRepo::new("custom-app-file");
        repo.commit("a.txt", "First");
        // Where its output goes: a pipe to Tributary, or a file of its own.
        script(
            &repo,
            "where.sh",
            "if [ -p /dev/stdout ]; then echo pipe; else echo file; fi; echo errors too >&2",
        );
        let (end, printed) = run(2006, repo.path(), "./tools/where.sh", &[]);
        assert_eq!(end.code, Some(0));
        // Its two pipes are read side by side, so either line can come first.
        let mut lines: Vec<&str> = printed.lines().collect();
        lines.sort();
        assert_eq!(lines, ["errors too", "pipe"]);
        let printed = RefCell::new(String::new());
        let end = when_free(|| {
            custom_commands::run_app(2007, repo.path(), "./tools/where.sh", &[], &|text| {
                printed.borrow_mut().push_str(&text)
            })
        })
        .unwrap();
        assert_eq!(
            end,
            CommandEnd {
                code: Some(0),
                stopped: false
            }
        );
        assert_eq!(printed.into_inner(), "file\nerrors too\n");
        // Its file goes once it has ended.
        assert!(app_files(2007).is_empty(), "left {:?}", app_files(2007));
    }

    #[test]
    fn passes_on_what_an_app_prints_as_it_comes_and_how_it_ended() {
        let mut repo = TempRepo::new("custom-app-stream");
        repo.commit("a.txt", "First");
        script(
            &repo,
            "editor.sh",
            "echo starting; sleep 1; echo ready; sleep 1; printf 'closing'; exit 4",
        );
        let started = Instant::now();
        let times = RefCell::new(Vec::<(Duration, String)>::new());
        let end = when_free(|| {
            custom_commands::run_app(2008, repo.path(), "./tools/editor.sh", &[], &|text| {
                times.borrow_mut().push((started.elapsed(), text))
            })
        })
        .unwrap();
        assert_eq!(end.code, Some(4));
        let times = times.into_inner();
        let all: String = times.iter().map(|(_, text)| text.as_str()).collect();
        // All of it, the last line too, though it didn't end with a new line.
        assert_eq!(all, "starting\nready\nclosing");
        let first = times
            .iter()
            .find(|(_, text)| text.contains("starting"))
            .unwrap();
        assert!(
            first.0 < Duration::from_millis(1500),
            "the first line came after {:?}",
            first.0
        );
        assert!(app_files(2008).is_empty());
    }

    #[test]
    fn stops_an_app_too() {
        let mut repo = TempRepo::new("custom-app-stop");
        repo.commit("a.txt", "First");
        script(&repo, "editor.sh", "echo open; sleep 30");
        let folder = repo.path().to_path_buf();
        let runner = std::thread::spawn(move || {
            when_free(|| custom_commands::run_app(2009, &folder, "./tools/editor.sh", &[], &|_| {}))
                .unwrap()
        });
        let until = Instant::now() + Duration::from_secs(10);
        while !custom_commands::is_running(2009) {
            assert!(Instant::now() < until, "it never started");
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(custom_commands::stop(2009));
        let end = runner.join().unwrap();
        assert_eq!(
            end,
            CommandEnd {
                code: None,
                stopped: true
            }
        );
        assert!(app_files(2009).is_empty());
    }

    #[test]
    fn says_why_an_app_couldnt_start_and_leaves_no_file() {
        let mut repo = TempRepo::new("custom-app-missing");
        repo.commit("a.txt", "First");
        let error = custom_commands::run_app(2010, repo.path(), "./tools/missing.sh", &[], &|_| {})
            .unwrap_err()
            .to_string();
        assert!(error.contains("missing.sh"), "{error}");
        assert!(app_files(2010).is_empty());
    }

    #[test]
    fn runs_one_command_once_at_a_time() {
        let mut repo = TempRepo::new("custom-twice");
        repo.commit("a.txt", "First");
        script(&repo, "wait.sh", "sleep 5");
        let folder = repo.path().to_path_buf();
        let runner = std::thread::spawn(move || {
            when_free(|| custom_commands::run(2005, &folder, "./tools/wait.sh", &[], &|_| {}))
        });
        let until = Instant::now() + Duration::from_secs(10);
        while !custom_commands::is_running(2005) {
            assert!(Instant::now() < until, "it never started");
            std::thread::sleep(Duration::from_millis(20));
        }
        let error = custom_commands::run(2005, repo.path(), "./tools/wait.sh", &[], &|_| {})
            .unwrap_err()
            .to_string();
        assert_eq!(error, "That command is running already.");
        assert!(custom_commands::stop(2005));
        let _ = runner.join().unwrap();
    }
}

#[cfg(windows)]
#[test]
fn runs_a_batch_script_in_the_repository_with_its_arguments() {
    let mut repo = TempRepo::new("custom-batch");
    repo.commit("a.txt", "First");
    let tools = repo.path().join("tools");
    std::fs::create_dir_all(&tools).unwrap();
    std::fs::write(tools.join("hello.cmd"), "@echo hello %~1\r\n@cd\r\n").unwrap();
    let (end, printed) = run(3001, repo.path(), "tools\\hello.cmd", &["feature/a b"]);
    assert_eq!(end.code, Some(0));
    let lines: Vec<&str> = printed.lines().collect();
    assert_eq!(lines[0], "hello feature/a b");
    assert_eq!(
        std::fs::canonicalize(lines[1].trim()).unwrap(),
        std::fs::canonicalize(repo.path()).unwrap()
    );
}

#[cfg(windows)]
#[test]
fn tells_a_windows_program_with_a_window_from_one_for_the_console() {
    let system = std::path::PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32");
    // rundll32 is made for windows; cmd and where work in the console.
    assert!(custom_commands::opens_a_window(
        &system.join("rundll32.exe")
    ));
    assert!(!custom_commands::opens_a_window(&system.join("cmd.exe")));
    assert!(!custom_commands::opens_a_window(&system.join("where.exe")));
    // Typed by name, found on the PATH.
    let repo = TempRepo::new("custom-app-windows");
    let path = std::env::var_os("PATH");
    assert!(custom_commands::is_app(
        "rundll32",
        repo.path(),
        path.as_deref(),
        None
    ));
    assert!(!custom_commands::is_app(
        "cmd",
        repo.path(),
        path.as_deref(),
        None
    ));
    // A batch script doesn't.
    let tools = repo.path().join("tools");
    std::fs::create_dir_all(&tools).unwrap();
    std::fs::write(tools.join("hello.cmd"), "@echo hello\r\n").unwrap();
    assert!(!custom_commands::is_app(
        "tools\\hello.cmd",
        repo.path(),
        path.as_deref(),
        None
    ));
}

#[cfg(windows)]
#[test]
fn runs_an_app_on_windows_passing_on_what_it_prints_to_its_file() {
    let mut repo = TempRepo::new("custom-app-batch");
    repo.commit("a.txt", "First");
    let tools = repo.path().join("tools");
    std::fs::create_dir_all(&tools).unwrap();
    std::fs::write(
        tools.join("editor.cmd"),
        "@echo starting\r\n@echo oops>&2\r\n",
    )
    .unwrap();
    let printed = RefCell::new(String::new());
    let end = custom_commands::run_app(3002, repo.path(), "tools\\editor.cmd", &[], &|text| {
        printed.borrow_mut().push_str(&text)
    })
    .unwrap();
    assert_eq!(
        end,
        CommandEnd {
            code: Some(0),
            stopped: false
        }
    );
    let printed = printed.into_inner();
    let lines: Vec<&str> = printed.lines().map(str::trim).collect();
    assert_eq!(lines, ["starting", "oops"]);
}
