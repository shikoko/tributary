//! Custom commands: people's own programs and scripts (a team's deploy script, say), set up in
//! Settings → Custom commands and run from a commit's or a branch's menu. Each one is started
//! directly, in the repository's folder, with its arguments exactly as they are: never through
//! a shell, so a value filled into an argument (a branch's name) can't do anything but be that
//! argument. What it prints is passed on as it comes, and it can be stopped. A program that
//! opens a window of its own and stays open, like an editor, can run as an app: what it
//! prints is passed on the same way, but it doesn't depend on Tributary staying open. A
//! command can also open a file with the app it opens with when it's double-clicked.

use std::ffi::{OsStr, OsString};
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
/// - a name alone, found on the `PATH` (on Windows, with `.exe`, `.cmd`, `.bat` or `.com`
///   after it, as Windows finds programs), like `npm`.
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

/// Where `name` is on the `PATH` (`path`). On Windows a name without an extension is a
/// program's with one of `PROGRAM_EXTENSIONS` after it, never a file with no extension: Node
/// puts a shell script called `npm` beside `npm.cmd`, and only `npm.cmd` runs.
fn on_path(name: &str, path: Option<&OsStr>) -> Option<PathBuf> {
    let names = if cfg!(windows) && Path::new(name).extension().is_none() {
        PROGRAM_EXTENSIONS
            .iter()
            .map(|ext| OsString::from(format!("{name}.{ext}")))
            .collect()
    } else {
        vec![OsString::from(name)]
    };
    std::env::split_paths(path?).find_map(|folder| {
        names
            .iter()
            .map(|name| folder.join(name))
            .find(|candidate| candidate.is_file())
    })
}

/// The files Windows runs as programs, by their extension.
const PROGRAM_EXTENSIONS: [&str; 4] = ["exe", "cmd", "bat", "com"];

/// Whether `program` (as typed in Settings, its values filled in) can be run, as far as can be
/// told before running it: not when it's a folder, or a file that can't run by itself, like a
/// document (`Feast.uproject`) or, on Linux and macOS, a file that isn't marked as a program.
/// When it can't be told (it isn't there, or isn't found yet), it can.
pub fn can_run(program: &str, folder: &Path, path: Option<&OsStr>, home: Option<&Path>) -> bool {
    let typed = program.trim();
    let relative = !Path::new(typed).is_absolute()
        && !typed.starts_with('~')
        && (typed.contains('/') || typed.contains('\\'));
    // One in the repository, with no repository to look in.
    if relative && !folder.is_dir() {
        return true;
    }
    let Ok(resolved) = resolve(typed, folder, path, home) else {
        return true;
    };
    match std::fs::metadata(&resolved) {
        Ok(found) if found.is_dir() => false,
        Ok(found) => runs_by_itself(&resolved, &found),
        Err(_) => true,
    }
}

/// Whether the file at `path` is a program: by its extension on Windows, and by whether it's
/// marked as one on Linux and macOS.
#[cfg(windows)]
fn runs_by_itself(path: &Path, _: &std::fs::Metadata) -> bool {
    path.extension().and_then(OsStr::to_str).is_some_and(|ext| {
        PROGRAM_EXTENSIONS
            .iter()
            .any(|one| ext.eq_ignore_ascii_case(one))
    })
}

#[cfg(not(windows))]
fn runs_by_itself(_: &Path, found: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    found.permissions().mode() & 0o111 != 0
}

/// Whether `program` (as typed in Settings, its values filled in) opens a window of its own,
/// like an editor, rather than working in a console: a program for Windows that its header
/// says is made for windows, or a program in a macOS app (`….app/Contents/MacOS/…`). Linux
/// programs don't say, nor do scripts: they don't.
pub fn is_app(program: &str, folder: &Path, path: Option<&OsStr>, home: Option<&Path>) -> bool {
    resolve(program.trim(), folder, path, home).is_ok_and(|found| opens_a_window(&found))
}

/// Whether the program at `path` opens a window of its own (see `is_app`).
pub fn opens_a_window(path: &Path) -> bool {
    in_a_mac_app(path) || windows_subsystem(&header(path)) == Some(WINDOWS_GUI)
}

/// The subsystem of a Windows program made for windows (one for the console is 3).
const WINDOWS_GUI: u16 = 2;

/// How much of a program to read for its header: where it starts is near the beginning.
const HEADER: u64 = 64 * 1024;

/// The start of the file at `path`, or nothing when it can't be read.
fn header(path: &Path) -> Vec<u8> {
    let mut start = Vec::new();
    if let Ok(file) = File::open(path) {
        let _ = file.take(HEADER).read_to_end(&mut start);
    }
    start
}

/// The subsystem a Windows program says it's made for (2: windows, 3: the console), from the
/// start of its file, or None when it isn't a Windows program. The DOS header ("MZ") says
/// where the PE header is; the subsystem is 68 bytes into the optional header that follows
/// its 20-byte file header, the same in 32-bit and 64-bit programs.
fn windows_subsystem(start: &[u8]) -> Option<u16> {
    let u16_at = |at: usize| Some(u16::from_le_bytes(start.get(at..at + 2)?.try_into().ok()?));
    if start.get(..2)? != b"MZ" {
        return None;
    }
    let pe = u32::from_le_bytes(start.get(0x3c..0x40)?.try_into().ok()?) as usize;
    if start.get(pe..pe + 4)? != b"PE\0\0" {
        return None;
    }
    let optional = pe + 4 + 20;
    // PE32 or PE32+.
    if !matches!(u16_at(optional)?, 0x10b | 0x20b) {
        return None;
    }
    u16_at(optional + 68)
}

/// Whether `path` is a program in a macOS app: `Name.app/Contents/MacOS/name`.
fn in_a_mac_app(path: &Path) -> bool {
    let parts: Vec<&OsStr> = path.components().map(|part| part.as_os_str()).collect();
    parts.windows(4).any(|four| {
        four[0]
            .to_string_lossy()
            .to_ascii_lowercase()
            .ends_with(".app")
            && four[1] == "Contents"
            && four[2] == "MacOS"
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

/// The file a custom command opens, as it was typed in Settings (its values filled in):
/// - an absolute path, as it is;
/// - `~/…`, in the home folder;
/// - anything else, in the repository's `folder`, like `Feast.uproject` or
///   `docs/guide.pdf`.
///
/// It has to be there.
pub fn resolve_file(file: &str, folder: &Path, home: Option<&Path>) -> Result<PathBuf> {
    let file = file.trim();
    if file.is_empty() {
        return Err("There's no file to open.".into());
    }
    let path = if let Some(rest) = file.strip_prefix("~/").or_else(|| file.strip_prefix("~\\")) {
        home.ok_or("There's no home folder to find the file in.")?
            .join(rest)
    } else if Path::new(file).is_absolute() {
        PathBuf::from(file)
    } else {
        folder.join(file)
    };
    if !path.exists() {
        return Err(format!("{} isn't there.", path.display()).into());
    }
    Ok(path)
}

/// How long to wait to hear whether the file's app could be found, before leaving it to
/// open. (On Windows the shell opens it, and says straight away.)
#[cfg(not(windows))]
const OPENING: Duration = Duration::from_secs(3);

/// Open `file` (see [`resolve_file`]) for a custom command run in the repository at
/// `folder`, with the app it opens with when it's double-clicked. Gives back the file opened.
pub fn open_file(folder: &Path, file: &str) -> Result<PathBuf> {
    if !folder.is_dir() {
        return Err(format!("There's no folder {}.", folder.display()).into());
    }
    let path = resolve_file(file, folder, home().as_deref())?;
    open_with_its_app(&path)?;
    Ok(path)
}

/// Open `path` with its app: through Windows itself, or `open` on macOS and `xdg-open` on
/// Linux (on the computer itself, from the Flatpak).
fn open_with_its_app(path: &Path) -> Result<()> {
    #[cfg(windows)]
    {
        tauri_plugin_opener::open_path(path, None::<&str>)
            .map_err(|e| format!("Couldn't open {}: {e}", path.display()).into())
    }
    #[cfg(not(windows))]
    {
        let opener = if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        };
        let mut command = crate::host::program(opener);
        command.arg(path);
        let mut command = crate::host::on_host(command);
        command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        let mut child = command
            .spawn()
            .map_err(|e| format!("Couldn't open {}: {e}", path.display()))?;
        // It usually hands the file to its app and ends at once: when it can't, it says why.
        let started = Instant::now();
        while started.elapsed() < OPENING {
            let ended = child
                .try_wait()
                .map_err(|e| format!("Couldn't open {}: {e}", path.display()))?;
            if let Some(status) = ended {
                if status.success() {
                    return Ok(());
                }
                let mut said = String::new();
                if let Some(mut stderr) = child.stderr.take() {
                    let _ = stderr.read_to_string(&mut said);
                }
                let said = said.trim();
                return Err(if said.is_empty() {
                    format!("Couldn't find an app to open {}.", path.display())
                } else {
                    format!("Couldn't open {}: {said}", path.display())
                }
                .into());
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        // Still going (it's the app itself, say): it's left to it, and reaped once it ends.
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An empty folder of its own for a test, removed when it's done with.
    struct Scratch(PathBuf);

    impl Scratch {
        fn new(name: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("tributary-cc-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&path);
            std::fs::create_dir_all(&path).unwrap();
            Scratch(path)
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn finds_a_file_to_open_in_the_repository_at_home_or_where_it_says() {
        let folder = Scratch::new("files");
        let home = Scratch::new("home");
        std::fs::write(folder.path().join("Feast.uproject"), "{}").unwrap();
        std::fs::create_dir(folder.path().join("docs")).unwrap();
        std::fs::write(folder.path().join("docs").join("guide.pdf"), "").unwrap();
        std::fs::write(home.path().join("notes.txt"), "").unwrap();

        // A name alone is in the repository, not on the PATH.
        assert_eq!(
            resolve_file("  Feast.uproject ", folder.path(), Some(home.path())).unwrap(),
            folder.path().join("Feast.uproject")
        );
        assert_eq!(
            resolve_file("docs/guide.pdf", folder.path(), Some(home.path())).unwrap(),
            folder.path().join("docs/guide.pdf")
        );
        assert_eq!(
            resolve_file("./docs/guide.pdf", folder.path(), Some(home.path())).unwrap(),
            folder.path().join("./docs/guide.pdf")
        );
        assert_eq!(
            resolve_file("~/notes.txt", folder.path(), Some(home.path())).unwrap(),
            home.path().join("notes.txt")
        );
        let whole = folder.path().join("Feast.uproject");
        assert_eq!(
            resolve_file(&whole.display().to_string(), Path::new("/elsewhere"), None).unwrap(),
            whole
        );
        // A folder opens too (in the file manager).
        assert_eq!(
            resolve_file("docs", folder.path(), None).unwrap(),
            folder.path().join("docs")
        );
    }

    #[test]
    fn says_why_a_file_cant_be_opened() {
        let folder = Scratch::new("missing");
        let missing = resolve_file("Missing.uproject", folder.path(), None).unwrap_err();
        assert!(
            missing.to_string().contains("Missing.uproject"),
            "{missing}"
        );
        assert!(missing.to_string().contains("isn't there"), "{missing}");
        assert!(resolve_file("   ", folder.path(), None).is_err());
        let homeless = resolve_file("~/notes.txt", folder.path(), None).unwrap_err();
        assert!(homeless.to_string().contains("home folder"), "{homeless}");
        let nowhere = open_file(&folder.path().join("gone"), "Feast.uproject").unwrap_err();
        assert!(
            nowhere.to_string().contains("There's no folder"),
            "{nowhere}"
        );
    }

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
    fn finds_a_windows_program_by_its_extension_not_a_file_without_one() {
        if !cfg!(windows) {
            return;
        }
        let bin = Scratch::new("path-npm");
        // As Node installs it: a shell script, and the program Windows runs.
        std::fs::write(bin.path().join("npm"), "#!/bin/sh").unwrap();
        std::fs::write(bin.path().join("npm.cmd"), "").unwrap();
        let path = std::env::join_paths([bin.path()]).unwrap();
        let found = resolve("npm", Path::new("C:\\work"), Some(&path), None).unwrap();
        assert_eq!(found, bin.path().join("npm.cmd"));
    }

    #[test]
    fn tells_a_program_from_a_file_or_a_folder() {
        let repo = Scratch::new("can-run");
        let program = if cfg!(windows) {
            "build.bat"
        } else {
            "build.sh"
        };
        std::fs::write(repo.path().join(program), "").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(
                repo.path().join(program),
                std::fs::Permissions::from_mode(0o755),
            )
            .unwrap();
        }
        std::fs::write(repo.path().join("Feast.uproject"), "{}").unwrap();
        std::fs::create_dir_all(repo.path().join("Tools")).unwrap();
        let folder = repo.path();
        let whole = |name: &str| folder.join(name).display().to_string();

        assert!(can_run(&whole(program), folder, None, None));
        assert!(can_run(&format!("./{program}"), folder, None, None));
        // A document, by its whole path or in the repository, and a folder: not programs.
        assert!(!can_run(&whole("Feast.uproject"), folder, None, None));
        assert!(!can_run("./Feast.uproject", folder, None, None));
        assert!(!can_run(&whole("Tools"), folder, None, None));
        // What isn't there, or can't be looked for, is left to the run to say.
        assert!(can_run(&whole("gone.exe"), folder, None, None));
        assert!(can_run("no-such-tool", folder, None, None));
        assert!(can_run(
            "./Feast.uproject",
            &folder.join("gone"),
            None,
            None
        ));
        assert!(can_run("   ", folder, None, None));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_not_marked_as_a_program_cant_run() {
        let repo = Scratch::new("not-marked");
        std::fs::write(repo.path().join("notes.sh"), "echo hi").unwrap();
        assert!(!can_run("./notes.sh", repo.path(), None, None));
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

    /// The start of a Windows program for `subsystem`, as a linker writes it: a DOS header
    /// saying where the PE header is, then the PE header, then the optional header (`magic`
    /// 0x10b for 32-bit, 0x20b for 64-bit).
    fn windows_program(subsystem: u16, magic: u16) -> Vec<u8> {
        let mut start = vec![0u8; 0x200];
        start[..2].copy_from_slice(b"MZ");
        start[0x3c..0x40].copy_from_slice(&0x80u32.to_le_bytes());
        start[0x80..0x84].copy_from_slice(b"PE\0\0");
        let optional = 0x80 + 4 + 20;
        start[optional..optional + 2].copy_from_slice(&magic.to_le_bytes());
        start[optional + 68..optional + 70].copy_from_slice(&subsystem.to_le_bytes());
        start
    }

    #[test]
    fn reads_what_a_windows_program_is_made_for() {
        assert_eq!(windows_subsystem(&windows_program(2, 0x20b)), Some(2));
        assert_eq!(windows_subsystem(&windows_program(3, 0x20b)), Some(3));
        assert_eq!(windows_subsystem(&windows_program(2, 0x10b)), Some(2));
        // Not a Windows program: a script, a document, too short, or a header that isn't one.
        assert_eq!(windows_subsystem(b"#!/bin/sh\necho hi\n"), None);
        assert_eq!(windows_subsystem(b"{\"FileVersion\": 3}"), None);
        assert_eq!(windows_subsystem(b"MZ"), None);
        assert_eq!(windows_subsystem(&[]), None);
        let mut moved = windows_program(2, 0x20b);
        moved[0x3c..0x40].copy_from_slice(&0x1000u32.to_le_bytes());
        assert_eq!(windows_subsystem(&moved), None);
        let mut unknown = windows_program(2, 0x20b);
        unknown[0x80 + 24..0x80 + 26].copy_from_slice(&0x107u16.to_le_bytes());
        assert_eq!(windows_subsystem(&unknown), None);
    }

    #[test]
    fn tells_a_program_with_a_window_of_its_own() {
        let folder = Scratch::new("apps");
        let write = |name: &str, bytes: &[u8]| {
            let path = folder.path().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, bytes).unwrap();
            path
        };
        let editor = write("UnrealEditor.exe", &windows_program(2, 0x20b));
        let console = write("UnrealEditor-Cmd.exe", &windows_program(3, 0x20b));
        let script = write("build.sh", b"#!/bin/sh\nexit 0\n");
        let mac = write(
            "Unreal.app/Contents/MacOS/UnrealEditor",
            b"\xcf\xfa\xed\xfe",
        );
        let beside = write("Unreal.app/Contents/Resources/helper", b"\xcf\xfa\xed\xfe");
        assert!(opens_a_window(&editor));
        assert!(!opens_a_window(&console));
        assert!(!opens_a_window(&script));
        assert!(opens_a_window(&mac));
        assert!(!opens_a_window(&beside));
        assert!(!opens_a_window(&folder.path().join("missing.exe")));
        // Found as a command finds its program: here, an absolute path, and one in the repository.
        let typed = editor.to_string_lossy().to_string();
        assert!(is_app(&typed, folder.path(), None, None));
        assert!(!is_app(
            &console.to_string_lossy(),
            folder.path(),
            None,
            None
        ));
        assert!(is_app(
            "./Unreal.app/Contents/MacOS/UnrealEditor",
            folder.path(),
            None,
            None
        ));
        assert!(!is_app(
            "no-such-program-anywhere",
            folder.path(),
            None,
            None
        ));
    }
}
