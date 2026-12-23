//! Custom commands: people's own programs and scripts (a team's deploy script, say), set up in
//! Settings → Custom commands and run from a commit's or a branch's menu. Each one is started
//! directly, in the repository's folder, with its arguments exactly as they are: never through
//! a shell, so a value filled into an argument (a branch's name) can't do anything but be that
//! argument. What it prints is passed on as it comes, and it can be stopped. A program that
//! opens a window of its own and stays open, like an editor, can run as an app: what it
//! prints is passed on the same way, but it doesn't depend on Tributary staying open. A
//! command can also open a file with the app it opens with when it's double-clicked.

use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use ts_rs::TS;

use crate::error::Result;

mod files;
mod programs;

pub use files::{open_file, resolve_file};
pub use programs::{can_run, is_app, opens_a_window, resolve};

/// How a custom command ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CommandEnd {
    /// Its exit code: none when it was stopped, or ended by a signal.
    pub code: Option<i32>,
    /// It was stopped from Tributary.
    pub stopped: bool,
}

/// Some of what a running custom command printed: the payload of a `custom-command-output`
/// event.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct CommandOutput {
    /// The run's id, as `run_custom_command` was given it.
    pub id: u64,
    pub text: String,
}

/// A custom command that is running, so it can be stopped.
struct Running {
    id: u64,
    child: Arc<Mutex<Child>>,
    stopped: Arc<AtomicBool>,
}

static RUNNING: Mutex<Vec<Running>> = Mutex::new(Vec::new());

/// The command that starts `program` with `args` in `folder`: with the computer's
/// environment and `PATH` (as git gets them), in a process group of its own on Linux and
/// macOS so stopping it stops what it started too, and on the computer itself from the
/// Flatpak.
pub fn command(program: &Path, args: &[String], folder: &Path) -> Command {
    let mut command = crate::host::program(program);
    command.args(args).current_dir(folder);
    if !crate::host::in_flatpak()
        && let Some(path) = crate::host::search_path()
    {
        command.env("PATH", path);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    crate::host::on_host(command)
}

/// Turns what a program printed into text as it comes, a few bytes at a time: a character
/// cut in two between reads waits for its other half, and bytes that aren't UTF-8 become
/// "�".
#[derive(Default)]
pub struct Utf8Stream {
    pending: Vec<u8>,
}

impl Utf8Stream {
    pub fn push(&mut self, bytes: &[u8]) -> String {
        self.pending.extend_from_slice(bytes);
        let mut out = String::new();
        loop {
            match std::str::from_utf8(&self.pending) {
                Ok(text) => {
                    out.push_str(text);
                    self.pending.clear();
                    return out;
                }
                Err(error) => {
                    let valid = error.valid_up_to();
                    out.push_str(&String::from_utf8_lossy(&self.pending[..valid]));
                    match error.error_len() {
                        // The last character isn't all here yet.
                        None => {
                            self.pending.drain(..valid);
                            return out;
                        }
                        Some(length) => {
                            out.push('\u{FFFD}');
                            self.pending.drain(..valid + length);
                        }
                    }
                }
            }
        }
    }

    /// What's left at the end, a cut-off character included.
    pub fn finish(&mut self) -> String {
        let rest = String::from_utf8_lossy(&self.pending).into_owned();
        self.pending.clear();
        rest
    }
}

/// The home folder, for `~/…` programs.
pub fn home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// How long to wait for the rest of what a program printed after it ended (what it started
/// may still hold its output open).
const DRAIN: Duration = Duration::from_millis(300);

/// Run `program` with `args` in the repository's `folder`, as `id` (to stop it), passing
/// what it prints (its output and its errors, together) to `print` as it comes, and say how
/// it ended. It reads nothing: its input is empty.
pub fn run(
    id: u64,
    folder: &Path,
    program: &str,
    args: &[String],
    print: &dyn Fn(String),
) -> Result<CommandEnd> {
    run_with(id, folder, program, args, false, print)
}

/// Run `program` as an app (see `is_app`), like `run`: what it prints goes to a file of its
/// own, which is followed and passed on to `print` as it comes, so it doesn't depend on
/// Tributary to read it: Tributary closing can't make it fail to print and end.
pub fn run_app(
    id: u64,
    folder: &Path,
    program: &str,
    args: &[String],
    print: &dyn Fn(String),
) -> Result<CommandEnd> {
    run_with(id, folder, program, args, true, print)
}

/// How long to wait before looking again for more of what an app printed.
const FOLLOW: Duration = Duration::from_millis(50);

/// Reads what an app prints to its file as it comes: at the end of what's there, it waits for
/// more, until `ended` is set and there's no more.
struct Follow {
    file: File,
    ended: Arc<AtomicBool>,
}

impl Read for Follow {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        loop {
            // Whether it had ended before reading, so what it printed last is read too.
            let ended = self.ended.load(Ordering::SeqCst);
            let read = self.file.read(buffer)?;
            if read > 0 || ended {
                return Ok(read);
            }
            std::thread::sleep(FOLLOW);
        }
    }
}

/// A new file for an app run as `id` to print to, in the temporary folder: one of its own
/// each time, even when the id is in use already (that run's file isn't touched).
fn app_output(id: u64) -> PathBuf {
    static MADE: AtomicU64 = AtomicU64::new(0);
    let made = MADE.fetch_add(1, Ordering::SeqCst);
    std::env::temp_dir().join(format!(
        "tributary-app-{}-{id}-{made}.log",
        std::process::id()
    ))
}

fn run_with(
    id: u64,
    folder: &Path,
    program: &str,
    args: &[String],
    app: bool,
    print: &dyn Fn(String),
) -> Result<CommandEnd> {
    if !folder.is_dir() {
        return Err(format!("There's no folder {}.", folder.display()).into());
    }
    let resolved = resolve(
        program,
        folder,
        crate::host::search_path().as_deref(),
        home().as_deref(),
    )?;
    let mut command = command(&resolved, args, folder);
    command.stdin(Stdio::null());
    // It may run git, or be git. An app stays open for hours: only its start waits.
    let index = crate::git::use_index(folder);
    let _index = (!app).then_some(index);
    // An app prints to a file (both its output and its errors); anything else, to Tributary.
    let output = app.then(|| app_output(id));
    let ended = Arc::new(AtomicBool::new(false));
    let followed = match &output {
        Some(output) => {
            let file = File::create(output)
                .map_err(|e| format!("Couldn't make a file for what {program} prints: {e}"))?;
            let errors = file.try_clone().map_err(|e| e.to_string())?;
            command.stdout(file).stderr(errors);
            Some(Follow {
                file: File::open(output).map_err(|e| e.to_string())?,
                ended: ended.clone(),
            })
        }
        None => {
            command.stdout(Stdio::piped()).stderr(Stdio::piped());
            None
        }
    };
    let result = follow_to_the_end(id, command, program, followed, &ended, print);
    // Whatever happened, nothing follows its file any more, and it goes.
    ended.store(true, Ordering::SeqCst);
    if let Some(output) = &output {
        let _ = std::fs::remove_file(output);
    }
    result
}

/// Start `command` as `id`, pass on what it prints (from its pipes, or `followed`, its file)
/// until it ends, and say how it ended. `ended` is set once it has, for `followed`.
fn follow_to_the_end(
    id: u64,
    mut command: Command,
    program: &str,
    followed: Option<Follow>,
    ended: &AtomicBool,
    print: &dyn Fn(String),
) -> Result<CommandEnd> {
    let stopped = Arc::new(AtomicBool::new(false));
    let (child, streams) = {
        let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        if running.iter().any(|run| run.id == id) {
            return Err("That command is running already.".into());
        }
        let mut child = command
            .spawn()
            .map_err(|e| format!("Couldn't start {program}: {e}"))?;
        let streams = match followed {
            Some(followed) => [Some(Box::new(followed) as Box<dyn Read + Send>), None],
            None => [
                child
                    .stdout
                    .take()
                    .map(|s| Box::new(s) as Box<dyn Read + Send>),
                child
                    .stderr
                    .take()
                    .map(|s| Box::new(s) as Box<dyn Read + Send>),
            ],
        };
        let child = Arc::new(Mutex::new(child));
        running.push(Running {
            id,
            child: child.clone(),
            stopped: stopped.clone(),
        });
        (child, streams)
    };

    // Each stream is read on a thread of its own, so neither fills up while the other waits.
    let (send, received) = mpsc::channel::<(usize, Vec<u8>)>();
    for (index, stream) in streams.into_iter().enumerate() {
        let Some(mut stream) = stream else { continue };
        let send = send.clone();
        std::thread::spawn(move || {
            let mut buffer = [0u8; 8192];
            while let Ok(read) = stream.read(&mut buffer) {
                if read == 0 || send.send((index, buffer[..read].to_vec())).is_err() {
                    break;
                }
            }
        });
    }
    drop(send);

    let mut decoders = [Utf8Stream::default(), Utf8Stream::default()];
    let mut pass_on = |index: usize, bytes: &[u8]| {
        let text = decoders[index].push(bytes);
        if !text.is_empty() {
            print(text);
        }
    };
    let exited = || {
        child
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .try_wait()
            .map_err(|e| format!("Couldn't run {program}: {e}"))
    };
    let status = loop {
        match received.recv_timeout(Duration::from_millis(50)) {
            Ok((index, bytes)) => pass_on(index, &bytes),
            Err(RecvTimeoutError::Timeout) => {
                if let Some(status) = exited()? {
                    break status;
                }
            }
            Err(RecvTimeoutError::Disconnected) => {
                if let Some(status) = exited()? {
                    break status;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
        }
    };
    // What it printed just before it ended (an app's file is read to its end).
    ended.store(true, Ordering::SeqCst);
    let until = Instant::now() + DRAIN;
    while let Some(left) = until.checked_duration_since(Instant::now()) {
        match received.recv_timeout(left) {
            Ok((index, bytes)) => pass_on(index, &bytes),
            Err(_) => break,
        }
    }
    for decoder in &mut decoders {
        let rest = decoder.finish();
        if !rest.is_empty() {
            print(rest);
        }
    }
    RUNNING
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .retain(|run| run.id != id);
    let stopped = stopped.load(Ordering::SeqCst);
    Ok(CommandEnd {
        code: if stopped { None } else { status.code() },
        stopped,
    })
}

/// Whether a custom command is running as `id`.
pub fn is_running(id: u64) -> bool {
    RUNNING
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .any(|run| run.id == id)
}

/// Stop the custom command running as `id`, and what it started: false when it isn't
/// running.
pub fn stop(id: u64) -> bool {
    let running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    let Some(run) = running.iter().find(|run| run.id == id) else {
        return false;
    };
    run.stopped.store(true, Ordering::SeqCst);
    let mut child = run.child.lock().unwrap_or_else(|e| e.into_inner());
    let pid = child.id().to_string();
    // Its process group (see `command`): what it started, like a script's own commands.
    #[cfg(unix)]
    {
        let _ = crate::host::program("kill")
            .args(["-TERM", "--", &format!("-{pid}")])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    // The tree of processes it started.
    #[cfg(windows)]
    {
        let _ = crate::host::program("taskkill")
            .args(["/T", "/F", "/PID", &pid])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(not(any(unix, windows)))]
    let _ = pid;
    let _ = child.kill();
    true
}

#[cfg(test)]
mod tests;
