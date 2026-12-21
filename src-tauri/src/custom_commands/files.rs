//! Opening a file for a custom command, with the app it opens with when it's double-clicked
//! (see `custom_commands`).

#[cfg(not(windows))]
use std::io::Read;
use std::path::{Path, PathBuf};
#[cfg(not(windows))]
use std::process::Stdio;
#[cfg(not(windows))]
use std::time::{Duration, Instant};

use super::home;
use crate::error::Result;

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
