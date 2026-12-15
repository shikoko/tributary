//! Asking for passwords: git and ssh ask Tributary (started again as a small helper), the
//! window answers, and the answer goes to git once. These run the real app as the helper,
//! the real git, and, for SSH, a stand-in for ssh that asks the way it does (or the real
//! ssh-keygen, signing a commit with a key that has a passphrase).

// Test helpers may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use common::{TempRepo, remote_turn};
use tributary_lib::actions::{self, Action};
use tributary_lib::error::ErrorKind;
use tributary_lib::git::askpass::{self, GitPrompt, GitPromptAnswer, PromptEvent, Question};

/// The window: what it's asked, in order. Set up once, with the app as the helper.
fn window() -> MutexGuard<'static, Receiver<PromptEvent>> {
    static WINDOW: OnceLock<Mutex<Receiver<PromptEvent>>> = OnceLock::new();
    let window = WINDOW.get_or_init(|| {
        askpass::use_helper(env!("CARGO_BIN_EXE_tributary"));
        let (send, receive) = channel();
        let send = Mutex::new(send);
        askpass::on_prompt(move |event| {
            let _ = send.lock().unwrap().send(event);
        });
        Mutex::new(receive)
    });
    let window = window.lock().unwrap_or_else(|e| e.into_inner());
    // Nothing left over from another test.
    while window.try_recv().is_ok() {}
    window
}

/// The next question the window is asked.
fn asked(window: &Receiver<PromptEvent>) -> GitPrompt {
    match window.recv_timeout(Duration::from_secs(30)) {
        Ok(PromptEvent::Ask(prompt)) => prompt,
        other => panic!("expected a question, got {other:?}"),
    }
}

/// Nothing more is asked for a while.
fn nothing_more(window: &Receiver<PromptEvent>) {
    match window.recv_timeout(Duration::from_millis(500)) {
        Err(RecvTimeoutError::Timeout) => {}
        other => panic!("expected nothing more, got {other:?}"),
    }
}

/// What's typed in the window: for SSH's questions, which only run on Unix here.
#[cfg(unix)]
fn typed(text: &str) -> Option<GitPromptAnswer> {
    Some(GitPromptAnswer {
        text: text.into(),
        password: None,
    })
}

fn fetch() -> Action {
    Action::Fetch {
        background: false,
        update_others: false,
    }
}

/// Run `action` on another thread, as the app does, while the test plays the window.
fn start(
    repo: &TempRepo,
    action: Action,
) -> std::thread::JoinHandle<Result<String, (String, Option<ErrorKind>)>> {
    let path = repo.path().to_owned();
    std::thread::spawn(move || {
        actions::run(&path, action).map_err(|error| (error.to_string(), error.kind()))
    })
}

/// A site that wants a user name and password over HTTP, and refuses every one: what git
/// sent, once it has.
fn refusing_site() -> (String, std::thread::JoinHandle<Option<String>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("127.0.0.1:{}", listener.local_addr().unwrap().port());
    let site = std::thread::spawn(move || {
        for stream in listener.incoming().take(4) {
            let mut stream = stream.unwrap();
            let mut sent = None;
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line.trim().is_empty() {
                    break;
                }
                if let Some(value) = line
                    .split_once(':')
                    .filter(|(name, _)| name.eq_ignore_ascii_case("authorization"))
                {
                    sent = Some(value.1.trim().to_owned());
                }
            }
            let _ = stream.write_all(
                b"HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"notebook\"\r\n\
                  Content-Length: 0\r\nConnection: close\r\n\r\n",
            );
            if sent.is_some() {
                return sent;
            }
        }
        None
    });
    (address, site)
}

#[test]
fn asks_for_a_user_name_and_password_once_for_an_https_remote() {
    let _turn = remote_turn();
    let window = window();
    let (address, site) = refusing_site();
    let repo = TempRepo::new("askpass-https");
    repo.git(&[
        "remote",
        "add",
        "origin",
        &format!("http://{address}/team/notebook.git"),
    ]);
    // Straight to it, whatever proxy this computer has.
    repo.git(&["config", "remote.origin.proxy", ""]);

    let fetching = start(&repo, fetch());
    // git asks for the user name, then the password: the window asks for both at once.
    let prompt = asked(&window);
    assert_eq!(
        prompt.question,
        Question::SignIn {
            host: address.clone()
        }
    );
    assert_eq!(prompt.command, "fetch");
    assert!(!prompt.again);
    askpass::answer(
        prompt.id,
        Some(GitPromptAnswer {
            text: "maya".into(),
            password: Some("rosa".into()),
        }),
    );
    // The password typed with it goes to git's next question, without asking again.
    nothing_more(&window);
    assert_eq!(
        site.join().unwrap().as_deref(),
        Some("Basic bWF5YTpyb3Nh"),
        "git didn't send maya:rosa"
    );
    // The site refused it: a sign-in failure, not a cancel.
    let (message, kind) = fetching.join().unwrap().unwrap_err();
    assert!(
        matches!(kind, Some(ErrorKind::SignIn { .. })),
        "{kind:?}: {message}"
    );
    assert!(!message.contains("rosa"), "the password is in: {message}");
}

#[test]
fn background_fetches_never_ask() {
    let _turn = remote_turn();
    let window = window();
    let (address, _site) = refusing_site();
    let repo = TempRepo::new("askpass-background");
    repo.git(&[
        "remote",
        "add",
        "origin",
        &format!("http://{address}/team/notebook.git"),
    ]);
    repo.git(&["config", "remote.origin.proxy", ""]);
    let result = actions::run(
        repo.path(),
        Action::Fetch {
            background: true,
            update_others: false,
        },
    );
    assert!(result.is_err());
    nothing_more(&window);
}

#[test]
fn only_actions_someone_started_ask() {
    let _turn = remote_turn();
    let window = window();
    let (address, _site) = refusing_site();
    let mut repo = TempRepo::new("askpass-lookup");
    repo.commit("notes.md", "First");
    repo.git(&[
        "remote",
        "add",
        "origin",
        &format!("http://{address}/team/notebook.git"),
    ]);
    repo.git(&["config", "remote.origin.proxy", ""]);
    // What the Push tags window looks up as it opens: it fails, as before, rather than ask.
    let path = repo.path().to_owned();
    let looking = std::thread::spawn(move || actions::tags_to_push(&path, None).is_err());
    nothing_more(&window);
    assert!(
        looking.join().unwrap(),
        "the lookup worked without a password"
    );
}

#[test]
fn a_remote_fetch_all_leaves_out_is_never_asked() {
    let _turn = remote_turn();
    let window = window();
    let (address, _site) = refusing_site();
    let mut origin = TempRepo::new("askpass-skipped-origin");
    origin.commit("notes.md", "First");
    let repo = TempRepo::new("askpass-skipped");
    repo.git(&[
        "remote",
        "add",
        "origin",
        &origin.path().display().to_string(),
    ]);
    // An address kept for links only, never fetched from (as the demo's GitHub remote is).
    repo.git(&[
        "remote",
        "add",
        "github",
        &format!("http://{address}/team/notebook.git"),
    ]);
    repo.git(&["config", "remote.github.skipFetchAll", "true"]);
    repo.git(&["config", "remote.github.proxy", ""]);
    let fetched = start(&repo, fetch());
    nothing_more(&window);
    let message = fetched.join().unwrap().unwrap();
    assert!(message.starts_with("Fetched from"), "{message}");
}

/// A remote over SSH, through `ssh`: a script standing in for ssh, which asks the way ssh
/// does, through `SSH_ASKPASS`, then serves the repository from this computer.
#[cfg(unix)]
fn over_ssh(name: &str, ssh: &str) -> (TempRepo, TempRepo) {
    use std::os::unix::fs::PermissionsExt;
    let mut remote = TempRepo::new(&format!("{name}-remote"));
    remote.commit("notes.md", "First");
    let repo = TempRepo::new(name);
    let script = repo.path().join(".git").join("ssh.sh");
    std::fs::write(&script, ssh).unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
    repo.git(&["config", "core.sshCommand", &script.display().to_string()]);
    // Called with the host and the command only (no options).
    repo.git(&["config", "ssh.variant", "simple"]);
    repo.git(&[
        "remote",
        "add",
        "origin",
        &format!("ssh://git@example.test{}", remote.path().display()),
    ]);
    (repo, remote)
}

/// Like ssh with a key that has a passphrase: three tries, then a password (which the
/// server here never takes).
#[cfg(unix)]
const SSH_WITH_A_PASSPHRASE: &str = r#"#!/bin/sh
for arg; do last=$arg; done
tries=0
while [ $tries -lt 3 ]; do
  answer=$("$SSH_ASKPASS" "Enter passphrase for key '/home/maya/.ssh/id_ed25519': ") || break
  [ "$answer" = "rosa" ] && exec sh -c "$last"
  tries=$((tries + 1))
done
"$SSH_ASKPASS" "git@example.test's password: " > /dev/null
echo "git@example.test: Permission denied (publickey)." >&2
exit 255
"#;

#[cfg(unix)]
#[test]
fn asks_for_an_ssh_key_s_passphrase_again_when_it_was_wrong() {
    let _turn = remote_turn();
    let window = window();
    let (repo, _remote) = over_ssh("askpass-ssh", SSH_WITH_A_PASSPHRASE);

    let fetching = start(&repo, fetch());
    let first = asked(&window);
    assert_eq!(
        first.question,
        Question::Passphrase {
            key: Some("/home/maya/.ssh/id_ed25519".into())
        }
    );
    assert!(!first.again);
    assert_eq!(first.folder, repo.path().display().to_string());
    askpass::answer(first.id, typed("tulip"));
    let second = asked(&window);
    assert!(
        second.again,
        "a wrong passphrase is asked for again, saying so"
    );
    askpass::answer(second.id, typed("rosa"));
    fetching.join().unwrap().unwrap();
    assert!(!repo.git(&["rev-parse", "origin/main"]).is_empty());
    nothing_more(&window);
}

#[cfg(unix)]
#[test]
fn cancelling_stops_the_command_asking_and_it_ends_as_cancelled() {
    let _turn = remote_turn();
    let window = window();
    let (repo, _remote) = over_ssh("askpass-cancel", SSH_WITH_A_PASSPHRASE);

    let fetching = start(&repo, fetch());
    let prompt = asked(&window);
    askpass::answer(prompt.id, None);
    // ssh goes on to ask for a password, which is refused without asking.
    let (message, kind) = fetching.join().unwrap().unwrap_err();
    assert_eq!(kind, Some(ErrorKind::Cancelled), "{message}");
    nothing_more(&window);
}

#[cfg(unix)]
#[test]
fn a_question_closes_when_its_command_is_stopped() {
    let _turn = remote_turn();
    let window = window();
    let (repo, _remote) = over_ssh("askpass-stopped", SSH_WITH_A_PASSPHRASE);

    let fetching = start(&repo, fetch());
    let prompt = asked(&window);
    // Cancelled from the progress bar, with the window still open.
    assert!(tributary_lib::git::cancel(Some(repo.path())));
    match window.recv_timeout(Duration::from_secs(30)) {
        Ok(PromptEvent::Closed(id)) => assert_eq!(id, prompt.id),
        other => panic!("expected it to close, got {other:?}"),
    }
    let (_, kind) = fetching.join().unwrap().unwrap_err();
    assert_eq!(kind, Some(ErrorKind::Cancelled));
    // Answering it afterwards does nothing.
    askpass::answer(prompt.id, typed("rosa"));
    nothing_more(&window);
}

#[cfg(unix)]
#[test]
fn a_notice_closes_when_ssh_stops_it() {
    let _turn = remote_turn();
    let window = window();
    // Like ssh with a security key: it shows a notice to touch it, and stops it once it's
    // touched.
    let (repo, _remote) = over_ssh(
        "askpass-touch",
        r#"#!/bin/sh
for arg; do last=$arg; done
SSH_ASKPASS_PROMPT=none "$SSH_ASKPASS" "Confirm user presence for key ED25519-SK SHA256:x0P8" &
notice=$!
sleep 2
kill $notice
exec sh -c "$last"
"#,
    );
    let fetching = start(&repo, fetch());
    let prompt = asked(&window);
    assert!(
        matches!(&prompt.question, Question::Touch { text } if text.starts_with("Confirm user presence")),
        "{:?}",
        prompt.question
    );
    match window.recv_timeout(Duration::from_secs(30)) {
        Ok(PromptEvent::Closed(id)) => assert_eq!(id, prompt.id),
        other => panic!("expected it to close, got {other:?}"),
    }
    fetching.join().unwrap().unwrap();
}

#[cfg(unix)]
#[test]
fn asks_for_a_new_host_s_key() {
    let _turn = remote_turn();
    let window = window();
    let (repo, _remote) = over_ssh(
        "askpass-host",
        r#"#!/bin/sh
for arg; do last=$arg; done
answer=$("$SSH_ASKPASS" "The authenticity of host 'example.test (192.0.2.7)' can't be established.
ED25519 key fingerprint is SHA256:eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8.
This key is not known by any other names.
Are you sure you want to continue connecting (yes/no/[fingerprint])? ")
[ "$answer" = yes ] && exec sh -c "$last"
echo "Host key verification failed." >&2
exit 255
"#,
    );
    let fetching = start(&repo, fetch());
    let prompt = asked(&window);
    assert_eq!(
        prompt.question,
        Question::NewHost {
            host: "example.test".into(),
            key_type: Some("ED25519".into()),
            fingerprint: Some("SHA256:eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8".into()),
        }
    );
    askpass::answer(prompt.id, typed("yes"));
    fetching.join().unwrap().unwrap();
}

/// The real OpenSSH: git signs a commit with an SSH key that has a passphrase, and
/// ssh-keygen asks for it through the app.
#[cfg(unix)]
#[test]
fn signs_a_commit_with_an_ssh_key_that_has_a_passphrase() {
    use std::process::Command;
    let _turn = remote_turn();
    let window = window();
    let mut repo = TempRepo::new("askpass-signing");
    let key = repo.path().join(".git").join("signing_key");
    let made = Command::new("ssh-keygen")
        .args([
            "-q",
            "-t",
            "ed25519",
            "-N",
            "rosa",
            "-C",
            "maya@example.com",
            "-f",
        ])
        .arg(&key)
        .output();
    if !made.is_ok_and(|made| made.status.success()) {
        eprintln!("skipped: ssh-keygen isn't installed, or couldn't make a key");
        return;
    }
    repo.commit("notes.md", "First");
    // Who commits: the app's git has no identity of its own here.
    repo.git(&["config", "user.name", "Maya Chen"]);
    repo.git(&["config", "user.email", "maya@example.com"]);
    repo.git(&["config", "gpg.format", "ssh"]);
    repo.git(&["config", "user.signingkey", &key.display().to_string()]);
    repo.git(&["config", "commit.gpgsign", "true"]);
    std::fs::write(repo.path().join("notes.md"), "Second\n").unwrap();
    repo.git(&["add", "notes.md"]);

    let committing = start(
        &repo,
        Action::Commit {
            message: "Second".into(),
            amend: false,
            no_verify: false,
        },
    );
    let prompt = match window.recv_timeout(Duration::from_secs(30)) {
        Ok(PromptEvent::Ask(prompt)) => prompt,
        // Say why: the commit may have failed before it signed.
        other => panic!(
            "expected the passphrase question, got {other:?}; the commit: {:?}",
            committing.join()
        ),
    };
    assert!(
        matches!(prompt.question, Question::Passphrase { .. }),
        "{:?}",
        prompt.question
    );
    assert_eq!(prompt.command, "commit");
    askpass::answer(prompt.id, typed("rosa"));
    committing.join().unwrap().unwrap();
    let signature = repo.git(&["cat-file", "commit", "HEAD"]);
    assert!(
        signature.contains("-----BEGIN SSH SIGNATURE-----"),
        "{signature}"
    );
}
