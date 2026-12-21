//! Tributary's setup for Windows: a small window in the app's own style, around the NSIS
//! installers Tauri builds for the app. It shows the terms, then installs Tributary just for
//! you (no administrator needed) or, from Custom install, for everyone on the PC (Windows asks
//! for an administrator), in the folder chosen. The installers run silently (`/S`), so what
//! they do stays theirs: the uninstall entry, the folder remembered. They're run with `/NS`,
//! as the desktop shortcut is the setup's to offer; the Start menu shortcut, which `/NS`
//! skips, is made by Tributary's addition to them (`windows/hooks.nsh`).
//!
//! It's also what the automatic updates download and run (Tauri's updater starts it with
//! `/UPDATE`). It updates the Tributary that started it, showing its own window when Tributary
//! is restarted for the update, and nothing when the update is installed as Tributary quits.
//!
//! Started with `/S`, it installs without a window (`/ALLUSERS` for everyone, from an
//! administrator's prompt), for IT departments' tools. Without WebView2 (which only very old
//! Windows 10 lacks), it runs the installer with its own pages.
//!
//! The same program, built without the installers, is Tributary's uninstall window: it's
//! installed beside the app as `tributary-uninstall.exe`, and the uninstall entry points to
//! it (see `windows/hooks.nsh`). It runs the installer's own `uninstall.exe` silently, and
//! can remove your settings too.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod launch;
mod placement;
mod record;

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

use launch::{Installed, Launch, installer_args, parse, target, update_args};
use placement::{app_window_middle, center_on_display};

/// The window's size, in logical pixels.
const SIZE: (f64, f64) = (720.0, 480.0);

/// Tributary's identifier: its settings and the window's data are in folders by this name.
const APP_ID: &str = "io.github.shikoko.tributary";

/// The version being installed (the release build sets it).
const VERSION: &str = match option_env!("TRIBUTARY_VERSION") {
    Some(version) => version,
    None => "dev",
};

/// Tauri's installer for the app, installing just for you (see build.rs).
#[cfg(has_installer)]
const JUST_ME: &[u8] = include_bytes!(env!("TRIBUTARY_INSTALLER"));
#[cfg(not(has_installer))]
const JUST_ME: &[u8] = &[];

/// The same, installing for everyone on the PC.
#[cfg(has_installer_all)]
const EVERYONE: &[u8] = include_bytes!(env!("TRIBUTARY_INSTALLER_ALL"));
#[cfg(not(has_installer_all))]
const EVERYONE: &[u8] = &[];

/// What the window starts from.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Info {
    version: &'static str,
    /// Where it installs just for you, and for everyone, unless another folder is chosen.
    just_me_folder: String,
    everyone_folder: String,
    /// The setup can install for everyone too.
    can_install_for_everyone: bool,
    /// Tributary is installed already: it's updated where it is.
    installed: Option<Installed>,
    /// Started by the updater, with a window (Tributary is restarted for the update).
    update: bool,
    /// The uninstall window.
    uninstall: bool,
    /// How big the installer is, to pace the progress bar.
    size: usize,
}

/// Whether Tributary can be installed in a folder.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderCheck {
    ok: bool,
    /// "admin" when only an administrator can write there, or what else is wrong.
    problem: Option<String>,
}

#[tauri::command]
fn info(launch: State<Launch>) -> Info {
    let installs = platform::installs();
    let installed = if launch.update {
        target(&installs, launch.installed.as_deref())
    } else if let Some(folder) = &launch.uninstall {
        target(&installs, Some(folder))
    } else {
        installs.first().cloned()
    };
    Info {
        version: VERSION,
        just_me_folder: platform::default_folder(false),
        everyone_folder: platform::default_folder(true),
        can_install_for_everyone: !EVERYONE.is_empty(),
        size: if installed.as_ref().is_some_and(|i| i.everyone) {
            EVERYONE.len()
        } else {
            JUST_ME.len()
        },
        installed,
        update: launch.update,
        uninstall: launch.uninstall.is_some(),
    }
}

/// Tributary can go in `folder`: for everyone, the folder is on a drive that's there (an
/// administrator writes it); just for you, the nearest folder of it that exists takes a new
/// file. Nothing is left behind (no folder is made just to check).
#[tauri::command]
fn check_folder(folder: String, everyone: bool) -> FolderCheck {
    let mut existing = std::path::PathBuf::from(&folder);
    while !existing.is_dir() {
        if !existing.pop() {
            return FolderCheck {
                ok: false,
                problem: Some("That folder isn't on a drive this PC can reach.".into()),
            };
        }
    }
    if everyone {
        return FolderCheck {
            ok: true,
            problem: None,
        };
    }
    let probe = existing.join(format!(".tributary-setup-{}", std::process::id()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            FolderCheck {
                ok: true,
                problem: None,
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => FolderCheck {
            ok: false,
            problem: Some("admin".into()),
        },
        Err(e) => FolderCheck {
            ok: false,
            problem: Some(format!("Tributary can't be installed there ({e}).")),
        },
    }
}

/// Windows' folder picker. A folder that isn't called Tributary gets one inside it, as
/// installers do, so Tributary's files don't mix with others.
#[tauri::command]
async fn choose_folder(app: AppHandle, current: String) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    let start = std::path::PathBuf::from(&current);
    let start = start.parent().unwrap_or(&start).to_path_buf();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Choose where to install Tributary")
            .set_directory(start)
            .blocking_pick_folder()
    })
    .await
    .ok()??;
    let folder = picked.into_path().ok()?;
    let named = folder
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("Tributary"));
    Some(
        if named {
            folder
        } else {
            folder.join("Tributary")
        }
        .display()
        .to_string(),
    )
}

/// Tributary is open (installing would have to close it).
#[tauri::command]
fn running() -> bool {
    platform::running()
}

/// Install into `folder`, just for you or for everyone.
#[tauri::command]
async fn install(folder: String, everyone: bool) -> Result<(), String> {
    if (if everyone { EVERYONE } else { JUST_ME }).is_empty() {
        return Err("This setup was built without Tributary inside it.".into());
    }
    let args = installer_args(&["/NS".to_string(), format!("/D={folder}")]);
    tauri::async_runtime::spawn_blocking(move || platform::run_installer(everyone, &args, true))
        .await
        .map_err(|e| e.to_string())?
}

/// Started by the updater: update the Tributary it's for, and close (the installer opens
/// Tributary again).
#[tauri::command]
async fn update(app: AppHandle, launch: State<'_, Launch>) -> Result<(), String> {
    let launch = launch.inner().clone();
    let start = std::time::Instant::now();
    // Where the window is as the update starts (its page has loaded by now), and whether
    // it can be seen.
    match app.get_webview_window("setup") {
        Some(window) => record::note(&format!(
            "updating, the window at {}, {}, {}",
            window
                .outer_position()
                .map_or("an unknown place".into(), |place| format!(
                    "({}, {})",
                    place.x, place.y
                )),
            if window.is_visible().unwrap_or(false) {
                "shown"
            } else {
                "hidden"
            },
            if window.is_focused().unwrap_or(false) {
                "in front"
            } else {
                "not in front"
            },
        )),
        None => record::note("updating, without its window"),
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        let install = target(&platform::installs(), launch.installed.as_deref());
        let everyone = install.as_ref().is_some_and(|install| install.everyone);
        platform::run_installer(
            everyone,
            &update_args(&launch.pass_on, install.as_ref()),
            true,
        )
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|result| result);
    match &result {
        Ok(()) => record::note(&format!("updated in {:.1}s", start.elapsed().as_secs_f64())),
        Err(error) => record::note(&format!(
            "couldn't update after {:.1}s: {error}",
            start.elapsed().as_secs_f64()
        )),
    }
    result?;
    app.exit(0);
    Ok(())
}

/// Uninstall the Tributary this window is for, and its settings too with `remove_settings`.
#[tauri::command]
async fn uninstall(launch: State<'_, Launch>, remove_settings: bool) -> Result<(), String> {
    let folder = launch
        .uninstall
        .clone()
        .ok_or("This isn't the uninstall window.")?;
    tauri::async_runtime::spawn_blocking(move || {
        let installed = target(&platform::installs(), Some(&folder));
        let everyone = installed.as_ref().is_some_and(|install| install.everyone);
        platform::uninstall(&folder, everyone)?;
        if remove_settings {
            platform::remove_settings();
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Start Tributary from `folder`, adding a desktop shortcut first if asked.
#[tauri::command]
fn open(folder: String, shortcut: bool) -> Result<(), String> {
    if shortcut {
        // A shortcut that couldn't be made isn't worth stopping for.
        let _ = platform::desktop_shortcut(&folder);
    }
    platform::open(&folder)
}

/// Add a desktop shortcut without opening Tributary (closing the window instead).
#[tauri::command]
fn add_shortcut(folder: String) -> Result<(), String> {
    platform::desktop_shortcut(&folder)
}

/// Install or update without a window; the installer's exit code.
fn without_window(launch: &Launch) -> i32 {
    let install = if launch.update {
        target(&platform::installs(), launch.installed.as_deref())
    } else {
        None
    };
    let everyone = if launch.update {
        let everyone = install.as_ref().is_some_and(|install| install.everyone);
        // An update installed as Tributary quits doesn't ask for an administrator: it waits
        // for Restart to update instead.
        if everyone && !launch.restart {
            return 0;
        }
        everyone
    } else {
        launch.everyone
    };
    // Updates for everyone ask for an administrator; IT tools (`/S /ALLUSERS`) run as one.
    let elevate = launch.update && everyone;
    let args = if launch.update {
        update_args(&launch.pass_on, install.as_ref())
    } else {
        installer_args(&launch.pass_on)
    };
    match platform::run_installer(everyone, &args, elevate) {
        Ok(()) => {
            record::note("installed, without a window");
            0
        }
        Err(error) => {
            record::note(&format!("couldn't install, without a window: {error}"));
            eprintln!("{error}");
            1
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if platform::is_uninstaller() {
        let from_temporary_copy = args
            .iter()
            .any(|arg| arg.to_ascii_uppercase().starts_with("/UNINSTALL="));
        if !from_temporary_copy {
            // Started with the uninstaller's own flags (Tauri's installer does, before
            // reinstalling): hand over to it, without a window.
            if !args.is_empty() {
                std::process::exit(platform::run_uninstaller_as_asked(&args));
            }
            // Started from Tributary's folder: run from a copy elsewhere, so the folder
            // (this program with it) can go.
            platform::run_from_temporary_copy();
            return;
        }
    }
    let started = args.join(" ");
    let launch = parse(args);
    let uninstalling = launch.uninstall.is_some();
    let windowless = launch.silent || (launch.update && !launch.restart);
    record::note(&format!(
        "started ({}{}) with: {started}",
        if launch.update {
            "update"
        } else if uninstalling {
            "uninstall"
        } else {
            "install"
        },
        if windowless { ", without a window" } else { "" },
    ));
    if windowless || !platform::can_show_window() {
        if windowless || launch.update {
            std::process::exit(without_window(&launch));
        }
        platform::run_installer_with_its_pages();
        return;
    }
    let built = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(launch)
        .invoke_handler(tauri::generate_handler![
            info,
            check_folder,
            choose_folder,
            running,
            install,
            update,
            uninstall,
            open,
            add_shortcut
        ])
        .setup(|app| {
            let launch = app.state::<Launch>();
            let title = if launch.uninstall.is_some() {
                "Uninstall Tributary"
            } else if launch.update {
                "Updating Tributary"
            } else {
                "Install Tributary"
            };
            let window =
                WebviewWindowBuilder::new(app, "setup", WebviewUrl::App("index.html".into()))
                    .title(title)
                    .inner_size(SIZE.0, SIZE.1)
                    .resizable(false)
                    .maximizable(false)
                    .decorations(false)
                    .shadow(true)
                    .center()
                    .theme(Some(tauri::Theme::Dark))
                    .background_color(tauri::window::Color(20, 22, 27, 255))
                    // The window's browser data goes to a temporary folder, not next to the app's.
                    .data_directory(std::env::temp_dir().join("tributary-setup"))
                    // Shown once it's in place, so it isn't seen moving.
                    .visible(false)
                    // An update's window is only there for the few seconds the update takes,
                    // and it starts as Tributary closes, when Windows may leave a program
                    // started in the background behind the window in front: it stays on top.
                    .always_on_top(launch.update)
                    .build()?;
            // An update opens on the display Tributary's window was on, not the main one.
            if launch.update {
                match app_window_middle(app.handle()) {
                    Some(point) => match center_on_display(&window, point) {
                        Ok(Some(place)) => record::note(&format!("Tributary was at {point:?}: the window goes to {place:?}")),
                        Ok(None) => record::note(&format!("Tributary was at {point:?}, on no display there is now: the window stays in the middle of the main one")),
                        Err(error) => record::note(&format!("couldn't place the window: {error}")),
                    },
                    None => record::note("where Tributary was isn't saved: the window stays in the middle of the main one"),
                }
            }
            window.show()?;
            if launch.update {
                let _ = window.set_focus();
            }
            Ok(())
        })
        .run(tauri::generate_context!());
    if let Err(error) = built {
        record::note(&format!("couldn't start: {error}"));
        eprintln!("Tributary's setup couldn't start: {error}");
    }
    // The uninstall window ran from a temporary copy of itself: it goes too.
    if uninstalling {
        platform::delete_self_later();
    }
}

#[cfg(windows)]
#[path = "platform/windows.rs"]
mod platform;

#[cfg(not(windows))]
#[path = "platform/elsewhere.rs"]
mod platform;

#[cfg(test)]
mod tests;
