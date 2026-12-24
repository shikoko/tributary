//! New versions of Tributary, from the project's GitHub releases.
//!
//! The release workflow attaches a `latest.json` to each release, listing the signed
//! installers. It's read from the latest release's public download address (the updater's
//! endpoint in tauri.conf.json), so no GitHub account or token is involved. Updates are
//! verified against the public key in tauri.conf.json.
//!
//! An update is downloaded as soon as it's found, and installed only when the person
//! restarts Tributary for it (once no git command is running, so none is cut off), or
//! else when they quit.
//!
//! People who get beta versions read a beta channel's `latest.json` instead: a file on the
//! repository's `updates` branch, which each merge into develop points at its new beta, and
//! the release of a new version at that version, so it always offers the newest of either
//! (`.github/scripts/beta-channel.sh`). It's a file on a branch because it changes, which a
//! published release's files can't once releases are immutable; what it offers is checked
//! against the same key. There are two, as a beta comes out for Windows and Linux without
//! waiting for the Mac's build: one offers the newest beta for Windows and Linux, the other
//! the newest that's there for every system, which Macs read. Before there's a beta channel,
//! the stable one is read instead. Turning betas off never goes back: an update is only ever
//! newer than the version running.
//!
//! The portable version for Windows only says there's a newer one, and where to download it
//! (`updates/portable.rs`).

pub(crate) mod portable;

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};
use ts_rs::TS;

use crate::error::{Error, Result};

/// The beta channel for every system: the newest version, beta or not, that's there for all of
/// them. Macs read it, and so do the copies on Windows and Linux from before they had a channel
/// of their own. (Until 0.17.0, it was the release tagged `beta`'s.)
const BETA: &str = "https://raw.githubusercontent.com/shikoko/tributary/updates/beta/latest.json";
/// The beta channel for Windows and Linux: the newest version for them, which may have no Mac
/// app yet.
const BETA_WINDOWS_LINUX: &str =
    "https://raw.githubusercontent.com/shikoko/tributary/updates/beta/windows-linux.json";
/// The newest release's (as in tauri.conf.json).
const STABLE: &str = "https://github.com/shikoko/tributary/releases/latest/download/latest.json";

/// Where to look for a newer version (on a Mac, if `mac`): for betas, the system's beta
/// channel, then the ones after it if there's no such channel (the updater reads the first
/// that answers). None: the stable one in tauri.conf.json.
fn endpoints(beta: bool, mac: bool) -> Option<Vec<tauri::Url>> {
    let channels: &[&str] = if mac {
        &[BETA, STABLE]
    } else {
        &[BETA_WINDOWS_LINUX, BETA, STABLE]
    };
    beta.then(|| {
        channels
            .iter()
            .filter_map(|url| tauri::Url::parse(url).ok())
            .collect()
    })
}

/// Whether this copy looks for new versions: on Linux, only an AppImage (which sets `APPIMAGE`
/// to its own path) does, as no other could install one.
fn looks_for_updates() -> bool {
    !cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_some()
}

/// How this copy of Tributary gets new versions, for About Tributary to say.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum UpdatedBy {
    /// Tributary itself, which looks for them: the Mac app, the Windows setup and the AppImage
    /// install them too, and the portable version says where to download them.
    Itself,
    /// dnf, from Tributary's COPR repository: installed from the .rpm, on a system with dnf,
    /// with the repository on.
    Dnf,
    /// The same, but the repository isn't on, so dnf has nowhere to find new versions.
    DnfWithoutRepository,
    /// Nothing: a copy built from source, a Flatpak installed from a file, or a package on a
    /// system without dnf. New versions are on the releases page.
    Nothing,
}

/// Where dnf's repositories are listed, one or more to a `.repo` file.
const REPOSITORIES: &str = "/etc/yum.repos.d";

/// How this copy gets new versions: see [`UpdatedBy`].
pub fn updated_by() -> UpdatedBy {
    if looks_for_updates() {
        return UpdatedBy::Itself;
    }
    // The Flatpak is made from the .deb, and Flathub would update it, not dnf.
    let rpm = !crate::host::in_flatpak()
        && tauri::utils::platform::bundle_type() == Some(tauri::utils::config::BundleType::Rpm);
    if !rpm || !std::path::Path::new("/usr/bin/dnf").exists() {
        return UpdatedBy::Nothing;
    }
    let repositories = std::fs::read_dir(REPOSITORIES)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension == "repo")
        })
        .filter_map(|path| std::fs::read_to_string(path).ok());
    if copr_repository_on(repositories) {
        UpdatedBy::Dnf
    } else {
        UpdatedBy::DnfWithoutRepository
    }
}

/// The address of Tributary's COPR repository, in a repository's `baseurl`
/// (`dnf copr enable shikoko/tributary` writes `…/results/shikoko/tributary/fedora-…/`).
const COPR: &str = "copr.fedorainfracloud.org/results/shikoko/tributary/";

/// Whether any of these `.repo` files lists Tributary's COPR repository, turned on. dnf reads
/// a repository as on unless its `enabled` says otherwise (`dnf copr disable` sets it to 0).
fn copr_repository_on(files: impl IntoIterator<Item = String>) -> bool {
    files.into_iter().any(|file| {
        // Each [section] is a repository: whether it's Tributary's, and whether it's on.
        let mut sections = vec![(false, true)];
        for line in file.lines().map(str::trim) {
            if line.starts_with('[') {
                sections.push((false, true));
            } else if let Some((key, value)) = line.split_once('=')
                && let Some((ours, on)) = sections.last_mut()
            {
                match key.trim() {
                    "baseurl" | "metalink" | "mirrorlist" if value.contains(COPR) => *ours = true,
                    "enabled" => {
                        *on = matches!(
                            value.trim().to_ascii_lowercase().as_str(),
                            "1" | "true" | "yes" | "on"
                        )
                    }
                    _ => {}
                }
            }
        }
        sections.into_iter().any(|(ours, on)| ours && on)
    })
}

/// A newer version, to install or (for the portable version) to download.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    /// The version running now.
    pub current: String,
    /// The release notes.
    pub notes: Option<String>,
    /// When it was released, like "2026-11-07T12:00:00Z".
    pub date: Option<String>,
    /// Downloaded (and its signature checked), ready to install.
    pub ready: bool,
    /// Where its .zip is, when this copy is the portable version: Tributary can't install it.
    pub portable: Option<String>,
}

/// How far the download has got, sent as `update-progress` events.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
}

/// The update found by the last check, and its installer once downloaded.
#[derive(Default)]
pub struct Pending(Mutex<Found>);

#[derive(Default)]
pub struct Found {
    update: Option<Update>,
    installer: Option<Vec<u8>>,
    /// Being installed (a restart, or quitting): not to be installed twice.
    installing: bool,
}

/// Set to stop waiting to restart.
static STOP_WAITING: AtomicBool = AtomicBool::new(false);

fn found<R: Runtime>(app: &AppHandle<R>) -> std::sync::MutexGuard<'_, Found> {
    app.state::<Pending>()
        .inner()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// Look for a newer version (a beta too, if `beta`). Remembers it for [`download`]; one
/// already downloaded stays ready if it's still the newest. The portable version is told where
/// it is instead, and there's nothing to download here.
pub async fn check<R: Runtime>(
    app: &AppHandle<R>,
    beta: bool,
) -> Result<Option<UpdateInfo>, Error> {
    // On Linux an update replaces the AppImage it runs from: a copy built from source, or
    // installed some other way, isn't offered one it couldn't install.
    if !looks_for_updates() {
        return Ok(None);
    }
    let mut builder = app.updater_builder().timeout(Duration::from_secs(30));
    if let Some(urls) = endpoints(beta, cfg!(target_os = "macos")) {
        builder = builder.endpoints(urls).map_err(|e| e.to_string())?;
    }
    // On Windows the update is Tributary's setup, which updates the copy in this folder
    // (just for you, or for everyone on the PC).
    if cfg!(windows)
        && let Some(folder) = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(|folder| folder.display().to_string()))
    {
        builder = builder.installer_arg(format!("\"/INSTALLED={folder}\""));
    }
    let updater = builder.build().map_err(|e| e.to_string())?;
    let update = match updater.check().await {
        Ok(update) => update,
        // No release with a latest.json yet (one built without the signing key has none).
        Err(tauri_plugin_updater::Error::ReleaseNotFound) => None,
        Err(e) => return Err(format!("Couldn't check for updates ({e})").into()),
    };
    let portable = portable::is_portable();
    let mut found = found(app);
    let same = matches!((&found.update, &update), (Some(before), Some(now)) if before.version == now.version);
    if !same {
        found.installer = None;
    }
    let info = update.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        current: update.current_version.clone(),
        notes: update.body.clone().filter(|notes| !notes.trim().is_empty()),
        date: update.date.map(|date| date.to_string()),
        ready: same && found.installer.is_some(),
        portable: portable.then(|| portable::zip(update.download_url.as_str())),
    });
    found.update = update.filter(|_| !portable);
    Ok(info)
}

/// Download the update found by [`check`] and check its signature, without installing it.
pub async fn download<R: Runtime>(app: &AppHandle<R>) -> Result<(), Error> {
    let update = {
        let found = found(app);
        if found.installer.is_some() {
            return Ok(());
        }
        found
            .update
            .clone()
            .ok_or("There's no update to download. Check for updates first.")?
    };
    let mut downloaded = 0u64;
    let progress = app.clone();
    let installer = update
        .download(
            |chunk, total| {
                downloaded += chunk as u64;
                let _ = progress.emit("update-progress", DownloadProgress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|e| format!("Couldn't download the update ({e})"))?;
    let mut found = found(app);
    // Still the update that was asked for (a newer check may have replaced it).
    if found.update.as_ref().map(|now| &now.version) == Some(&update.version) {
        found.installer = Some(installer);
    }
    Ok(())
}

/// Install the downloaded update and restart into it, once no git command is running (so
/// none is cut off). Returns false if [`stop_waiting`] was called first.
pub async fn restart<R: Runtime>(app: &AppHandle<R>) -> Result<bool, Error> {
    STOP_WAITING.store(false, Ordering::SeqCst);
    let idle = tauri::async_runtime::spawn_blocking(|| {
        loop {
            if STOP_WAITING.load(Ordering::SeqCst) {
                return false;
            }
            if !crate::git::working() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    })
    .await
    .map_err(|e| e.to_string())?;
    if !idle {
        return Ok(false);
    }
    let (update, installer) = {
        let mut found = found(app);
        let (Some(update), Some(installer)) = (found.update.clone(), found.installer.clone())
        else {
            return Err("The update isn't downloaded yet.".into());
        };
        found.installing = true;
        (update, installer)
    };
    // On Windows the installer takes over from here (it closes Tributary and opens the new
    // version); elsewhere the app is replaced in place, then started again. Either way the
    // new version opens where the window is now.
    crate::window_place::save(app);
    if let Err(e) = update.install(installer) {
        found(app).installing = false;
        return Err(format!("Couldn't install the update ({e})").into());
    }
    app.restart();
}

/// Stop waiting to restart for an update (it stays ready).
pub fn stop_waiting() {
    STOP_WAITING.store(true, Ordering::SeqCst);
}

/// As Tributary quits: install an update that's downloaded, so the next start is the new
/// version. On Windows the installer opens (without starting Tributary again).
pub fn install_on_quit<R: Runtime>(app: &AppHandle<R>) {
    let (update, installer) = {
        let mut found = found(app);
        if found.installing {
            return;
        }
        let (Some(update), Some(installer)) = (found.update.take(), found.installer.take()) else {
            return;
        };
        found.installing = true;
        (update, installer)
    };
    crate::window_place::save(app);
    let _ = update.restart_after_install(false).install(installer);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn addresses(beta: bool, mac: bool) -> Option<Vec<String>> {
        let urls = endpoints(beta, mac)?;
        Some(urls.iter().map(|url| url.to_string()).collect())
    }

    #[test]
    fn betas_on_a_mac_read_the_channel_that_always_has_the_mac_app() {
        // Never the one for Windows and Linux: a version without a Mac app is an error there.
        assert_eq!(addresses(true, true).unwrap(), [BETA, STABLE]);
    }

    #[test]
    fn betas_on_windows_and_linux_dont_wait_for_the_mac() {
        assert_eq!(
            addresses(true, false).unwrap(),
            [BETA_WINDOWS_LINUX, BETA, STABLE]
        );
    }

    #[test]
    fn without_betas_the_stable_list_in_the_config_is_read() {
        assert_eq!(addresses(false, true), None);
        assert_eq!(addresses(false, false), None);
    }

    #[test]
    fn the_stable_list_is_the_one_in_the_config() {
        let config = include_str!("../tauri.conf.json");
        assert!(config.contains(STABLE));
    }

    /// What `dnf copr enable shikoko/tributary` writes (dnf5, Fedora 43).
    const ENABLED: &str = "\
[copr:copr.fedorainfracloud.org:shikoko:tributary]
name=Copr repo for tributary owned by shikoko
baseurl=https://download.copr.fedorainfracloud.org/results/shikoko/tributary/fedora-$releasever-$basearch/
type=rpm-md
skip_if_unavailable=True
gpgcheck=1
gpgkey=https://download.copr.fedorainfracloud.org/results/shikoko/tributary/pubkey.gpg
repo_gpgcheck=0
enabled=1
enabled_metadata=1
";

    const FEDORA: &str = "\
[fedora]
name=Fedora $releasever - $basearch
metalink=https://mirrors.fedoraproject.org/metalink?repo=fedora-$releasever&arch=$basearch
enabled=1

[fedora-debuginfo]
name=Fedora $releasever - $basearch - Debug
metalink=https://mirrors.fedoraproject.org/metalink?repo=fedora-debug-$releasever&arch=$basearch
enabled=0
";

    fn files(files: &[&str]) -> Vec<String> {
        files.iter().map(|file| file.to_string()).collect()
    }

    #[test]
    fn finds_the_copr_repository_dnf_set_up() {
        assert!(copr_repository_on(files(&[FEDORA, ENABLED])));
    }

    #[test]
    fn a_copr_repository_turned_off_is_not_on() {
        // `dnf copr disable shikoko/tributary`.
        let disabled = ENABLED.replace("enabled=1", "enabled=0");
        assert!(!copr_repository_on(files(&[FEDORA, &disabled])));
        assert!(!copr_repository_on(files(&[
            &ENABLED.replace("enabled=1", "enabled = false")
        ])));
    }

    #[test]
    fn a_repository_is_on_unless_it_says_otherwise() {
        let written = ENABLED.replace("enabled=1\n", "");
        assert!(copr_repository_on(files(&[&written])));
        assert!(copr_repository_on(files(&[
            &ENABLED.replace("enabled=1", "enabled = True")
        ])));
    }

    #[test]
    fn only_tributarys_copr_repository_counts() {
        assert!(!copr_repository_on(files(&[FEDORA])));
        assert!(!copr_repository_on(files(&[
            &ENABLED.replace("shikoko/tributary", "someone/else")
        ])));
        assert!(!copr_repository_on(Vec::<String>::new()));
    }

    #[test]
    fn each_repository_in_a_file_is_on_or_off_by_itself() {
        // Tributary's turned off, after another that's on, in the same file.
        let together = format!("{FEDORA}\n{}", ENABLED.replace("enabled=1", "enabled=0"));
        assert!(!copr_repository_on(files(&[&together])));
        let together = format!("{}\n{FEDORA}", ENABLED);
        assert!(copr_repository_on(files(&[&together])));
    }

    #[test]
    fn this_copy_is_updated_by_itself_or_not_at_all() {
        // Tests run on Linux unpacked (no AppImage, no rpm), or on macOS and Windows.
        let by = updated_by();
        if cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_none() {
            assert_eq!(by, UpdatedBy::Nothing);
        } else {
            assert_eq!(by, UpdatedBy::Itself);
        }
    }
}
