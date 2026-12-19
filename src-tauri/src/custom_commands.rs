//! Custom commands: people's own programs and scripts (a team's deploy script, say), set up in
//! Settings → Custom commands and run from a commit's or a branch's menu. Each one is started
//! directly, in the repository's folder, with its arguments exactly as they are: never through
//! a shell, so a value filled into an argument (a branch's name) can't do anything but be that
//! argument. What it prints is passed on as it comes, and it can be stopped.

use std::ffi::{OsStr, OsString};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use ts_rs::TS;

use crate::error::Result;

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

/// The program to start for `program` as it was typed in Settings:
/// - an absolute path, as it is;
/// - `~/…`, in the home folder;
/// - a relative path (with a slash), in the repository's `folder`, like `./tools/deploy.sh`;
/// - a name alone, found on the `PATH` (on Windows, also with `.exe`, `.cmd`, `.bat` or
///   `.com` after it), like `npm`.
pub fn resolve(
    program: &str,
    folder: &Path,
    path: Option<&OsStr>,
    home: Option<&Path>,
) -> Result<PathBuf> {
    let program = program.trim();
    if program.is_empty() {
        return Err("There's no program to run.".into());
    }
    if let Some(rest) = program
        .strip_prefix("~/")
        .or_else(|| program.strip_prefix("~\\"))
    {
        let home = home.ok_or("There's no home folder to find the program in.")?;
        return Ok(home.join(rest));
    }
    let given = Path::new(program);
    if given.is_absolute() {
        return Ok(given.to_path_buf());
    }
    if program.contains('/') || program.contains('\\') {
        return Ok(folder.join(given));
    }
    on_path(program, path)
        .ok_or_else(|| format!("Couldn't find {program} on this computer.").into())
}

/// Where `name` is on the `PATH` (`path`), trying Windows' program extensions after a name
/// without one.
fn on_path(name: &str, path: Option<&OsStr>) -> Option<PathBuf> {
    let mut names = vec![OsString::from(name)];
    if cfg!(windows) && Path::new(name).extension().is_none() {
        names.extend(
            [".exe", ".cmd", ".bat", ".com"].map(|ext| OsString::from(format!("{name}{ext}"))),
        );
    }
    std::env::split_paths(path?).find_map(|folder| {
        names
            .iter()
            .map(|name| folder.join(name))
            .find(|candidate| candidate.is_file())
    })
}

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
fn home() -> Option<PathBuf> {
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
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let stopped = Arc::new(AtomicBool::new(false));
    let (child, streams) = {
        let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        if running.iter().any(|run| run.id == id) {
            return Err("That command is running already.".into());
        }
        let mut child = command
            .spawn()
            .map_err(|e| format!("Couldn't start {program}: {e}"))?;
        let streams = [
            child
                .stdout
                .take()
                .map(|s| Box::new(s) as Box<dyn Read + Send>),
            child
                .stderr
                .take()
                .map(|s| Box::new(s) as Box<dyn Read + Send>),
        ];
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
    // What it printed just before it ended.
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
mod tests {
    use super::*;

    #[test]
    fn finds_a_program_in_the_repository_on_the_path_or_at_home() {
        let folder = Path::new("/work/notebook");
        let home = Path::new("/home/maya");
        assert_eq!(
            resolve("./tools/deploy.sh", folder, None, Some(home)).unwrap(),
            folder.join("./tools/deploy.sh")
        );
        assert_eq!(
            resolve("tools/deploy.sh", folder, None, Some(home)).unwrap(),
            folder.join("tools/deploy.sh")
        );
        assert_eq!(
            resolve("  ~/bin/notify  ", folder, None, Some(home)).unwrap(),
            home.join("bin/notify")
        );
        let absolute = if cfg!(windows) {
            "C:\\tools\\deploy.exe"
        } else {
            "/usr/local/bin/deploy"
        };
        assert_eq!(
            resolve(absolute, folder, None, Some(home)).unwrap(),
            PathBuf::from(absolute)
        );
    }

    #[test]
    fn finds_a_name_alone_on_the_path_only() {
        let bin = std::env::temp_dir().join(format!("tributary-cc-path-{}", std::process::id()));
        std::fs::create_dir_all(&bin).unwrap();
        let file = if cfg!(windows) {
            "deploy.cmd"
        } else {
            "deploy"
        };
        std::fs::write(bin.join(file), "").unwrap();
        let path = std::env::join_paths([bin.clone()]).unwrap();
        // A name alone isn't looked for in the repository, only on the PATH.
        let found = resolve("deploy", Path::new("/work/notebook"), Some(&path), None).unwrap();
        assert_eq!(found, bin.join(file));
        let missing = resolve(
            "no-such-tool",
            Path::new("/work/notebook"),
            Some(&path),
            None,
        );
        assert_eq!(
            missing.unwrap_err().to_string(),
            "Couldn't find no-such-tool on this computer."
        );
        let _ = std::fs::remove_dir_all(&bin);
    }

    #[test]
    fn has_nothing_to_run_without_a_program() {
        let error = resolve("   ", Path::new("/work"), None, None).unwrap_err();
        assert_eq!(error.to_string(), "There's no program to run.");
        let error = resolve("~/bin/x", Path::new("/work"), None, None).unwrap_err();
        assert_eq!(
            error.to_string(),
            "There's no home folder to find the program in."
        );
    }

    #[test]
    fn keeps_characters_cut_between_reads_whole() {
        let mut stream = Utf8Stream::default();
        let text = "naïve — 文字\n".as_bytes();
        let mut out = String::new();
        for byte in text {
            out.push_str(&stream.push(&[*byte]));
        }
        out.push_str(&stream.finish());
        assert_eq!(out, "naïve — 文字\n");
    }

    #[test]
    fn shows_bytes_that_arent_utf8_as_a_replacement() {
        let mut stream = Utf8Stream::default();
        assert_eq!(stream.push(b"ok \xff\xfe then"), "ok \u{FFFD}\u{FFFD} then");
        // A character cut off at the very end.
        assert_eq!(stream.push(b" caf\xc3"), " caf");
        assert_eq!(stream.finish(), "\u{FFFD}");
    }

    #[test]
    fn says_there_is_nothing_to_stop() {
        assert!(!stop(u64::MAX));
    }
}
