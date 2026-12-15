//! Asking for a password, a passphrase or a yes or no when git needs one for something
//! someone asked for, like a push or a pull.
//!
//! git, and ssh, which git runs to reach a remote over SSH, ask a program for these when
//! there's no terminal to ask in: the one `SSH_ASKPASS` names (git uses it too, when
//! neither `GIT_ASKPASS` nor `core.askPass` names another). For the git Tributary runs, that
//! program is Tributary itself, started again as a small helper ([`helper`]): it hands the
//! question to the running app over a connection on this computer, and prints the answer
//! for git or ssh to read. The app shows a window for it ([`on_prompt`]), and the answer is
//! used once and never kept: not in a file, not in the activity log, and not past the
//! command that asked.
//!
//! Only commands someone asked for can ask: those Tributary runs on its own (a background
//! fetch) never do. Each command gets a one-time key ([`Prompts`]), the helper has to give
//! it, and it stops working when the command ends. One action can run git more than once
//! (a fetch, then a look at which branches the remote still has), and ssh connects to each
//! remote on its own: an answer is asked for once in an action ([`OneAction`]), and
//! forgotten when it ends. Asked again by the same program (ssh trying again), it was
//! wrong, and the window asks again. A password manager or a window of its own
//! that someone set up for git or ssh (`GIT_ASKPASS`, `core.askPass`, `SSH_ASKPASS`) is
//! still the one that asks.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{LazyLock, Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::Git;

/// The variable that tells Tributary, started by git or ssh, that it's the helper: where the
/// running app listens, and the command's key (`<port>:<key>`).
pub const VARIABLE: &str = "TRIBUTARY_ASKPASS";

/// What git or ssh asked, read from its wording.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(rename = "GitQuestion")]
pub enum Question {
    /// The passphrase of an SSH key: `key` is its file, when ssh said.
    Passphrase { key: Option<String> },
    /// A user name for a site, over HTTPS. git asks for the password next, so the window
    /// asks for both at once.
    SignIn { host: String },
    /// A password: for an account on a site over HTTPS, or for an SSH server.
    Password { host: String, user: Option<String> },
    /// ssh hasn't connected to `host` before, and asks whether its key is the right one.
    NewHost {
        host: String,
        /// Like "ED25519".
        key_type: Option<String>,
        /// Like "SHA256:eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8".
        fingerprint: Option<String>,
    },
    /// ssh is waiting for a security key to be touched. It needs no answer: the window closes
    /// by itself once it's done.
    Touch { text: String },
    /// A yes or no ssh asks, in its own words.
    Confirm { text: String },
    /// Something else, in git's or ssh's own words.
    Other { text: String },
}

/// A question for the window, about a command someone started.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GitPrompt {
    /// What answers it.
    pub id: u64,
    pub question: Question,
    /// The folder the command runs in.
    pub folder: String,
    /// The git command asking: "push", "fetch", "pull", "clone", …
    pub command: String,
    /// The same question was asked before in this command: the answer didn't work.
    pub again: bool,
}

/// What the window says to git or ssh.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct GitPromptAnswer {
    /// The password or passphrase; the user name for a sign-in; "yes" to a yes or no.
    pub text: String,
    /// With a user name, its password, for git's next question.
    #[ts(optional)]
    #[serde(default)]
    pub password: Option<String>,
}

/// What the window is told.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PromptEvent {
    /// Ask this.
    Ask(GitPrompt),
    /// The question with this id isn't waiting any more (its command ended, or ssh stopped
    /// asking): close it.
    Closed(u64),
}

type Listener = Box<dyn Fn(PromptEvent) + Send + Sync>;
static LISTENER: OnceLock<Listener> = OnceLock::new();

/// Show the questions git asks from now on with `listener`. Until it's set, git isn't given
/// the helper, and asks nothing, as before.
pub fn on_prompt(listener: impl Fn(PromptEvent) + Send + Sync + 'static) {
    let _ = LISTENER.set(Box::new(listener));
}

fn tell(event: PromptEvent) {
    if let Some(listener) = LISTENER.get() {
        listener(event);
    }
}

/// Answer question `id`: with what was typed, or None when it was cancelled. A question that
/// isn't waiting any more is left alone.
pub fn answer(id: u64, answer: Option<GitPromptAnswer>) {
    let waiting = WAITING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(reply) = waiting.get(&id) {
        let _ = reply.send(Reply::Answer(answer));
    }
}

/// What came of a question.
enum Reply {
    Answer(Option<GitPromptAnswer>),
    /// It isn't waiting any more: the helper stopped, or the command ended.
    Gone,
}

/// A command that may ask, while it runs.
struct Session {
    folder: String,
    command: String,
    /// The questions asked so far, in git's or ssh's words, and the program that asked
    /// each (its process id, when known).
    asked: Vec<(String, Option<u32>)>,
    /// Where its answers are kept until the action ends: the action's, or its own.
    memory: u64,
    /// The memory is its own, to forget when it ends.
    own_memory: bool,
    /// The password typed with a user name, for the site's (`.0`) password question that
    /// git asks next. Kept only until then.
    password: Option<(String, String)>,
    /// A question was cancelled: the command stops asking.
    cancelled: bool,
    /// The questions waiting for an answer.
    open: Vec<u64>,
}

static SESSIONS: LazyLock<Mutex<HashMap<String, Session>>> = LazyLock::new(Default::default);
static WAITING: LazyLock<Mutex<HashMap<u64, Sender<Reply>>>> = LazyLock::new(Default::default);
/// The answers given in each action (or command, outside one), by question, until it ends.
static MEMORY: LazyLock<Mutex<HashMap<u64, HashMap<String, GitPromptAnswer>>>> =
    LazyLock::new(Default::default);
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

std::thread_local! {
    /// The action running on this thread, whose answers its git commands share.
    static ACTION: std::cell::Cell<Option<u64>> = const { std::cell::Cell::new(None) };
}

/// While an action someone asked for runs (on this thread): its git commands share their
/// answers, so a fetch that runs git twice asks once. Forgotten when it's dropped.
pub struct OneAction(Option<u64>);

impl OneAction {
    pub fn start() -> OneAction {
        // Inside another action, it's part of that one.
        if ACTION.get().is_some() {
            return OneAction(None);
        }
        let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
        ACTION.set(Some(id));
        OneAction(Some(id))
    }
}

impl Drop for OneAction {
    fn drop(&mut self) {
        if let Some(id) = self.0 {
            ACTION.set(None);
            MEMORY.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
        }
    }
}

/// Where the app listens for the helper, once it's started: None if it couldn't.
fn port() -> Option<u16> {
    static PORT: OnceLock<Option<u16>> = OnceLock::new();
    *PORT.get_or_init(|| listen().ok())
}

/// Listen for the helper, on this computer only.
fn listen() -> std::io::Result<u16> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let port = listener.local_addr()?.port();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            std::thread::spawn(move || serve(stream));
        }
    });
    Ok(port)
}

/// The most a request can be: a question, its key and a word about how to ask it.
const MOST: u64 = 64 * 1024;

#[derive(Serialize, Deserialize)]
struct Request {
    key: String,
    prompt: String,
    /// The process id of the program asking (ssh, or git), when the helper knows it.
    #[serde(default)]
    asker: Option<u32>,
    /// `SSH_ASKPASS_PROMPT`: "confirm" for a yes or no, "none" for a notice.
    #[serde(default)]
    style: Option<String>,
}

/// The app's reply to the helper: `=` and the answer's first line (git and ssh read one), or
/// an empty line when there's none (cancelled, or not answered). Plain text, read back by
/// [`answer_in`].
fn reply(answer: Option<&str>) -> String {
    match answer {
        Some(answer) => format!("={}\n", answer.lines().next().unwrap_or_default()),
        None => "\n".to_owned(),
    }
}

/// The answer in the app's [`reply`], if it has one.
fn answer_in(reply: &str) -> Option<String> {
    reply
        .strip_prefix('=')
        .map(|answer| answer.trim_end_matches(['\n', '\r']).to_owned())
}

/// One question from the helper: read it, wait for the answer, and send it back.
fn serve(stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let Ok(reading) = stream.try_clone() else {
        return;
    };
    let mut line = String::new();
    if BufReader::new(reading.take(MOST))
        .read_line(&mut line)
        .is_err()
    {
        return;
    }
    let Ok(request) = serde_json::from_str::<Request>(&line) else {
        return;
    };
    let _ = stream.set_read_timeout(None);
    let answer = ask(&request, &stream);
    let mut stream = stream;
    let _ = stream.write_all(reply(answer.as_deref()).as_bytes());
    let _ = stream.flush();
    let _ = stream.shutdown(std::net::Shutdown::Both);
}

/// The answer to `request`, from its command's session (None when there's none, or it was
/// cancelled). `stream` is the helper's connection: when it closes before an answer (ssh
/// stops a notice once a key is touched), the question is closed.
fn ask(request: &Request, stream: &TcpStream) -> Option<String> {
    let question = Question::read(&request.prompt, request.style.as_deref());
    let notice = matches!(question, Question::Touch { .. });
    let (id, prompt, receive) = {
        let mut sessions = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
        let session = sessions.get_mut(&request.key)?;
        if session.cancelled {
            return None;
        }
        // git asks for the password after the user name: it was typed with it.
        if let Question::Password { host, .. } = &question
            && let Some((site, password)) = session.password.take()
            && site == *host
        {
            return Some(password);
        }
        // Asked again by the program that asked before: what it was told didn't work.
        let again = session.asked.iter().any(|(prompt, asker)| {
            *prompt == request.prompt && (asker.is_none() || *asker == request.asker)
        });
        session.asked.push((request.prompt.clone(), request.asker));
        let mut memory = MEMORY.lock().unwrap_or_else(|e| e.into_inner());
        let remembered = memory.entry(session.memory).or_default();
        if again {
            remembered.remove(&request.prompt);
        } else if let Some(answer) = remembered.get(&request.prompt).cloned() {
            // Answered already in this action.
            if let (Question::SignIn { host }, Some(password)) = (&question, answer.password) {
                session.password = Some((host.clone(), password));
            }
            return Some(answer.text);
        }
        drop(memory);
        let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
        session.open.push(id);
        let (send, receive) = channel();
        // The helper stopping before an answer (ssh stops it; git's command was cancelled)
        // closes the question. It never sends anything more, so a read only ends when it does.
        if let Ok(mut watched) = stream.try_clone() {
            let gone = send.clone();
            std::thread::spawn(move || {
                let mut byte = [0u8; 1];
                let _ = watched.read(&mut byte);
                let _ = gone.send(Reply::Gone);
            });
        }
        WAITING
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id, send);
        let prompt = GitPrompt {
            id,
            question: question.clone(),
            folder: session.folder.clone(),
            command: session.command.clone(),
            again,
        };
        (id, prompt, receive)
    };
    tell(PromptEvent::Ask(prompt));
    let reply = receive.recv().unwrap_or(Reply::Gone);
    WAITING
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&id);
    let answer = {
        let mut sessions = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
        let mut session = sessions.get_mut(&request.key);
        if let Some(session) = session.as_mut() {
            session.open.retain(|open| *open != id);
        }
        match reply {
            Reply::Answer(Some(answer)) => {
                if let Some(session) = session {
                    // For the rest of the action (not a notice's, nor a yes or no's).
                    if !notice && !matches!(question, Question::Confirm { .. }) {
                        MEMORY
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .entry(session.memory)
                            .or_default()
                            .insert(request.prompt.clone(), answer.clone());
                    }
                    if let (Question::SignIn { host }, Some(password)) =
                        (&question, answer.password)
                    {
                        session.password = Some((host.clone(), password));
                    }
                }
                Ok(answer.text)
            }
            Reply::Answer(None) => {
                // Cancelled: the command asks nothing more (ssh would try its next key, or
                // a password). A notice is only hidden.
                if let (false, Some(session)) = (notice, session) {
                    session.cancelled = true;
                }
                Err(false)
            }
            Reply::Gone => Err(true),
        }
    };
    match answer {
        Ok(text) => Some(text),
        Err(gone) => {
            if gone {
                tell(PromptEvent::Closed(id));
            }
            None
        }
    }
}

/// While a command someone asked for runs: what lets it ask (see the top), and whether a
/// question was cancelled. Dropped when the command ends, which closes its questions.
pub(crate) struct Prompts {
    key: String,
    variables: Vec<(&'static str, String)>,
}

impl Prompts {
    /// For `git` running `args`: None for background work, or when nothing can ask (no
    /// window listens, or the helper can't be started), or when something of the person's
    /// own asks instead.
    pub(crate) fn start(git: &Git, args: &[&str]) -> Option<Prompts> {
        if git.background || LISTENER.get().is_none() {
            return None;
        }
        let own = |name: &str| std::env::var_os(name).is_some_and(|value| !value.is_empty());
        if own("SSH_ASKPASS") {
            return None;
        }
        let helper = helper_program(git)?;
        let port = port()?;
        let key = new_key()?;
        let mut variables = vec![(VARIABLE, format!("{port}:{key}")), ("SSH_ASKPASS", helper)];
        // ssh asks the helper even with a terminal, and without a display to show it on
        // (from OpenSSH 8.4); unless the person said otherwise.
        if std::env::var_os("SSH_ASKPASS_REQUIRE").is_none() {
            variables.push(("SSH_ASKPASS_REQUIRE", "force".to_owned()));
        }
        // Older versions, like the OpenSSH Windows comes with, need a display named too.
        if cfg!(windows) && git.wsl.is_none() && std::env::var_os("DISPLAY").is_none() {
            variables.push(("DISPLAY", ".".to_owned()));
        }
        let action = ACTION.get();
        SESSIONS.lock().unwrap_or_else(|e| e.into_inner()).insert(
            key.clone(),
            Session {
                folder: git.workdir.display().to_string(),
                command: command_name(args),
                asked: Vec::new(),
                memory: action.unwrap_or_else(|| NEXT_ID.fetch_add(1, Ordering::SeqCst)),
                own_memory: action.is_none(),
                password: None,
                cancelled: false,
                open: Vec::new(),
            },
        );
        Some(Prompts { key, variables })
    }

    /// The variables to give git.
    pub(crate) fn variables(&self) -> impl Iterator<Item = (&str, &str)> {
        self.variables
            .iter()
            .map(|(name, value)| (*name, value.as_str()))
    }

    /// Whether someone cancelled a question the command asked.
    pub(crate) fn cancelled(&self) -> bool {
        SESSIONS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&self.key)
            .is_some_and(|session| session.cancelled)
    }
}

impl Drop for Prompts {
    fn drop(&mut self) {
        let Some(session) = SESSIONS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&self.key)
        else {
            return;
        };
        if session.own_memory {
            MEMORY
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&session.memory);
        }
        let open = session.open;
        let waiting = WAITING.lock().unwrap_or_else(|e| e.into_inner());
        for id in open {
            if let Some(reply) = waiting.get(&id) {
                let _ = reply.send(Reply::Gone);
            }
        }
    }
}

/// `Option<Prompts>`'s answer to whether a question was cancelled.
pub(crate) fn cancelled(prompts: &Option<Prompts>) -> bool {
    prompts.as_ref().is_some_and(Prompts::cancelled)
}

/// The git command `args` run: "push" for `-c x=y push origin main`.
fn command_name(args: &[&str]) -> String {
    let mut words = args.iter();
    while let Some(word) = words.next() {
        if *word == "-c" || *word == "-C" {
            words.next();
        } else if !word.starts_with('-') {
            return (*word).to_owned();
        }
    }
    String::new()
}

/// A key no one can guess, for one command.
fn new_key() -> Option<String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).ok()?;
    Some(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

static HELPER: OnceLock<PathBuf> = OnceLock::new();

/// Start `program` as the helper, rather than this program (for tests, whose program isn't
/// Tributary).
pub fn use_helper(program: impl Into<PathBuf>) {
    let _ = HELPER.set(program.into());
}

/// The helper, as git (or ssh) runs it: this program, by its path where git runs. In the
/// Flatpak, git runs outside the sandbox, so it's a script that starts this program in it.
fn helper_program(git: &Git) -> Option<String> {
    if let Some(program) = HELPER.get() {
        return git.path_arg(program).ok();
    }
    let program = std::env::current_exe().ok()?;
    if crate::host::in_flatpak() {
        let app = std::env::var("FLATPAK_ID").ok()?;
        return flatpak_helper(&std::env::temp_dir(), &app, &program)
            .ok()
            .map(|script| script.display().to_string());
    }
    git.path_arg(&program).ok()
}

/// The Flatpak's helper, in `folder` (which the computer sees at the same path): a script
/// that starts `program` in app `app`'s sandbox, where it can reach the app.
fn flatpak_helper(folder: &Path, app: &str, program: &Path) -> std::io::Result<PathBuf> {
    let script = folder.join("tributary-askpass");
    let text = flatpak_script(app, program);
    if std::fs::read_to_string(&script).ok().as_deref() != Some(text.as_str()) {
        std::fs::create_dir_all(folder)?;
        std::fs::write(&script, text)?;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755))?;
    }
    Ok(script)
}

fn flatpak_script(app: &str, program: &Path) -> String {
    let quote = |text: &str| format!("'{}'", text.replace('\'', r"'\''"));
    format!(
        "#!/bin/sh\n\
         # Asks Tributary for a password git or ssh needs (src-tauri/src/git/askpass.rs).\n\
         TRIBUTARY_ASKER=$PPID exec flatpak run --command={} {} \"$@\"\n",
        quote(&program.display().to_string()),
        quote(app)
    )
}

impl Question {
    /// What `prompt` asks, read from git's or ssh's wording. `style` is how ssh wants it
    /// asked (`SSH_ASKPASS_PROMPT`).
    pub fn read(prompt: &str, style: Option<&str>) -> Question {
        let text = prompt.trim().to_owned();
        match style {
            Some("none") => return Question::Touch { text },
            Some("confirm") => return Question::Confirm { text },
            _ => {}
        }
        let lower = text.to_ascii_lowercase();
        // "Username for 'https://gitlab.com': "
        if let Some((host, _)) = text
            .strip_prefix("Username for ")
            .and_then(quoted)
            .map(site)
        {
            return Question::SignIn { host };
        }
        // "Password for 'https://maya@gitlab.com': "
        if let Some((host, user)) = text
            .strip_prefix("Password for ")
            .and_then(quoted)
            .map(site)
        {
            return Question::Password { host, user };
        }
        // "The authenticity of host 'gitlab.com (172.65.251.78)' can't be established. …"
        if lower.contains("authenticity of host")
            && let Some(host) = quoted(&text)
        {
            let host = host.split(" (").next().unwrap_or(host).trim().to_owned();
            let (key_type, fingerprint) = fingerprint(&text);
            return Question::NewHost {
                host,
                key_type,
                fingerprint,
            };
        }
        // "Enter passphrase for key '/home/maya/.ssh/id_ed25519': "
        if lower.contains("passphrase") {
            return Question::Passphrase {
                key: quoted(&text).map(str::to_owned),
            };
        }
        // "git@example.com's password: ", "(git@example.com) Password: "
        if lower.ends_with("password:") {
            let account = text
                .strip_suffix("'s password:")
                .or_else(|| {
                    text.strip_prefix('(')
                        .and_then(|rest| rest.split_once(") ").map(|(account, _)| account))
                })
                .filter(|account| !account.contains(char::is_whitespace));
            if let Some(account) = account {
                let (user, host) = match account.rsplit_once('@') {
                    Some((user, host)) => (Some(user.to_owned()), host.to_owned()),
                    None => (None, account.to_owned()),
                };
                return Question::Password { host, user };
            }
        }
        if lower.contains("(yes/no") {
            return Question::Confirm { text };
        }
        Question::Other { text }
    }
}

/// What's between the first pair of quotes in `text` (single ones, or ssh-keygen's double).
fn quoted(text: &str) -> Option<&str> {
    let at = text.find(['\'', '"'])?;
    let mark = text[at..].chars().next()?;
    let rest = &text[at + 1..];
    let (inside, _) = rest.split_once(mark)?;
    Some(inside)
}

/// A site's address, as git names it in a question ("https://maya@gitlab.com:8443/team"):
/// its host (with the port, when it has one), and the user name in it.
fn site(address: &str) -> (String, Option<String>) {
    let rest = address.split_once("://").map_or(address, |(_, rest)| rest);
    let rest = rest.split('/').next().unwrap_or(rest);
    match rest.rsplit_once('@') {
        Some((user, host)) => (host.to_owned(), Some(percent_decoded(user))),
        None => (rest.to_owned(), None),
    }
}

/// git writes a user name's special characters as %XX ("maya%40studio.com").
fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%'
            && let Some(byte) = text
                .get(at + 1..at + 3)
                .and_then(|hex| u8::from_str_radix(hex, 16).ok())
        {
            out.push(byte);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// "ED25519 key fingerprint is SHA256:eUXG….": the key's type and fingerprint.
fn fingerprint(text: &str) -> (Option<String>, Option<String>) {
    for line in text.lines() {
        if let Some((kind, print)) = line.split_once(" key fingerprint is ") {
            let print = print.trim().trim_end_matches('.').to_owned();
            let kind = kind.trim();
            return ((!kind.is_empty()).then(|| kind.to_owned()), Some(print));
        }
    }
    (None, None)
}

/// When Tributary was started by git or ssh to ask something (see the top): asks the
/// running app, prints the answer for git or ssh, and gives the exit code to end with
/// (0 for an answer). None when it wasn't started for that, to start as usual.
pub fn helper() -> Option<i32> {
    let value = std::env::var_os(VARIABLE)?;
    let prompt = std::env::args_os()
        .skip(1)
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join(" ");
    let style = std::env::var("SSH_ASKPASS_PROMPT").ok();
    // Who's asking: ssh (or git), which started this. The Flatpak's script says, as this
    // runs in the sandbox, which has process ids of its own.
    let asker = std::env::var("TRIBUTARY_ASKER")
        .ok()
        .and_then(|id| id.parse().ok())
        .or_else(parent_id);
    let Some(answer) = ask_app(&value, &prompt, style.as_deref(), asker) else {
        return Some(1);
    };
    let mut out = std::io::stdout().lock();
    let written = out
        .write_all(answer.as_bytes())
        .and_then(|()| out.write_all(b"\n"))
        .and_then(|()| out.flush());
    Some(if written.is_ok() { 0 } else { 1 })
}

/// The process that started this one.
fn parent_id() -> Option<u32> {
    #[cfg(unix)]
    return Some(std::os::unix::process::parent_id());
    #[cfg(not(unix))]
    None
}

/// The running app's answer to `prompt`, through the connection `value` names: None when
/// there's none (cancelled, or the app can't be reached).
fn ask_app(value: &OsStr, prompt: &str, style: Option<&str>, asker: Option<u32>) -> Option<String> {
    let value = value.to_str()?;
    let (port, key) = value.split_once(':')?;
    let port: u16 = port.parse().ok()?;
    let mut stream = TcpStream::connect_timeout(
        &SocketAddr::from((Ipv4Addr::LOCALHOST, port)),
        Duration::from_secs(5),
    )
    .ok()?;
    let request = Request {
        key: key.to_owned(),
        prompt: prompt.to_owned(),
        asker,
        style: style.map(str::to_owned),
    };
    writeln!(stream, "{}", serde_json::to_string(&request).ok()?).ok()?;
    stream.flush().ok()?;
    let mut line = String::new();
    BufReader::new(stream.take(MOST))
        .read_line(&mut line)
        .ok()?;
    answer_in(&line)
}

#[cfg(test)]
mod tests {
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
        let made =
            flatpak_helper(&folder, "io.github.shikoko.tributary", Path::new("/app/x")).unwrap();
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
}
