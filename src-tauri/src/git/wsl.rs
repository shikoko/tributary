//! Repositories inside WSL, the Windows Subsystem for Linux, opened from Windows as
//! `\\wsl.localhost\Debian\home\sam\notebook` (or `\\wsl$\Debian\…`). Their git is the one
//! installed in that distribution, run through `wsl.exe`: git as a terminal there has it,
//! with its settings, SSH keys, credential helpers and hooks.
//!
//! git there is given, and prints, Linux paths: a folder inside the distribution
//! (`/home/sam/notebook`), or one on a Windows drive as the distribution mounts it
//! (`/mnt/c/Users/…`).

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

/// A WSL distribution with git installed.
#[derive(Debug)]
pub(crate) struct Distro {
    /// Its name, as `wsl.exe --distribution` takes it ("Debian").
    pub(crate) name: String,
    /// Its git's version ("2.47.3").
    pub(crate) version: String,
    /// Where it mounts Windows' drives ("/mnt/", so C: is /mnt/c).
    mounts: String,
}

/// A folder inside WSL, as Windows writes it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Location {
    /// The distribution it's in.
    pub(crate) distro: String,
    /// The distribution's `/`, as the folder's path wrote it (`\\wsl.localhost\Debian`).
    pub(crate) share: String,
    /// The folder, inside the distribution (`/home/sam/notebook`).
    pub(crate) path: String,
}

/// A repository's working tree inside WSL, and the distribution whose git runs there.
#[derive(Clone, Debug)]
pub(crate) struct Inside {
    pub(crate) distro: Arc<Distro>,
    pub(crate) location: Location,
}

/// Where `path` is inside WSL, if it is: `\\wsl.localhost\<distro>\…` or `\\wsl$\<distro>\…`,
/// also in full (`\\?\UNC\wsl.localhost\…`), with either kind of slash.
pub(crate) fn locate(path: &str) -> Option<Location> {
    let normal = path.replace('/', "\\");
    let lower = normal.to_ascii_lowercase();
    let start = ["\\\\?\\unc\\", "\\\\"]
        .iter()
        .find(|prefix| lower.starts_with(*prefix))?
        .len();
    let (server, rest) = normal[start..].split_once('\\')?;
    if !["wsl.localhost", "wsl$"].contains(&server.to_ascii_lowercase().as_str()) {
        return None;
    }
    let (distro, inside) = rest.split_once('\\').unwrap_or((rest, ""));
    if distro.is_empty() {
        return None;
    }
    let parts: Vec<&str> = inside.split('\\').filter(|part| !part.is_empty()).collect();
    Some(Location {
        distro: distro.to_owned(),
        share: normal[..start + server.len() + 1 + distro.len()].to_owned(),
        path: format!("/{}", parts.join("/")),
    })
}

/// Where `path` really is, when it's inside WSL but isn't written so (only on Windows): a
/// symbolic link in a folder on a Windows drive (`C:\sources\notebook`), a folder under one,
/// or a drive letter given to the distribution. None for any other path. One that isn't there
/// yet, like a file about to be saved, goes by the folder it's in.
pub(crate) fn through_link(path: &Path) -> Option<PathBuf> {
    if !cfg!(windows) || locate(&path.to_string_lossy()).is_some() {
        return None;
    }
    let real = |path: &Path| std::fs::canonicalize(path).ok();
    let target = real(path).or_else(|| Some(real(path.parent()?)?.join(path.file_name()?)))?;
    as_opened(&target.to_string_lossy())
}

/// `target`, a folder inside WSL as Windows writes it in full (`\\?\UNC\wsl.localhost\…`), as
/// it's opened: `\\wsl.localhost\…`. None for one anywhere else.
fn as_opened(target: &str) -> Option<PathBuf> {
    let location = locate(target)?;
    let share = match location.share.get(..8) {
        Some(prefix) if prefix.eq_ignore_ascii_case("\\\\?\\UNC\\") => {
            format!("\\\\{}", &location.share[8..])
        }
        _ => location.share,
    };
    let inside = location.path.trim_end_matches('/').replace('/', "\\");
    Some(PathBuf::from(format!("{share}{inside}")))
}

/// The repository at `workdir`, when it's inside WSL (only on Windows): the distribution's
/// git if it has one (`Err` with the distribution's name if it hasn't).
pub(crate) fn inside(workdir: &Path) -> Option<Result<Inside, String>> {
    if !cfg!(windows) {
        return None;
    }
    let location = locate(&workdir.to_string_lossy())?;
    Some(match distro(&location.distro) {
        Some(distro) => Ok(Inside { distro, location }),
        None => Err(location.distro),
    })
}

/// For the repository at `workdir`, when it's inside WSL (only on Windows): where it is,
/// and the version of the distribution's git (None when it has none).
pub(crate) fn describe(workdir: &Path) -> Option<(Location, Option<String>)> {
    if !cfg!(windows) {
        return None;
    }
    let location = locate(&workdir.to_string_lossy())?;
    let version = distro(&location.distro).map(|distro| distro.version.clone());
    Some((location, version))
}

/// What's known of each distribution: its git, or that it has none.
static KNOWN: LazyLock<Mutex<HashMap<String, Option<Arc<Distro>>>>> =
    LazyLock::new(Default::default);

/// The distribution called `name`, if git is installed there. Asked once (see [`forget`]).
pub(crate) fn distro(name: &str) -> Option<Arc<Distro>> {
    let key = name.to_ascii_lowercase();
    if let Some(known) = KNOWN.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
        return known.clone();
    }
    let found = ask(name).map(Arc::new);
    KNOWN
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(key, found.clone());
    found
}

/// Ask each distribution again next time (git may have been installed since).
pub(crate) fn forget() {
    KNOWN.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

/// What the distribution says about its git, and where it mounts C:. Starting WSL can
/// take a while the first time, so it has 30 seconds.
fn ask(name: &str) -> Option<Distro> {
    let mut wsl = super::command(Path::new("wsl.exe"));
    wsl.args(["--distribution", name, "--exec", "sh", "-c", ASK])
        // WSL writes a Windows path as it sees it, when WSLENV has a /p for it.
        .env("TRIBUTARY_DRIVE", "C:\\")
        .env("WSLENV", "TRIBUTARY_DRIVE/p")
        .stdin(std::process::Stdio::null());
    let (sender, answer) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = sender.send(wsl.output());
    });
    let output = answer.recv_timeout(Duration::from_secs(30)).ok()?.ok()?;
    understand(name, &String::from_utf8_lossy(&output.stdout))
}

/// The script [`ask`] runs: git's version, then where C: is.
const ASK: &str = "git --version && printf '%s\\n' \"$TRIBUTARY_DRIVE\"";

/// The distribution, from what [`ASK`] printed (None without git's version).
fn understand(name: &str, said: &str) -> Option<Distro> {
    let mut lines = said.lines().map(str::trim);
    let version = lines
        .next()?
        .strip_prefix("git version ")?
        .split_whitespace()
        .next()?
        .to_owned();
    let mounts = lines
        .next()
        .and_then(|drive| {
            let drive = drive.trim_end_matches('/');
            drive.strip_suffix('c').or_else(|| drive.strip_suffix('C'))
        })
        .filter(|root| root.starts_with('/') && root.ends_with('/'))
        .unwrap_or("/mnt/")
        .to_owned();
    Some(Distro {
        name: name.to_owned(),
        version,
        mounts,
    })
}

impl Inside {
    /// `path`, as the distribution's programs see it (see [`Distro::linux_path`]). They can't
    /// follow a link on a Windows drive that leads back into WSL: it's the path it leads to.
    pub(crate) fn linux_path(&self, path: &Path) -> Option<String> {
        let real = through_link(path);
        self.distro.linux_path(real.as_deref().unwrap_or(path))
    }
}

impl Distro {
    /// `path`, as the distribution's programs see it: a folder inside it, or one on a
    /// Windows drive. None for anywhere else (another distribution, a network share).
    pub(crate) fn linux_path(&self, path: &Path) -> Option<String> {
        let text = path.to_str()?;
        if let Some(location) = locate(text) {
            return location
                .distro
                .eq_ignore_ascii_case(&self.name)
                .then_some(location.path);
        }
        let text = text.strip_prefix("\\\\?\\").unwrap_or(text);
        let mut chars = text.chars();
        let letter = chars.next().filter(char::is_ascii_alphabetic)?;
        let rest = chars.as_str().strip_prefix(':')?;
        if !(rest.is_empty() || rest.starts_with(['\\', '/'])) {
            return None;
        }
        let parts: Vec<&str> = rest.split(['\\', '/']).filter(|p| !p.is_empty()).collect();
        let drive = format!("{}{}", self.mounts, letter.to_ascii_lowercase());
        Some(if parts.is_empty() {
            drive
        } else {
            format!("{drive}/{}", parts.join("/"))
        })
    }

    /// A path the distribution's git printed, as Windows reaches it: through `share` (the
    /// distribution's `/`) or on a drive it mounts. A relative one stays as it is.
    pub(crate) fn windows_path(&self, share: &str, linux: &str) -> PathBuf {
        if !linux.starts_with('/') {
            return PathBuf::from(linux);
        }
        if let Some(rest) = linux.strip_prefix(&self.mounts) {
            let (letter, inside) = rest.split_once('/').unwrap_or((rest, ""));
            if letter.len() == 1 && letter.chars().all(|c| c.is_ascii_alphabetic()) {
                return PathBuf::from(format!(
                    "{}:\\{}",
                    letter.to_ascii_uppercase(),
                    inside.trim_end_matches('/').replace('/', "\\")
                ));
            }
        }
        PathBuf::from(format!(
            "{share}{}",
            linux.trim_end_matches('/').replace('/', "\\")
        ))
    }

    /// `command` (one of the distribution's programs, set up as it would be on Windows: its
    /// arguments, environment and folder) run in the distribution by `wsl.exe`. Its folder
    /// must be one the distribution reaches.
    pub(crate) fn wrap(&self, command: &Command) -> Command {
        let mut wsl = super::command(Path::new("wsl.exe"));
        wsl.arg("--distribution").arg(&self.name);
        if let Some(folder) = command
            .get_current_dir()
            .and_then(|folder| self.linux_path(folder))
        {
            wsl.arg("--cd").arg(folder);
        }
        wsl.arg("--exec")
            .arg(command.get_program())
            .args(command.get_args());
        // WSL passes on only the variables WSLENV names (and those both ways, so a Windows
        // program git starts from there, like Git Credential Manager, has them too).
        let mut passed: Vec<OsString> = std::env::var_os("WSLENV")
            .filter(|names| !names.is_empty())
            .into_iter()
            .collect();
        for (name, value) in command.get_envs() {
            // Windows' folders mean nothing there: it has its own PATH.
            if name.eq_ignore_ascii_case("PATH") || name.eq_ignore_ascii_case("WSLENV") {
                continue;
            }
            match value {
                Some(value) => {
                    wsl.env(name, value);
                    passed.push(name.to_owned());
                }
                None => {
                    wsl.env_remove(name);
                }
            }
        }
        wsl.env("WSLENV", passed.join(std::ffi::OsStr::new(":")));
        wsl
    }
}

#[cfg(test)]
mod tests;
