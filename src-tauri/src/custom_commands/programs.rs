//! Finding the program a custom command starts, and telling what kind it is: one that can
//! run by itself, and one that opens a window of its own (see `custom_commands`).

use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use crate::error::Result;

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
pub(super) fn windows_subsystem(start: &[u8]) -> Option<u16> {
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
