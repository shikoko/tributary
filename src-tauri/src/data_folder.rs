//! The portable version for Windows keeps everything in the folder named `data` beside the
//! program, which comes in its .zip: settings, the window's place, the log and authors'
//! pictures. It can go from computer to computer, on a USB stick say. Someone who'd rather have
//! them in their own folder, where an installed copy's are, deletes it. Passwords and tokens are
//! never among them: git's credential helper keeps those, on each computer.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};

use tauri::Config;
use tauri::utils::config::AppDirectoriesOverride;

use crate::updates::portable;

/// The folder's name, beside the program.
const NAME: &str = "data";

/// Keep everything in the data folder, if this copy has one, by the app's `config` (before it
/// starts). A folder that can't be written to isn't used: the error says so, for the log.
pub fn use_if_there(config: &mut Config) -> Result<(), String> {
    let Some(folder) = beside_this_program() else {
        return Ok(());
    };
    if !writable(&folder) {
        return Err(format!(
            "couldn't write to {}, so settings are kept in the user's folder",
            folder.display()
        ));
    }
    keep_in(&folder, config);
    Ok(())
}

/// The data folder of the copy that's running: only the portable version has one.
fn beside_this_program() -> Option<PathBuf> {
    if !portable::is_portable() {
        return None;
    }
    beside(&std::env::current_exe().ok()?)
}

/// The data folder beside `program`, if there is one.
fn beside(program: &Path) -> Option<PathBuf> {
    Some(program.parent()?.join(NAME)).filter(|folder| folder.is_dir())
}

/// Whether a file can be written in `folder` (a USB stick can be write-protected).
fn writable(folder: &Path) -> bool {
    let file = folder.join(format!("tributary-{}.tmp", std::process::id()));
    let written = std::fs::write(&file, "").is_ok();
    let _ = std::fs::remove_file(&file);
    written
}

/// Keep all the app keeps in `folder`: Tauri's folders for it, which are also the web view's
/// (where the settings are) and the plugins'.
///
/// One Tributary runs at a time, told by the app's identifier (tauri-plugin-single-instance).
/// A copy with settings of its own gets an identifier of its own, or opening it while the
/// computer's Tributary is running would only show that one.
fn keep_in(folder: &Path, config: &mut Config) {
    config.app.app_directories_override = Some(AppDirectoriesOverride::Root(folder.to_owned()));
    config.identifier = format!("{}.{}", config.identifier, short_name(folder));
}

/// A few letters and digits for `folder`, the same however its capitals are written, as
/// Windows takes them for the same.
fn short_name(folder: &Path) -> String {
    let mut hasher = DefaultHasher::new();
    folder.to_string_lossy().to_lowercase().hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

#[cfg(test)]
mod tests {
    use super::*;

    const IDENTIFIER: &str = "io.github.shikoko.tributary";

    /// A new folder for a test, with this in its name.
    fn folder(name: &str) -> PathBuf {
        let folder =
            std::env::temp_dir().join(format!("tributary-data-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    /// The app's own config, as it's built.
    fn config() -> Config {
        serde_json::from_str(include_str!("../tauri.conf.json")).unwrap()
    }

    #[test]
    fn the_data_folder_is_the_one_beside_the_program() {
        let unpacked = folder("beside a program");
        let program = unpacked.join("tributary.exe");
        assert_eq!(beside(&program), None);
        // A file with that name isn't one.
        std::fs::write(unpacked.join("data"), "").unwrap();
        assert_eq!(beside(&program), None);
        std::fs::remove_file(unpacked.join("data")).unwrap();
        std::fs::create_dir(unpacked.join("data")).unwrap();
        assert_eq!(beside(&program), Some(unpacked.join("data")));
        std::fs::remove_dir_all(unpacked).unwrap();
    }

    #[test]
    fn only_the_portable_version_has_one() {
        // Everywhere but on Windows, whatever is beside the program.
        if !cfg!(windows) {
            assert_eq!(beside_this_program(), None);
            let mut config = config();
            assert_eq!(use_if_there(&mut config), Ok(()));
            assert_eq!(config, self::config());
        }
    }

    #[test]
    fn a_folder_that_cant_be_written_to_is_noticed() {
        let data = folder("written to");
        assert!(writable(&data));
        // Nothing is left behind.
        assert_eq!(std::fs::read_dir(&data).unwrap().count(), 0);
        std::fs::remove_dir_all(&data).unwrap();
        assert!(!writable(&data));
    }

    #[test]
    fn everything_the_app_keeps_goes_in_it() {
        let data = folder("everything");
        let mut config = config();
        assert_eq!(config.app.app_directories_override, None);
        keep_in(&data, &mut config);
        assert_eq!(
            config.app.app_directories_override,
            Some(AppDirectoriesOverride::Root(data.clone()))
        );
        std::fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn a_copy_with_settings_of_its_own_runs_beside_the_others() {
        let identifier = |folder: &str| {
            let mut config = config();
            assert_eq!(config.identifier, IDENTIFIER);
            keep_in(Path::new(folder), &mut config);
            config.identifier
        };
        let stick = identifier(r"E:\Tributary\data");
        assert_ne!(stick, IDENTIFIER);
        assert_ne!(stick, identifier(r"E:\Another Tributary\data"));
        // Started again from the same folder, it's the same one.
        assert_eq!(stick, identifier(r"E:\Tributary\data"));
        assert_eq!(stick, identifier(r"e:\tributary\Data"));
        // It names Windows objects, which can't have a backslash in theirs.
        assert!(
            stick.chars().all(|c| c.is_ascii_alphanumeric() || c == '.'),
            "{stick}"
        );
    }
}
