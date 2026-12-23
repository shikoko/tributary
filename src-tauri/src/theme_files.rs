//! Theme files (`My Mocha.tributary-theme`): a colour theme someone made, as text that can be
//! read (`src/lib/themes/text.ts` writes and reads what's in them). Tributary saves and opens
//! them from the Themes window, and opens one that's double-clicked: the installers say the
//! ending is Tributary's (`fileAssociations` in `tauri.conf.json`), so the system starts it with
//! the file, or tells it on a Mac.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter};

use crate::error::Result;

/// The ending of a theme's file.
pub const EXTENSION: &str = "tributary-theme";

/// The endings a theme is read from: its own, and those of text, as some places (issues on
/// GitHub) only take files they know.
const READ: [&str; 3] = [EXTENSION, "json", "txt"];

/// A theme with every colour changed is a few KB: anything much bigger isn't one.
const MOST_BYTES: u64 = 256 * 1024;

/// The event the window hears that there are themes to open by: it asks for them (`take`).
pub const EVENT: &str = "open-theme";

/// The files Tributary was asked to open, until the window asks for them. It's the same before
/// there's a window to tell (it was started with a file) and after.
static ASKED: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn ends_in(path: &Path, endings: &[&str]) -> bool {
    path.extension().is_some_and(|ext| {
        endings
            .iter()
            .any(|ending| ext.eq_ignore_ascii_case(ending))
    })
}

/// The theme files among a program's arguments (the first is the program itself), started in `cwd`.
pub fn in_args(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<PathBuf> {
    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .map(|arg| cwd.join(arg))
        .filter(|path| ends_in(path, &[EXTENSION]) && path.is_file())
        .collect()
}

/// Notes theme files to open, for the window to ask for.
pub fn ask(files: impl IntoIterator<Item = PathBuf>) {
    let files = files
        .into_iter()
        .filter(|file| ends_in(file, &[EXTENSION]))
        .map(|file| file.to_string_lossy().into_owned());
    ASKED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .extend(files);
}

/// Notes theme files to open, and tells the window, if there's one yet.
pub fn ask_now(app: &AppHandle, files: Vec<PathBuf>) {
    if files.is_empty() {
        return;
    }
    ask(files);
    let _ = app.emit(EVENT, ());
}

/// The files Tributary was asked to open since the last time, each once.
pub fn take() -> Vec<String> {
    std::mem::take(&mut *ASKED.lock().unwrap_or_else(|e| e.into_inner()))
}

/// Save a theme's text to `file`, chosen by the user.
pub fn save(file: &str, text: &str) -> Result<()> {
    let path = Path::new(file);
    if !path.is_absolute() || !ends_in(path, &[EXTENSION]) {
        return Err(format!("Themes are saved as a .{EXTENSION} file.").into());
    }
    std::fs::write(path, text).map_err(|e| format!("Couldn't save {file}: {e}").into())
}

/// The text of the theme in `file`.
pub fn read(file: &str) -> Result<String> {
    let path = Path::new(file);
    if !path.is_absolute() || !ends_in(path, &READ) {
        return Err(format!("Themes are in .{EXTENSION} files.").into());
    }
    let couldnt = |e: std::io::Error| format!("Couldn't read {file}: {e}");
    if std::fs::metadata(path).map_err(couldnt)?.len() > MOST_BYTES {
        return Err("That file is too big to be a theme.".into());
    }
    let text = std::fs::read(path).map_err(couldnt)?;
    Ok(String::from_utf8_lossy(&text).into_owned())
}

// Tests may panic: a failed setup fails the test.
#[cfg(test)]
mod tests {
    use super::*;

    /// A new folder for a test, with this in its name.
    fn folder(name: &str) -> PathBuf {
        let folder =
            std::env::temp_dir().join(format!("tributary-themes-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn the_installers_give_tributary_its_ending() {
        let config: tauri::Config =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let associations = config.bundle.file_associations.unwrap();
        let endings: Vec<_> = associations
            .iter()
            .flat_map(|association| association.ext.iter().map(|ext| ext.0.as_str()))
            .collect();
        assert_eq!(endings, [EXTENSION]);
        // On Linux the ending belongs to a type of its own, which the packages describe.
        let types = include_str!("../linux/tributary-theme.xml");
        let mime = associations[0].mime_type.as_deref().unwrap();
        assert!(types.contains(&format!("type=\"{mime}\"")), "{types}");
        assert!(types.contains(&format!("*.{EXTENSION}")), "{types}");
        // Its icon on Windows is set for the type by its name.
        let hooks = include_str!("../windows/hooks.nsh");
        let name = associations[0].name.as_deref().unwrap();
        assert!(
            hooks.contains(&format!("Classes\\{name}\\DefaultIcon")),
            "{hooks}"
        );
    }

    #[test]
    fn finds_the_themes_among_the_arguments() {
        let folder = folder("arguments");
        let theme = folder.join("My Mocha.tributary-theme");
        let shouting = folder.join("LOUD.TRIBUTARY-THEME");
        let other = folder.join("notes.txt");
        for file in [&theme, &shouting, &other] {
            std::fs::write(file, "{}").unwrap();
        }
        std::fs::create_dir(folder.join("folder.tributary-theme")).unwrap();
        let args = [
            "tributary",
            "--flag",
            &theme.to_string_lossy(),
            // Given from the folder it's in.
            "LOUD.TRIBUTARY-THEME",
            &other.to_string_lossy(),
            "folder.tributary-theme",
            "gone.tributary-theme",
        ]
        .map(String::from);
        assert_eq!(in_args(args, &folder), vec![theme.clone(), shouting]);
        // The program itself is never one of them.
        let program = theme.to_string_lossy().into_owned();
        assert_eq!(in_args([program], &folder), Vec::<PathBuf>::new());
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn hands_over_each_file_once() {
        ask([
            PathBuf::from("/themes/a.tributary-theme"),
            PathBuf::from("/themes/b.txt"),
        ]);
        ask([PathBuf::from("/themes/c.tributary-theme")]);
        assert_eq!(
            take(),
            ["/themes/a.tributary-theme", "/themes/c.tributary-theme"]
        );
        assert_eq!(take(), Vec::<String>::new());
    }

    #[test]
    fn saves_a_theme_and_reads_it_back() {
        let folder = folder("saving");
        let file = folder.join("My Mocha.tributary-theme");
        let file = file.to_string_lossy();
        save(&file, "{ \"name\": \"Café\" }").unwrap();
        assert_eq!(read(&file).unwrap(), "{ \"name\": \"Café\" }");
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn leaves_other_files_alone() {
        let folder = folder("others");
        let at = |name: &str| folder.join(name).to_string_lossy().into_owned();
        assert!(save(&at("theme.json"), "{}").is_err());
        assert!(save("here.tributary-theme", "{}").is_err());
        std::fs::write(at("photo.png"), "x").unwrap();
        assert!(read(&at("photo.png")).is_err());
        assert!(read("here.tributary-theme").is_err());
        assert!(read(&at("gone.tributary-theme")).is_err());
        // One attached to an issue as text is read.
        std::fs::write(at("theme.txt"), "{}").unwrap();
        assert_eq!(read(&at("theme.txt")).unwrap(), "{}");
        std::fs::write(at("big.tributary-theme"), vec![b' '; 300 * 1024]).unwrap();
        let error = read(&at("big.tributary-theme")).unwrap_err();
        assert!(error.to_string().contains("too big"), "{error}");
        std::fs::remove_dir_all(folder).unwrap();
    }
}
