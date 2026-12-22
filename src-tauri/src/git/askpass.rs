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
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{LazyLock, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::Git;

mod helper;
mod question;
mod server;

use helper::helper_program;
pub use helper::{helper, use_helper};
use server::port;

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
    /// The action it's part of, whose answers it shares until the action ends.
    memory: u64,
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

/// While a command someone asked for runs: what lets it ask (see the top), and whether a
/// question was cancelled. Dropped when the command ends, which closes its questions.
pub(crate) struct Prompts {
    key: String,
    variables: Vec<(&'static str, String)>,
}

impl Prompts {
    /// For `git` running `args`: None for background work, outside an action someone
    /// started (a lookup a dialog makes, say, which fails as before rather than ask), when
    /// nothing can ask (no window listens, or the helper can't be started), or when
    /// something of the person's own asks instead.
    pub(crate) fn start(git: &Git, args: &[&str]) -> Option<Prompts> {
        if git.background || LISTENER.get().is_none() {
            return None;
        }
        let action = ACTION.get()?;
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
        SESSIONS.lock().unwrap_or_else(|e| e.into_inner()).insert(
            key.clone(),
            Session {
                folder: git.workdir.display().to_string(),
                command: command_name(args),
                asked: Vec::new(),
                memory: action,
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
pub(super) fn command_name(args: &[&str]) -> String {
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

#[cfg(test)]
mod tests;
