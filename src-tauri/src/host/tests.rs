use super::*;

/// What the 0.15.0 AppImage's launcher and its GTK hook set, mounted at `/tmp/.mount_tribu`.
fn appimage_environment() -> Vec<(OsString, OsString)> {
    let d = "/tmp/.mount_tribu";
    [
        ("APPDIR", d.to_owned()),
        ("APPIMAGE", "/home/rosa/Tributary.AppImage".to_owned()),
        ("ARGV0", "./Tributary.AppImage".to_owned()),
        ("OWD", "/home/rosa".to_owned()),
        (
            "PATH",
            format!("{d}/usr/bin/:{d}/usr/sbin/:{d}/bin/:/usr/local/bin:/usr/bin"),
        ),
        (
            "LD_LIBRARY_PATH",
            format!("{d}/usr/lib/:{d}/usr/lib/x86_64-linux-gnu/:{d}/lib/:"),
        ),
        ("PYTHONHOME", format!("{d}/usr/")),
        (
            "PYTHONPATH",
            format!("{d}/usr/share/pyshared/:/home/rosa/lib"),
        ),
        ("PYTHONDONTWRITEBYTECODE", "1".to_owned()),
        (
            "XDG_DATA_DIRS",
            format!("{d}/usr/share:/usr/share:/usr/local/share"),
        ),
        (
            "GDK_PIXBUF_MODULE_FILE",
            format!("{d}//usr/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache"),
        ),
        ("GTK_THEME", "Adwaita:dark".to_owned()),
        ("HOME", "/home/rosa".to_owned()),
        ("SSH_AUTH_SOCK", "/run/user/1000/ssh-agent".to_owned()),
        // Another AppImage's folder that only starts the same.
        (
            "EDITOR_HOME",
            "/tmp/.mount_tributary-other/share".to_owned(),
        ),
    ]
    .into_iter()
    .map(|(name, value)| (OsString::from(name), OsString::from(value)))
    .collect()
}

#[test]
fn gives_programs_the_computer_s_environment_not_the_appimage_s() {
    let changes = appimage_changes(appimage_environment(), "/tmp/.mount_tribu");
    let change = |name: &str| {
        changes
            .iter()
            .find(|(changed, _)| changed == name)
            .map(|(_, value)| value.clone())
    };
    let kept = |value: &str| Some(Some(OsString::from(value)));
    // The AppImage's folders go; the computer's stay, in their order.
    assert_eq!(change("PATH"), kept("/usr/local/bin:/usr/bin"));
    assert_eq!(change("XDG_DATA_DIRS"), kept("/usr/share:/usr/local/share"));
    assert_eq!(change("PYTHONPATH"), kept("/home/rosa/lib"));
    // Nothing of the computer's in them: gone.
    for name in ["LD_LIBRARY_PATH", "PYTHONHOME", "GDK_PIXBUF_MODULE_FILE"] {
        assert_eq!(change(name), Some(None), "{name}");
    }
    // Set by the launcher for Tributary alone.
    for name in [
        "APPDIR",
        "APPIMAGE",
        "ARGV0",
        "OWD",
        "GTK_THEME",
        "PYTHONDONTWRITEBYTECODE",
    ] {
        assert_eq!(change(name), Some(None), "{name}");
    }
    // The rest as they are.
    for name in ["HOME", "SSH_AUTH_SOCK", "EDITOR_HOME"] {
        assert_eq!(change(name), None, "{name}");
    }
}

#[test]
fn changes_nothing_but_the_markers_without_appimage_folders() {
    let vars = [("PATH", "/usr/bin"), ("HOME", "/home/rosa")]
        .into_iter()
        .map(|(name, value)| (OsString::from(name), OsString::from(value)));
    assert!(appimage_changes(vars, "/tmp/.mount_tribu").is_empty());
}

#[test]
fn reads_the_path_a_shell_printed_among_other_things() {
    let printed = format!(
        "Last login: Mon\n+ echo {MARK}; /usr/bin/printenv PATH; echo {MARK}\n{MARK}\n/opt/homebrew/bin:/etc/profiles/per-user/maya/bin:/usr/bin\n{MARK}\nbye\n"
    );
    assert_eq!(
        path_in(&printed),
        [
            "/opt/homebrew/bin",
            "/etc/profiles/per-user/maya/bin",
            "/usr/bin"
        ]
        .map(PathBuf::from)
    );
    assert!(path_in("/usr/bin").is_empty(), "a PATH outside the marks");
    assert!(path_in(&format!("{MARK}\n/usr/bin")).is_empty(), "cut off");
}

#[test]
fn asks_a_shell_for_its_path() {
    // sh is everywhere tests run but Windows; its PATH has at least /bin or /usr/bin.
    if cfg!(windows) {
        return;
    }
    let path = shell_path(Path::new("/bin/sh"));
    assert!(
        path.iter()
            .any(|folder| folder == Path::new("/usr/bin") || folder == Path::new("/bin")),
        "{path:?}"
    );
    assert!(shell_path(Path::new("/no/such/shell")).is_empty());
}

#[test]
fn looks_where_nix_homebrew_and_macports_put_programs() {
    let folders = usual_folders(Some(Path::new("/Users/maya")), Some("maya"));
    for folder in [
        "/Users/maya/.nix-profile/bin",
        "/etc/profiles/per-user/maya/bin",
        "/run/current-system/sw/bin",
        "/nix/var/nix/profiles/default/bin",
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/opt/local/bin",
    ] {
        assert!(
            folders.contains(&PathBuf::from(folder)),
            "{folder} isn't looked in"
        );
    }
}

#[test]
fn keeps_each_folder_once_in_the_order_first_seen() {
    let merged = merge(
        [
            "/opt/homebrew/bin",
            "/usr/bin",
            "",
            "/opt/homebrew/bin",
            "/bin",
            "/usr/bin",
        ]
        .map(PathBuf::from)
        .into_iter(),
    );
    assert_eq!(
        merged,
        ["/opt/homebrew/bin", "/usr/bin", "/bin"].map(PathBuf::from)
    );
}

#[test]
fn runs_the_computers_program_in_the_same_folder_with_its_environment() {
    let mut command = program("/run/host/usr/bin/code");
    command
        .arg("/home/maya/notebook")
        .current_dir("/home/maya/notebook")
        .env("GIT_DIR", "/home/maya/notebook/.git")
        .env_remove("GIT_INDEX_FILE");
    let host = wrap(&command);
    assert_eq!(host.get_program(), "flatpak-spawn");
    let args: Vec<_> = host
        .get_args()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();
    assert_eq!(
        args,
        [
            "--host",
            "--watch-bus",
            "--directory=/home/maya/notebook",
            "--env=GIT_DIR=/home/maya/notebook/.git",
            "--unset-env=GIT_INDEX_FILE",
            "/usr/bin/code",
            "/home/maya/notebook",
        ]
    );
}

#[test]
fn leaves_programs_elsewhere_as_they_are() {
    assert_eq!(
        outside(Path::new("/home/maya/.local/bin/zed")),
        PathBuf::from("/home/maya/.local/bin/zed")
    );
    assert_eq!(
        outside(Path::new("/run/host/bin/kitty")),
        PathBuf::from("/bin/kitty")
    );
}

/// Every program Tributary starts goes through [`program`], so none of them flashes a
/// console window on Windows or gets an AppImage's environment: `Command::new` appears
/// only there, outside tests.
#[test]
fn every_program_starts_through_program() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut found = Vec::new();
    let mut folders = vec![src.clone()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                folders.push(path);
                continue;
            }
            // A module's tests, at its end or in a tests.rs of their own, start programs as
            // they need to.
            if path.extension() != Some(OsStr::new("rs"))
                || path.file_name() == Some(OsStr::new("tests.rs"))
            {
                continue;
            }
            let text = std::fs::read_to_string(&path)
                .unwrap()
                .replace("\r\n", "\n");
            let code = text.split("\n#[cfg(test)]\nmod tests").next().unwrap();
            for (index, line) in code.lines().enumerate() {
                if line.contains("Command::new(") && !line.trim_start().starts_with("//") {
                    let file = path.strip_prefix(&src).unwrap().display().to_string();
                    found.push(format!("{}:{}", file.replace('\\', "/"), index + 1));
                }
            }
        }
    }
    assert_eq!(
        found.len(),
        1,
        "programs started without host::program: {found:?}"
    );
    assert!(found[0].starts_with("host.rs:"), "{found:?}");
}
