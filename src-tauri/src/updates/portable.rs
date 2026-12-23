//! The portable version for Windows: the same program in a .zip, to unpack and run from any
//! folder, without the setup. An update is the setup, which only updates what it installed, so
//! the portable version says when there's a newer one and where its .zip is.

use std::path::Path;

/// Every release's page, for a new version whose .zip can't be told from its setup.
const RELEASES: &str = "https://github.com/shikoko/tributary/releases";

/// What Tributary's installers put beside the program they install, to uninstall it.
const UNINSTALLER: &str = "uninstall.exe";

/// Whether this copy is the portable version: on Windows, any copy that wasn't installed.
pub fn is_portable() -> bool {
    cfg!(windows) && std::env::current_exe().is_ok_and(|program| !installed(&program))
}

/// Whether `program` was put where it is by an installer.
fn installed(program: &Path) -> bool {
    program
        .parent()
        .is_some_and(|folder| folder.join(UNINSTALLER).is_file())
}

/// Where a new version's portable .zip is, from where its setup is: beside it in the release,
/// for the same processor (the Build workflow names them).
pub fn zip(setup: &str) -> String {
    match setup.strip_suffix("-setup.exe") {
        Some(start) => format!("{start}-portable.zip"),
        None => RELEASES.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A new folder with these files in it, which its name says.
    fn folder(name: &str, files: &[&str]) -> std::path::PathBuf {
        let folder =
            std::env::temp_dir().join(format!("tributary-portable-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        for file in files {
            std::fs::write(folder.join(file), "").unwrap();
        }
        folder
    }

    #[test]
    fn a_copy_with_an_uninstaller_beside_it_was_installed() {
        let files = ["tributary.exe", "LICENSE", "THIRD_PARTY_NOTICES.txt"];
        // As the .zip is unpacked, in a folder with any name.
        let unpacked = folder("My programs", &files);
        assert!(!installed(&unpacked.join("tributary.exe")));
        // As it's installed.
        std::fs::write(unpacked.join(UNINSTALLER), "").unwrap();
        assert!(installed(&unpacked.join("tributary.exe")));
        std::fs::remove_dir_all(unpacked).unwrap();
    }

    #[test]
    fn a_folder_named_like_the_uninstaller_isnt_one() {
        let unpacked = folder("folder", &["tributary.exe"]);
        std::fs::create_dir_all(unpacked.join(UNINSTALLER)).unwrap();
        assert!(!installed(&unpacked.join("tributary.exe")));
        std::fs::remove_dir_all(unpacked).unwrap();
    }

    #[test]
    fn the_uninstaller_is_the_one_the_installers_make() {
        // The uninstall entry they write runs it by this name.
        let hooks = include_str!("../../windows/hooks.nsh");
        assert!(hooks.contains(&format!("$INSTDIR\\{UNINSTALLER}")));
    }

    #[test]
    fn only_windows_has_a_portable_version() {
        // The tests' own program has no uninstaller beside it.
        assert_eq!(is_portable(), cfg!(windows));
    }

    #[test]
    fn the_zip_is_beside_the_setup_for_the_same_processor() {
        let release = "https://github.com/shikoko/tributary/releases/download/v0.28.0";
        for arch in ["x64", "arm64"] {
            assert_eq!(
                zip(&format!("{release}/Tributary_0.28.0_{arch}-setup.exe")),
                format!("{release}/Tributary_0.28.0_{arch}-portable.zip")
            );
        }
        // A beta's.
        assert_eq!(
            zip(
                "https://github.com/shikoko/tributary/releases/download/v0.28.0-beta.3/Tributary_0.28.0-beta.3_x64-setup.exe"
            ),
            "https://github.com/shikoko/tributary/releases/download/v0.28.0-beta.3/Tributary_0.28.0-beta.3_x64-portable.zip"
        );
    }

    #[test]
    fn anything_else_leads_to_the_releases() {
        assert_eq!(zip("https://example.com/Tributary.msi"), RELEASES);
        assert_eq!(zip(""), RELEASES);
    }
}
