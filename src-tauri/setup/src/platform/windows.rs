//! What the setup does on Windows: finding what's installed, running the installers and the
//! uninstaller, opening the app and making its shortcut.

use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::{EVERYONE, Installed, JUST_ME, VERSION};

/// Don't flash a console window.
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Tributary keeps running after the setup closes.
const DETACHED_PROCESS: u32 = 0x0000_0008;
/// Where the installers record the installed app (their `UNINSTKEY`), in the current
/// user's registry or the PC's.
const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Tributary";
/// What the elevated installer's exit code is when the person said no to Windows.
const CANCELLED: i32 = 1223;

pub fn can_show_window() -> bool {
    tauri::webview_version().is_ok()
}

pub fn default_folder(everyone: bool) -> String {
    let base = if everyone {
        std::env::var_os("ProgramW6432").or_else(|| std::env::var_os("ProgramFiles"))
    } else {
        std::env::var_os("LOCALAPPDATA")
    };
    base.map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("Tributary")
        .display()
        .to_string()
}

/// Tributary as installed just for you, then for everyone.
pub fn installs() -> Vec<Installed> {
    [
        (windows_registry::CURRENT_USER, false),
        (windows_registry::LOCAL_MACHINE, true),
    ]
    .into_iter()
    .filter_map(|(root, everyone)| {
        let key = root.open(UNINSTALL_KEY).ok()?;
        let folder = key.get_string("InstallLocation").ok()?;
        let folder = folder.trim().trim_matches('"').to_string();
        (!folder.is_empty()).then(|| Installed {
            folder,
            version: key.get_string("DisplayVersion").ok(),
            everyone,
        })
    })
    .collect()
}

pub fn running() -> bool {
    Command::new("tasklist")
        .args(["/FI", "IMAGENAME eq tributary.exe", "/FO", "CSV", "/NH"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .is_ok_and(|output| {
            String::from_utf8_lossy(&output.stdout)
                .to_ascii_lowercase()
                .contains("\"tributary.exe\"")
        })
}

/// The installer, written where it can run from.
fn installer_file(everyone: bool) -> Result<PathBuf, String> {
    let (bytes, kind) = if everyone {
        (EVERYONE, "everyone")
    } else {
        (JUST_ME, "user")
    };
    if bytes.is_empty() {
        return Err("This setup was built without Tributary inside it.".into());
    }
    let path = std::env::temp_dir().join(format!("Tributary-{VERSION}-{kind}-installer.exe"));
    std::fs::write(&path, bytes).map_err(|e| format!("Couldn't unpack the installer ({e})."))?;
    Ok(path)
}

/// Run an installer with `args` and wait for it. For everyone, with `elevate`, Windows
/// asks for an administrator first.
pub fn run_installer(everyone: bool, args: &[String], elevate: bool) -> Result<(), String> {
    let installer = installer_file(everyone)?;
    let code = if everyone && elevate {
        elevated(&installer, args)
    } else {
        let mut command = Command::new(&installer);
        for arg in args {
            // NSIS reads `/D=` without quotes, even with spaces.
            if arg.to_ascii_uppercase().starts_with("/D=") {
                command.raw_arg(arg);
            } else {
                command.arg(arg);
            }
        }
        command
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Couldn't start the installer ({e})."))
            .map(|status| status.code().unwrap_or(-1))
    };
    let _ = std::fs::remove_file(&installer);
    match code? {
        0 => Ok(()),
        CANCELLED => {
            Err("Windows didn't get an administrator's permission, so nothing was changed.".into())
        }
        1 => Err("The installer stopped before finishing. Is Tributary still open?".into()),
        code => Err(format!(
            "The installer stopped with an error (code {code})."
        )),
    }
}

/// The installer started through Windows' "Run as administrator" (PowerShell's
/// Start-Process -Verb RunAs), which shows the permission prompt; its exit code.
fn elevated(installer: &Path, args: &[String]) -> Result<i32, String> {
    let quote = |text: &str| format!("'{}'", text.replace('\'', "''"));
    let list = args
        .iter()
        .map(|arg| quote(arg))
        .collect::<Vec<_>>()
        .join(",");
    let script = format!(
        "try {{ $p = Start-Process -FilePath {} -ArgumentList {} -Verb RunAs -PassThru -ErrorAction Stop; $p.WaitForExit(); exit $p.ExitCode }} catch {{ exit {} }}",
        quote(&installer.display().to_string()),
        list,
        CANCELLED
    );
    Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Couldn't ask Windows for an administrator ({e})."))
        .map(|status| status.code().unwrap_or(-1))
}

fn app(folder: &str) -> PathBuf {
    Path::new(folder).join("tributary.exe")
}

pub fn open(folder: &str) -> Result<(), String> {
    Command::new(app(folder))
        .current_dir(folder)
        .creation_flags(DETACHED_PROCESS)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Couldn't open Tributary ({e})."))
}

/// A shortcut on the desktop, made by Windows' own shell object (through PowerShell),
/// on whichever folder the desktop really is (OneDrive moves it, for example).
pub fn desktop_shortcut(folder: &str) -> Result<(), String> {
    let quote = |text: &str| format!("'{}'", text.replace('\'', "''"));
    let target = app(folder).display().to_string();
    let script = format!(
        "$desktop = [Environment]::GetFolderPath('Desktop'); \
         $link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop 'Tributary.lnk')); \
         $link.TargetPath = {}; $link.WorkingDirectory = {}; $link.Save()",
        quote(&target),
        quote(folder)
    );
    let status = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Couldn't add the shortcut ({e})."))?;
    if status.success() {
        Ok(())
    } else {
        Err("Couldn't add the shortcut.".into())
    }
}

pub fn run_installer_with_its_pages() {
    if let Ok(installer) = installer_file(false) {
        let _ = Command::new(installer).spawn();
    }
}

/// This is the uninstall window: installed beside Tributary as `tributary-uninstall.exe`.
pub fn is_uninstaller() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|exe| {
            exe.file_name()
                .map(|name| name.to_string_lossy().to_ascii_lowercase())
        })
        .is_some_and(|name| name.contains("uninstall"))
}

/// Run the uninstall window from a copy in the temporary folder, for Tributary's folder.
pub fn run_from_temporary_copy() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let Some(folder) = exe.parent().map(|folder| folder.display().to_string()) else {
        return;
    };
    let copy = std::env::temp_dir().join(format!("tributary-uninstall-{}.exe", std::process::id()));
    if std::fs::copy(&exe, &copy).is_ok() {
        let _ = Command::new(&copy)
            .arg(format!("/UNINSTALL={folder}"))
            .spawn();
    }
}

/// Started with the uninstaller's flags: run `uninstall.exe` beside this program with
/// them, and wait; its exit code.
pub fn run_uninstaller_as_asked(args: &[String]) -> i32 {
    let Some(uninstaller) = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|folder| folder.join("uninstall.exe")))
    else {
        return 2;
    };
    let mut command = Command::new(uninstaller);
    for arg in args {
        // NSIS reads `_?=` without quotes, even with spaces.
        if arg.starts_with("_?=") {
            command.raw_arg(arg);
        } else {
            command.arg(arg);
        }
    }
    command
        .status()
        .ok()
        .and_then(|status| status.code())
        .unwrap_or(2)
}

/// Run Tributary's uninstaller silently (through Windows' administrator prompt, for an
/// install for everyone), and wait until it's done: it carries on from a copy of itself,
/// so its uninstall entry going is the sign.
pub fn uninstall(folder: &str, everyone: bool) -> Result<(), String> {
    let uninstaller = Path::new(folder).join("uninstall.exe");
    if !uninstaller.is_file() {
        return Err("Tributary's uninstaller isn't in its folder any more.".into());
    }
    let code = if everyone {
        elevated(&uninstaller, &["/S".to_string()])?
    } else {
        Command::new(&uninstaller)
            .arg("/S")
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Couldn't start the uninstaller ({e})."))?
            .code()
            .unwrap_or(-1)
    };
    match code {
        0 => {}
        CANCELLED => {
            return Err(
                "Windows didn't get an administrator's permission, so nothing was changed.".into(),
            );
        }
        code => {
            return Err(format!(
                "The uninstaller stopped with an error (code {code})."
            ));
        }
    }
    let gone = || {
        !installs()
            .iter()
            .any(|install| crate::launch::same_folder(&install.folder, folder))
    };
    for _ in 0..600 {
        if gone() {
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
    }
    Err("The uninstaller hasn't finished. Is Tributary still open?".into())
}

/// Your settings and the window's data (as the uninstaller's own "Delete the application
/// data" does), for the person running this.
pub fn remove_settings() {
    for variable in ["APPDATA", "LOCALAPPDATA"] {
        if let Some(base) = std::env::var_os(variable) {
            let _ = std::fs::remove_dir_all(PathBuf::from(base).join(super::APP_ID));
        }
    }
}

/// Delete this program (a temporary copy) once it has closed.
pub fn delete_self_later() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    if !exe.starts_with(std::env::temp_dir()) {
        return;
    }
    let _ = Command::new("cmd")
        .args([
            "/C",
            "ping",
            "-n",
            "3",
            "127.0.0.1",
            ">NUL",
            "&",
            "del",
            "/F",
            "/Q",
        ])
        .arg(&exe)
        .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
        .spawn();
}
