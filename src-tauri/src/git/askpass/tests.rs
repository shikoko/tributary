use std::ffi::OsStr;
use std::net::{Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};

use super::helper::{ask_app, flatpak_helper, flatpak_script};
use super::server::{answer_in, port, reply};
use super::*;

fn read(prompt: &str) -> Question {
    Question::read(prompt, None)
}

#[test]
fn the_reply_carries_the_answer_or_none() {
    for answer in ["rosa", "", " = a passphrase with spaces ", "=starts with ="] {
        assert_eq!(
            answer_in(&reply(Some(answer))).as_deref(),
            Some(answer),
            "{answer:?}"
        );
    }
    // git and ssh read one line.
    assert_eq!(
        answer_in(&reply(Some("first\nsecond"))).as_deref(),
        Some("first")
    );
    assert_eq!(answer_in(&reply(None)), None);
    // A connection that closed before replying.
    assert_eq!(answer_in(""), None);
}

#[test]
fn reads_what_git_asks() {
    assert_eq!(
        read("Username for 'https://gitlab.com': "),
        Question::SignIn {
            host: "gitlab.com".into()
        }
    );
    assert_eq!(
        read("Password for 'https://maya@gitlab.com': "),
        Question::Password {
            host: "gitlab.com".into(),
            user: Some("maya".into())
        }
    );
    // With a port and a path, and a user name git wrote with %XX.
    assert_eq!(
        read("Password for 'https://maya%40studio.com@git.studio.com:8443/team': "),
        Question::Password {
            host: "git.studio.com:8443".into(),
            user: Some("maya@studio.com".into())
        }
    );
    assert_eq!(
        read("Username for 'http://127.0.0.1:4173': "),
        Question::SignIn {
            host: "127.0.0.1:4173".into()
        }
    );
}

#[test]
fn reads_what_ssh_asks() {
    assert_eq!(
        read("Enter passphrase for key '/home/maya/.ssh/id_ed25519': "),
        Question::Passphrase {
            key: Some("/home/maya/.ssh/id_ed25519".into())
        }
    );
    // ssh-keygen, signing a commit.
    assert_eq!(
        read("Enter passphrase for \"/home/maya/.ssh/signing\": "),
        Question::Passphrase {
            key: Some("/home/maya/.ssh/signing".into())
        }
    );
    assert_eq!(
        read("Enter passphrase: "),
        Question::Passphrase { key: None }
    );
    assert_eq!(
        read("git@example.com's password: "),
        Question::Password {
            host: "example.com".into(),
            user: Some("git".into())
        }
    );
    assert_eq!(
        read("(maya@build.studio.com) Password: "),
        Question::Password {
            host: "build.studio.com".into(),
            user: Some("maya".into())
        }
    );
    assert_eq!(
        read(
            "The authenticity of host 'gitlab.com (172.65.251.78)' can't be established.\n\
                 ED25519 key fingerprint is SHA256:eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8.\n\
                 This key is not known by any other names.\n\
                 Are you sure you want to continue connecting (yes/no/[fingerprint])? "
        ),
        Question::NewHost {
            host: "gitlab.com".into(),
            key_type: Some("ED25519".into()),
            fingerprint: Some("SHA256:eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8".into())
        }
    );
    // A host key that matches another name's: a yes or no in ssh's words.
    let warning = "Warning: the ED25519 host key for 'git.studio.com' differs from the key \
                       for the IP address '10.0.0.4'\nAre you sure you want to continue \
                       connecting (yes/no)? ";
    assert_eq!(
        read(warning),
        Question::Confirm {
            text: warning.trim().into()
        }
    );
    // How ssh says to ask: a notice to touch a security key, or a yes or no.
    assert_eq!(
        Question::read(
            "Confirm user presence for key ED25519-SK SHA256:x0P8",
            Some("none")
        ),
        Question::Touch {
            text: "Confirm user presence for key ED25519-SK SHA256:x0P8".into()
        }
    );
    assert_eq!(
        Question::read("Allow use of key id_ed25519?", Some("confirm")),
        Question::Confirm {
            text: "Allow use of key id_ed25519?".into()
        }
    );
    assert_eq!(
        read("Verification code: "),
        Question::Other {
            text: "Verification code:".into()
        }
    );
}

#[test]
fn names_the_command_asking() {
    assert_eq!(command_name(&["push", "--progress", "origin"]), "push");
    assert_eq!(
        command_name(&["-c", "credential.helper=", "fetch", "--all"]),
        "fetch"
    );
    assert_eq!(command_name(&["--no-pager", "pull"]), "pull");
    assert_eq!(command_name(&[]), "");
}

#[test]
fn makes_a_new_key_for_each_command() {
    let (one, two) = (new_key().unwrap(), new_key().unwrap());
    assert_eq!(one.len(), 48);
    assert!(one.chars().all(|c| c.is_ascii_hexdigit()));
    assert_ne!(one, two);
}

#[test]
fn the_flatpak_s_helper_starts_the_app_in_its_sandbox() {
    let script = flatpak_script(
        "io.github.shikoko.tributary",
        Path::new("/app/lib/tributary/usr/bin/tributary"),
    );
    assert!(script.starts_with("#!/bin/sh\n"));
    assert!(script.ends_with(
        "TRIBUTARY_ASKER=$PPID exec flatpak run --command='/app/lib/tributary/usr/bin/tributary' \
             'io.github.shikoko.tributary' \"$@\"\n"
    ));
    // A quote in a path can't end the quoting early.
    assert!(flatpak_script("app", Path::new("/it's/here")).contains(r"'/it'\''s/here'"));

    let folder =
        std::env::temp_dir().join(format!("tributary-flatpak-askpass-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    let made = flatpak_helper(&folder, "io.github.shikoko.tributary", Path::new("/app/x")).unwrap();
    assert_eq!(made, folder.join("tributary-askpass"));
    assert_eq!(
        std::fs::read_to_string(&made).unwrap(),
        flatpak_script("io.github.shikoko.tributary", Path::new("/app/x"))
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&made).unwrap().permissions().mode();
        assert_eq!(mode & 0o111, 0o111, "it can't be run");
    }
    let _ = std::fs::remove_dir_all(&folder);
}

#[test]
fn background_work_and_a_window_nobody_set_up_never_ask() {
    let git = Git {
        executable: PathBuf::from("git"),
        workdir: std::env::temp_dir(),
        background: false,
        wsl: None,
    };
    // No window listens in these tests: git asks nothing, as before.
    assert!(Prompts::start(&git, &["push"]).is_none());
    assert!(Prompts::start(&git.in_background(), &["fetch"]).is_none());
    assert!(!cancelled(&None));
}

#[test]
fn the_helper_says_no_when_the_app_cant_be_reached() {
    // Nothing listens there, or it isn't the app's address at all.
    let closed = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = closed.local_addr().unwrap().port();
    drop(closed);
    let value = format!("{port}:abc");
    assert_eq!(ask_app(OsStr::new(&value), "Password: ", None, None), None);
    assert_eq!(
        ask_app(OsStr::new("nonsense"), "Password: ", None, None),
        None
    );
}

#[test]
fn the_app_answers_only_a_command_s_own_key() {
    let port = port().unwrap();
    // A key no command has: no answer, and nothing asked.
    let value = format!("{port}:{}", new_key().unwrap());
    assert_eq!(
        ask_app(OsStr::new(&value), "Enter passphrase: ", None, Some(1)),
        None
    );
}
