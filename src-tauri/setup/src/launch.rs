//! How the setup was started: its command line sorted out, the arguments it passes on to the
//! installer, and which installed Tributary an update is for.

use serde::Serialize;

/// How the setup was started: its command line, sorted out.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Launch {
    /// The updater started it (`/UPDATE`).
    pub(super) update: bool,
    /// Tributary opens again afterwards (`/R`: the person restarted for the update).
    pub(super) restart: bool,
    /// No window (`/S`).
    pub(super) silent: bool,
    /// For everyone on the PC (`/ALLUSERS`).
    pub(super) everyone: bool,
    /// The folder of the Tributary being updated (`/INSTALLED=…`, which Tributary adds).
    pub(super) installed: Option<String>,
    /// What goes on to the installer as it came: `/UPDATE`, `/R`, `/ARGS …`, `/NS`, `/D=…`.
    pub(super) pass_on: Vec<String>,
    /// The uninstall window, for the Tributary in this folder (`/UNINSTALL=…`).
    pub(super) uninstall: Option<String>,
}

pub(super) fn parse(args: impl IntoIterator<Item = String>) -> Launch {
    let mut launch = Launch::default();
    for arg in args {
        let upper = arg.to_ascii_uppercase();
        match upper.as_str() {
            // Passive or silent, the installer runs silently: the setup shows its own window.
            "/P" => continue,
            "/S" => {
                launch.silent = true;
                continue;
            }
            "/ALLUSERS" => {
                launch.everyone = true;
                continue;
            }
            "/UPDATE" => launch.update = true,
            "/R" => launch.restart = true,
            _ => {}
        }
        if upper.starts_with("/INSTALLED=") {
            launch.installed = Some(arg["/INSTALLED=".len()..].trim_matches('"').to_string());
            continue;
        }
        if upper.starts_with("/UNINSTALL=") {
            launch.uninstall = Some(arg["/UNINSTALL=".len()..].trim_matches('"').to_string());
            continue;
        }
        launch.pass_on.push(arg);
    }
    launch
}

/// The installer's arguments: silently, then what came for it, with `/D=` last (NSIS reads
/// it only there).
pub(super) fn installer_args(pass_on: &[String]) -> Vec<String> {
    let (folder, others): (Vec<&String>, Vec<&String>) = pass_on
        .iter()
        .partition(|arg| arg.to_ascii_uppercase().starts_with("/D="));
    std::iter::once("/S".to_string())
        .chain(others.into_iter().cloned())
        .chain(folder.into_iter().last().cloned())
        .collect()
}

/// The installer's arguments for an update: what came for it, and the folder of the Tributary
/// being updated, unless a folder came. Without one, the installer would look for its folder
/// under the publisher's name in the registry (`Software\<publisher>\Tributary`), which isn't
/// there when the publisher's name changes (it was `github` until 0.19), and install into the
/// default folder instead of where Tributary is.
pub(super) fn update_args(pass_on: &[String], installed: Option<&Installed>) -> Vec<String> {
    let mut args = pass_on.to_vec();
    if let Some(install) = installed
        && !args
            .iter()
            .any(|arg| arg.to_ascii_uppercase().starts_with("/D="))
    {
        args.push(format!("/D={}", install.folder));
    }
    installer_args(&args)
}

/// A Tributary that's installed, and for whom.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Installed {
    pub(super) folder: String,
    pub(super) version: Option<String>,
    pub(super) everyone: bool,
}

/// Same folder, written either way.
pub(super) fn same_folder(a: &str, b: &str) -> bool {
    let clean = |path: &str| path.trim().trim_end_matches(['\\', '/']).to_lowercase();
    clean(a) == clean(b)
}

/// Which installed Tributary an update is for: the one in the folder Tributary gave, or the
/// one installed just for you, or the one for everyone.
pub(super) fn target(installs: &[Installed], folder: Option<&str>) -> Option<Installed> {
    folder
        .and_then(|folder| {
            installs
                .iter()
                .find(|install| same_folder(&install.folder, folder))
        })
        .or_else(|| installs.first())
        .cloned()
}
