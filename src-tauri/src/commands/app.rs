//! Commands about the app itself: its settings files, other apps, AI commit messages,
//! installing git, updates, licences, problems and diagnostics, custom commands, git's
//! prompts and the activity log.

use std::path::PathBuf;
use ts_rs::TS;

use tauri::{AppHandle, Emitter};

use crate::actions::{self, Action};
use crate::error::Result;
use crate::{diagnostics, git, updates};

use super::blocking;

/// Show the app's icon for its theme: dark or light.
#[tauri::command]
pub fn set_app_icon(app: tauri::AppHandle, dark: bool) -> Result<()> {
    crate::app_icon::set(&app, dark)
}

/// Settings files are small: anything bigger isn't one.
const MOST_SETTINGS_BYTES: u64 = 5 * 1024 * 1024;

fn settings_file(file: &str) -> Result<PathBuf> {
    let path = PathBuf::from(file);
    if !path.is_absolute()
        || path
            .extension()
            .is_none_or(|ext| !ext.eq_ignore_ascii_case("json"))
    {
        return Err("Settings are saved as a .json file.".into());
    }
    Ok(path)
}

/// Save exported settings (JSON) to `file`, chosen by the user.
#[tauri::command]
pub async fn save_settings_file(file: String, text: String) -> Result<()> {
    blocking(move || {
        let path = settings_file(&file)?;
        if text.len() as u64 > MOST_SETTINGS_BYTES {
            return Err("Those settings are too big to save.".into());
        }
        std::fs::write(&path, text).map_err(|e| format!("Couldn't save {file}: {e}").into())
    })
    .await
}

/// Read settings exported from Tributary (JSON) from `file`, chosen by the user.
#[tauri::command]
pub async fn read_settings_file(file: String) -> Result<String> {
    blocking(move || {
        let path = settings_file(&file)?;
        let size = std::fs::metadata(&path)
            .map_err(|e| format!("Couldn't read {file}: {e}"))?
            .len();
        if size > MOST_SETTINGS_BYTES {
            return Err("That file is too big to be Tributary's settings.".into());
        }
        std::fs::read_to_string(&path).map_err(|e| format!("Couldn't read {file}: {e}").into())
    })
    .await
}

/// Save a theme's text to `file`, chosen by the user.
#[tauri::command]
pub async fn save_theme_file(file: String, text: String) -> Result<()> {
    blocking(move || crate::theme_files::save(&file, &text)).await
}

/// Read a theme's text from `file`: chosen, dropped on the window or double-clicked.
#[tauri::command]
pub async fn read_theme_file(file: String) -> Result<String> {
    blocking(move || crate::theme_files::read(&file)).await
}

/// The theme files Tributary was asked to open since the last time: the window asks as it
/// starts, and when it hears `theme_files::EVENT`.
#[tauri::command]
pub fn themes_to_open() -> Vec<String> {
    crate::theme_files::take()
}

/// Export the settings (their JSON) to a git repository of your own: committed and pushed.
#[tauri::command]
pub async fn export_settings_to_repository(url: String, contents: String) -> Result<String> {
    blocking(move || crate::settings_repo::export(&url, &contents, &[])).await
}

/// The settings exported to a git repository, as JSON.
#[tauri::command]
pub async fn import_settings_from_repository(url: String) -> Result<String> {
    blocking(move || crate::settings_repo::import(&url)).await
}

/// The editors and terminals installed here.
#[tauri::command]
pub async fn installed_apps() -> Result<Vec<crate::apps::App>> {
    blocking(|| Ok(crate::apps::installed_apps())).await
}

/// Open the repository at `path` (and `file` in it, relative to its top, for an editor) in
/// an editor or terminal.
#[tauri::command]
pub async fn open_in_app(app: String, path: String, file: Option<String>) -> Result<()> {
    blocking(move || {
        let folder = PathBuf::from(&path);
        let file = match file {
            Some(file) => {
                let relative = std::path::Path::new(&file);
                if relative.is_absolute()
                    || relative
                        .components()
                        .any(|part| matches!(part, std::path::Component::ParentDir))
                {
                    return Err(format!("{file} isn't in this repository.").into());
                }
                Some(folder.join(relative))
            }
            None => None,
        };
        crate::apps::open_in(&app, &folder, file.as_deref())
    })
    .await
}

/// Forget the authors' pictures kept on this computer (profile pictures were turned off).
#[tauri::command]
pub fn forget_avatars() {
    crate::avatars::forget();
}

/// Ask again about the authors found to have no picture (after signing in).
#[tauri::command]
pub fn forget_missing_avatars() {
    crate::avatars::forget_missing();
}

/// Profile pictures of these authors, as `data:` URLs (null for those without one).
#[tauri::command]
pub async fn avatars(
    path: String,
    emails: Vec<String>,
) -> Result<std::collections::HashMap<String, Option<String>>> {
    crate::avatars::avatars(&PathBuf::from(path), emails).await
}

/// Whether a key is kept for the AI that writes commit messages.
#[tauri::command]
pub async fn ai_key(setup: crate::ai::AiSetup) -> Result<crate::ai::AiKey> {
    blocking(move || crate::ai::key(&setup)).await
}

/// Check an AI provider's key, then hand it to git's credential helper.
#[tauri::command]
pub async fn ai_save_key(setup: crate::ai::AiSetup, key: String) -> Result<crate::ai::AiKey> {
    crate::ai::save_key(&setup, &key).await
}

/// Forget an AI provider's key.
#[tauri::command]
pub async fn ai_forget_key(setup: crate::ai::AiSetup) -> Result<()> {
    blocking(move || crate::ai::forget_key(&setup)).await
}

/// An AI provider's models, from the provider.
#[tauri::command]
pub async fn ai_models(setup: crate::ai::AiSetup) -> Result<crate::ai::AiModels> {
    crate::ai::models(&setup).await
}

/// Write a commit message for the staged changes with AI.
#[tauri::command]
pub async fn write_commit_message(
    path: String,
    setup: crate::ai::AiSetup,
    style: crate::ai::MessageStyle,
    draft: String,
) -> Result<crate::ai::WrittenMessage> {
    crate::ai::write_commit_message(&PathBuf::from(path), &setup, style, &draft).await
}

/// Where git is and which version, or what's in the way when it isn't there.
#[tauri::command]
pub async fn git_install() -> Result<git::install::GitInstall> {
    blocking(|| Ok(git::install::installed())).await
}

/// Look for git again (after installing it, say).
#[tauri::command]
pub async fn look_for_git() -> Result<git::install::GitInstall> {
    blocking(|| Ok(git::install::look_again())).await
}

/// Open Apple's installer for the Command Line Tools, which bring git (macOS).
#[tauri::command]
pub async fn install_command_line_tools() -> Result<()> {
    blocking(git::install::install_command_line_tools).await
}

/// A newer version of Tributary, if there is one (a beta too, if `beta`).
#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    beta: Option<bool>,
) -> Result<Option<updates::UpdateInfo>> {
    updates::check(&app, beta.unwrap_or(false)).await
}

/// Download the update found by `check_for_update`, without installing it. Reports the
/// download as `update-progress` events.
#[tauri::command]
pub async fn download_update(app: AppHandle) -> Result<()> {
    updates::download(&app).await
}

/// Install the downloaded update and restart, once no git command is running. False if
/// `stop_update_restart` stopped the wait.
#[tauri::command]
pub async fn restart_to_update(app: AppHandle) -> Result<bool> {
    updates::restart(&app).await
}

/// Stop waiting to restart for an update.
#[tauri::command]
pub fn stop_update_restart() {
    updates::stop_waiting();
}

/// How this copy of Tributary gets new versions: by itself, or through dnf, or not at all.
#[tauri::command]
pub fn updated_by() -> updates::UpdatedBy {
    updates::updated_by()
}

/// The licences of the software Tributary is made with (THIRD_PARTY_NOTICES.txt) and
/// Tributary's own (LICENSE), both installed beside the app.
#[tauri::command]
pub fn third_party_notices(app: AppHandle) -> Result<Notices> {
    use tauri::Manager;
    use tauri::path::BaseDirectory;

    let read = |name: &str| {
        app.path()
            .resolve(name, BaseDirectory::Resource)
            .ok()
            .and_then(|path| std::fs::read_to_string(path).ok())
    };
    let notices = read("THIRD_PARTY_NOTICES.txt").ok_or(
        "This copy of Tributary was installed without its list of licences: it's THIRD_PARTY_NOTICES.txt in Tributary's source code.",
    )?;
    Ok(Notices {
        notices,
        license: read("LICENSE"),
    })
}

/// What `third_party_notices` gives back.
#[derive(serde::Serialize, TS)]
#[ts(rename = "ThirdPartyNotices")]
pub struct Notices {
    /// THIRD_PARTY_NOTICES.txt, as tools/notices.mjs writes it (see lib/notices.ts).
    pub notices: String,
    /// Tributary's own licence, when it's installed too.
    pub license: Option<String>,
}

/// Something that went wrong in the interface (an error that stopped it), kept in the
/// problems log. Returns where the log is.
#[tauri::command]
pub fn report_problem(what: String) -> Option<String> {
    // Bounded, so a runaway error can't fill the log in one go.
    let what: String = what.chars().take(4000).collect();
    crate::problems::note(&format!("interface: {what}"));
    crate::problems::log_file().map(|file| file.display().to_string())
}

/// The folders Tributary was started with (Explorer's Open in Tributary), once: the window
/// opens them as it starts. Those of a later start come as `open_folder::EVENT`.
#[tauri::command]
pub fn startup_folders() -> Vec<String> {
    crate::open_folder::take()
}

/// Whether the window was loaded again, as its web content process stopped: said once.
#[tauri::command]
pub fn take_loaded_again() -> bool {
    crate::web_content::take_loaded_again()
}

/// Versions, the platform, and how the repository at `path` (if any) is set up, for
/// reporting a problem.
#[tauri::command]
pub async fn diagnostics(path: Option<String>) -> Result<diagnostics::Diagnostics> {
    blocking(move || {
        Ok(diagnostics::diagnostics(
            path.as_deref().map(std::path::Path::new),
        ))
    })
    .await
}

/// What `action` is like: how it shows while it runs, whether it can be stopped or run again
/// with changes put aside, and whether it rewrites history.
#[tauri::command]
pub fn action_info(action: Action) -> actions::ActionInfo {
    action.info()
}

/// Stop the fetch, pull or push running in the repository at `path`, or without a path,
/// everything that is running (a clone).
#[tauri::command]
pub fn cancel_action(path: Option<String>) -> bool {
    git::cancel(path.as_deref().map(std::path::Path::new))
}

/// Stop the custom command running as `id` (see `run_custom_command`), and what it started.
/// False when it isn't running.
#[tauri::command]
pub fn stop_custom_command(id: u64) -> bool {
    crate::custom_commands::stop(id)
}

/// Run a custom command (Settings → Custom commands): `program`, with `args` exactly as they
/// are and never through a shell, in the repository at `path`; as an app (`as_app`: see
/// `custom_program_is_app`), it doesn't depend on Tributary staying open. What it prints comes
/// as `custom-command-output` events with `id` until it ends; `stop_custom_command` stops it.
#[tauri::command]
pub async fn run_custom_command(
    app: AppHandle,
    id: u64,
    path: String,
    program: String,
    args: Vec<String>,
    as_app: bool,
) -> Result<crate::custom_commands::CommandEnd> {
    blocking(move || {
        let print = |text| {
            let _ = app.emit(
                "custom-command-output",
                crate::custom_commands::CommandOutput { id, text },
            );
        };
        let folder = PathBuf::from(&path);
        if as_app {
            crate::custom_commands::run_app(id, &folder, &program, &args, &print)
        } else {
            crate::custom_commands::run(id, &folder, &program, &args, &print)
        }
    })
    .await
}

/// Whether `program`, typed as a custom command's program (its values filled in), can be
/// run in the repository at `path` (none: ""): not when it's a folder or a file that can't run
/// by itself, like a document. When it can't be told, it can.
#[tauri::command]
pub async fn custom_program_runs(path: String, program: String) -> Result<bool> {
    blocking(move || {
        Ok(crate::custom_commands::can_run(
            &program,
            &PathBuf::from(&path),
            crate::host::search_path().as_deref(),
            crate::custom_commands::home().as_deref(),
        ))
    })
    .await
}

/// Whether `program`, typed as a custom command's program (its values filled in), opens a
/// window of its own and stays open, like an editor, in the repository at `path` (none: ""):
/// on Windows, a program made for windows; on macOS, a program in an app. When it can't be
/// told (Linux, a script, it isn't found), it doesn't.
#[tauri::command]
pub async fn custom_program_is_app(path: String, program: String) -> Result<bool> {
    blocking(move || {
        Ok(crate::custom_commands::is_app(
            &program,
            &PathBuf::from(&path),
            crate::host::search_path().as_deref(),
            crate::custom_commands::home().as_deref(),
        ))
    })
    .await
}

/// Open `file` for a custom command that opens a file, in the repository at `path`: with the
/// app it opens with when it's double-clicked. A relative `file` is in the repository. Gives
/// back the file opened.
#[tauri::command]
pub async fn open_custom_file(path: String, file: String) -> Result<String> {
    blocking(move || {
        crate::custom_commands::open_file(&PathBuf::from(&path), &file)
            .map(|opened| opened.display().to_string())
    })
    .await
}

/// Answer a question git asked (a `git-prompt` event): with what was typed, or None when it
/// was cancelled.
#[tauri::command]
pub fn answer_git_prompt(id: u64, answer: Option<git::askpass::GitPromptAnswer>) {
    git::askpass::answer(id, answer);
}

/// The git commands Tributary ran recently, oldest first. New ones arrive as `activity`
/// events.
#[tauri::command]
pub fn activity_log() -> Vec<git::LogEntry> {
    git::activity()
}
