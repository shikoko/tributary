use std::time::Duration;

use super::*;

#[test]
fn asks_git_for_its_messages_in_english() {
    let command = command(Path::new("git"));
    let language = command
        .get_envs()
        .find(|(name, _)| *name == "LANGUAGE")
        .and_then(|(_, value)| value);
    assert_eq!(language, Some(std::ffi::OsStr::new("en")));
}

#[test]
fn gives_git_the_path_programs_are_found_on() {
    let command = command(Path::new("git"));
    let path = command
        .get_envs()
        .find(|(name, _)| *name == "PATH")
        .and_then(|(_, value)| value)
        .map(std::ffi::OsStr::to_owned);
    assert_eq!(path, crate::host::search_path());
}

#[cfg(unix)]
#[test]
fn quiet_work_never_opens_git_s_password_window() {
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;
    let folder = std::env::temp_dir().join(format!("tributary-askpass-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    // A password window that leaves a mark when git opens it, and answers "rosa", set
    // up as KDE sets up ksshaskpass (through SSH_ASKPASS, which git falls back to).
    let mark = folder.join("asked");
    let askpass = folder.join("askpass.sh");
    std::fs::write(
        &askpass,
        format!("#!/bin/sh\ntouch '{}'\necho rosa\n", mark.display()),
    )
    .unwrap();
    std::fs::set_permissions(&askpass, std::fs::Permissions::from_mode(0o755)).unwrap();
    // `git credential fill` with no credential helper, so git has to ask.
    let fill = |quiet: &[(&str, &str)]| {
        let mut child = command(Path::new("git"))
            .args(["-c", "credential.helper=", "credential", "fill"])
            .env_remove("GIT_ASKPASS")
            .env("SSH_ASKPASS", &askpass)
            .env("GIT_TERMINAL_PROMPT", "0")
            .envs(quiet.iter().copied())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let mut stdin = child.stdin.take().unwrap();
        stdin
            .write_all(b"protocol=https\nhost=example.com\n\n")
            .unwrap();
        drop(stdin);
        String::from_utf8_lossy(&child.wait_with_output().unwrap().stdout).into_owned()
    };

    // Without it, git opens the password window.
    assert!(fill(&[]).contains("username=rosa"));
    assert!(mark.exists(), "git didn't open the password window");
    // With it, it never does, and gives up instead.
    std::fs::remove_file(&mark).unwrap();
    assert!(!fill(&QUIET).contains("username"));
    assert!(!mark.exists(), "quiet work opened the password window");
    let _ = std::fs::remove_dir_all(&folder);

    // Background work is quiet; what someone asked for may still ask them.
    let git = Git {
        executable: PathBuf::from("git"),
        wsl: None,
        workdir: folder,
        background: false,
    };
    assert!(git.quiet().is_empty());
    assert_eq!(git.in_background().quiet(), &QUIET);
}

#[cfg(unix)]
#[test]
fn quiet_work_never_opens_git_credential_manager_s_window() {
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;
    let folder = std::env::temp_dir().join(format!("tributary-gcm-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    // A credential helper that behaves as Git Credential Manager did for GitLab before
    // 2.1: it opens its sign-in window (leaving a mark) unless told to open no windows,
    // whatever GCM_INTERACTIVE says.
    let mark = folder.join("asked");
    let helper = folder.join("helper.sh");
    std::fs::write(
        &helper,
        format!(
            "#!/bin/sh\n[ \"$1\" = get ] || exit 0\ncat > /dev/null\n\
             [ \"$GCM_GUI_PROMPT\" = false ] && exit 0\n\
             touch '{}'\necho username=sam\necho password=token\n",
            mark.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&helper, std::fs::Permissions::from_mode(0o755)).unwrap();
    let fill = |quiet: &[(&str, &str)]| {
        let mut child = command(Path::new("git"))
            .args([
                "-c",
                "credential.helper=",
                "-c",
                &format!("credential.helper={}", helper.display()),
                "credential",
                "fill",
            ])
            .env("GIT_TERMINAL_PROMPT", "0")
            .envs(quiet.iter().copied())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let mut stdin = child.stdin.take().unwrap();
        stdin
            .write_all(b"protocol=https\nhost=gitlab.com\n\n")
            .unwrap();
        drop(stdin);
        String::from_utf8_lossy(&child.wait_with_output().unwrap().stdout).into_owned()
    };

    // Asked for, the window opens.
    assert!(fill(&[]).contains("password=token"));
    assert!(mark.exists(), "the helper didn't open its window");
    // Quietly, it doesn't, and there's no sign-in.
    std::fs::remove_file(&mark).unwrap();
    assert!(!fill(&QUIET).contains("password"));
    assert!(
        !mark.exists(),
        "quiet work opened Git Credential Manager's window"
    );
    let _ = std::fs::remove_dir_all(&folder);
}

#[test]
fn waits_for_a_background_refresh_of_the_index() {
    let folder = std::env::temp_dir().join(format!("tributary-refresh-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let refreshing = refreshing_index(&folder).unwrap();
    assert!(
        refreshing_index(&folder).is_none(),
        "two refreshes of one index at once"
    );

    // A command someone asked for waits until the refresh is done.
    let git = Git {
        executable: PathBuf::from("git"),
        wsl: None,
        workdir: folder.clone(),
        background: false,
    };
    let started = Instant::now();
    let release = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(300));
        drop(refreshing);
    });
    drop(git.use_index());
    assert!(started.elapsed() >= Duration::from_millis(250));
    release.join().unwrap();

    // Background work doesn't wait, and neither does another repository.
    let _refreshing = refreshing_index(&folder).unwrap();
    let started = Instant::now();
    assert!(git.in_background().use_index().is_none());
    let elsewhere = Git {
        workdir: folder.join("elsewhere"),
        ..git.clone()
    };
    drop(elsewhere.use_index());
    assert!(started.elapsed() < Duration::from_millis(200));
    let _ = std::fs::remove_dir_all(&folder);
}

#[test]
fn the_index_isnt_refreshed_while_a_command_runs() {
    let folder = std::env::temp_dir().join(format!("tributary-in-use-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    // A rebase, say, and something else asked for meanwhile.
    let rebase = use_index(&folder);
    let other = use_index(&folder);
    assert!(refreshing_index(&folder).is_none());
    drop(other);
    assert!(refreshing_index(&folder).is_none(), "the rebase still runs");
    assert!(refreshing_index(&folder.join("elsewhere")).is_some());
    drop(rebase);
    assert!(refreshing_index(&folder).is_some());
    let _ = std::fs::remove_dir_all(&folder);
}

#[test]
fn background_work_leaves_the_index_unlocked() {
    let git = Git {
        executable: PathBuf::from("git"),
        wsl: None,
        workdir: std::env::temp_dir(),
        background: false,
    };
    let locks = |git: &Git, env: &[(&str, &str)]| {
        git.command(&["status"], env)
            .get_envs()
            .find(|(name, _)| *name == "GIT_OPTIONAL_LOCKS")
            .and_then(|(_, value)| value.map(|value| value.to_string_lossy().into_owned()))
    };
    assert_eq!(locks(&git, &[]), None);
    assert_eq!(locks(&git.in_background(), &[]).as_deref(), Some("0"));
    // Refreshing the index is what the lock is for.
    let refresh = [("GIT_OPTIONAL_LOCKS", "1")];
    assert_eq!(locks(&git.in_background(), &refresh).as_deref(), Some("1"));
}
