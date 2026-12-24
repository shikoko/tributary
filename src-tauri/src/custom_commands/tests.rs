use super::programs::windows_subsystem;
use super::*;

/// An empty folder of its own for a test, removed when it's done with.
struct Scratch(PathBuf);

impl Scratch {
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("tributary-cc-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();
        Scratch(path)
    }
    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn finds_a_file_to_open_in_the_repository_at_home_or_where_it_says() {
    let folder = Scratch::new("files");
    let home = Scratch::new("home");
    std::fs::write(folder.path().join("Feast.uproject"), "{}").unwrap();
    std::fs::create_dir(folder.path().join("docs")).unwrap();
    std::fs::write(folder.path().join("docs").join("guide.pdf"), "").unwrap();
    std::fs::write(home.path().join("notes.txt"), "").unwrap();

    // A name alone is in the repository, not on the PATH.
    assert_eq!(
        resolve_file("  Feast.uproject ", folder.path(), Some(home.path())).unwrap(),
        folder.path().join("Feast.uproject")
    );
    assert_eq!(
        resolve_file("docs/guide.pdf", folder.path(), Some(home.path())).unwrap(),
        folder.path().join("docs/guide.pdf")
    );
    assert_eq!(
        resolve_file("./docs/guide.pdf", folder.path(), Some(home.path())).unwrap(),
        folder.path().join("./docs/guide.pdf")
    );
    assert_eq!(
        resolve_file("~/notes.txt", folder.path(), Some(home.path())).unwrap(),
        home.path().join("notes.txt")
    );
    let whole = folder.path().join("Feast.uproject");
    assert_eq!(
        resolve_file(&whole.display().to_string(), Path::new("/elsewhere"), None).unwrap(),
        whole
    );
    // A folder opens too (in the file manager).
    assert_eq!(
        resolve_file("docs", folder.path(), None).unwrap(),
        folder.path().join("docs")
    );
}

#[test]
fn says_why_a_file_cant_be_opened() {
    let folder = Scratch::new("missing");
    let missing = resolve_file("Missing.uproject", folder.path(), None).unwrap_err();
    assert!(
        missing.to_string().contains("Missing.uproject"),
        "{missing}"
    );
    assert!(missing.to_string().contains("isn't there"), "{missing}");
    assert!(resolve_file("   ", folder.path(), None).is_err());
    let homeless = resolve_file("~/notes.txt", folder.path(), None).unwrap_err();
    assert!(homeless.to_string().contains("home folder"), "{homeless}");
    let nowhere = open_file(&folder.path().join("gone"), "Feast.uproject").unwrap_err();
    assert!(
        nowhere.to_string().contains("There's no folder"),
        "{nowhere}"
    );
}

#[test]
fn finds_a_program_in_the_repository_on_the_path_or_at_home() {
    let folder = Path::new("/work/notebook");
    let home = Path::new("/home/maya");
    assert_eq!(
        resolve("./tools/deploy.sh", folder, None, Some(home)).unwrap(),
        folder.join("./tools/deploy.sh")
    );
    assert_eq!(
        resolve("tools/deploy.sh", folder, None, Some(home)).unwrap(),
        folder.join("tools/deploy.sh")
    );
    assert_eq!(
        resolve("  ~/bin/notify  ", folder, None, Some(home)).unwrap(),
        home.join("bin/notify")
    );
    let absolute = if cfg!(windows) {
        "C:\\tools\\deploy.exe"
    } else {
        "/usr/local/bin/deploy"
    };
    assert_eq!(
        resolve(absolute, folder, None, Some(home)).unwrap(),
        PathBuf::from(absolute)
    );
}

#[test]
fn finds_a_name_alone_on_the_path_only() {
    let bin = std::env::temp_dir().join(format!("tributary-cc-path-{}", std::process::id()));
    std::fs::create_dir_all(&bin).unwrap();
    let file = if cfg!(windows) {
        "deploy.cmd"
    } else {
        "deploy"
    };
    std::fs::write(bin.join(file), "").unwrap();
    let path = std::env::join_paths([bin.clone()]).unwrap();
    // A name alone isn't looked for in the repository, only on the PATH.
    let found = resolve("deploy", Path::new("/work/notebook"), Some(&path), None).unwrap();
    assert_eq!(found, bin.join(file));
    let missing = resolve(
        "no-such-tool",
        Path::new("/work/notebook"),
        Some(&path),
        None,
    );
    assert_eq!(
        missing.unwrap_err().to_string(),
        "Couldn't find no-such-tool on this computer."
    );
    let _ = std::fs::remove_dir_all(&bin);
}

#[test]
fn finds_a_windows_program_by_its_extension_not_a_file_without_one() {
    if !cfg!(windows) {
        return;
    }
    let bin = Scratch::new("path-npm");
    // As Node installs it: a shell script, and the program Windows runs.
    std::fs::write(bin.path().join("npm"), "#!/bin/sh").unwrap();
    std::fs::write(bin.path().join("npm.cmd"), "").unwrap();
    let path = std::env::join_paths([bin.path()]).unwrap();
    let found = resolve("npm", Path::new("C:\\work"), Some(&path), None).unwrap();
    assert_eq!(found, bin.path().join("npm.cmd"));
}

#[test]
fn tells_a_program_from_a_file_or_a_folder() {
    let repo = Scratch::new("can-run");
    let program = if cfg!(windows) {
        "build.bat"
    } else {
        "build.sh"
    };
    std::fs::write(repo.path().join(program), "").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(
            repo.path().join(program),
            std::fs::Permissions::from_mode(0o755),
        )
        .unwrap();
    }
    std::fs::write(repo.path().join("Feast.uproject"), "{}").unwrap();
    std::fs::create_dir_all(repo.path().join("Tools")).unwrap();
    let folder = repo.path();
    let whole = |name: &str| folder.join(name).display().to_string();

    assert!(can_run(&whole(program), folder, None, None));
    assert!(can_run(&format!("./{program}"), folder, None, None));
    // A document, by its whole path or in the repository, and a folder: not programs.
    assert!(!can_run(&whole("Feast.uproject"), folder, None, None));
    assert!(!can_run("./Feast.uproject", folder, None, None));
    assert!(!can_run(&whole("Tools"), folder, None, None));
    // What isn't there, or can't be looked for, is left to the run to say.
    assert!(can_run(&whole("gone.exe"), folder, None, None));
    assert!(can_run("no-such-tool", folder, None, None));
    assert!(can_run(
        "./Feast.uproject",
        &folder.join("gone"),
        None,
        None
    ));
    assert!(can_run("   ", folder, None, None));
}

#[cfg(unix)]
#[test]
fn a_file_not_marked_as_a_program_cant_run() {
    let repo = Scratch::new("not-marked");
    std::fs::write(repo.path().join("notes.sh"), "echo hi").unwrap();
    assert!(!can_run("./notes.sh", repo.path(), None, None));
}

#[test]
fn has_nothing_to_run_without_a_program() {
    let error = resolve("   ", Path::new("/work"), None, None).unwrap_err();
    assert_eq!(error.to_string(), "There's no program to run.");
    let error = resolve("~/bin/x", Path::new("/work"), None, None).unwrap_err();
    assert_eq!(
        error.to_string(),
        "There's no home folder to find the program in."
    );
}

#[test]
fn keeps_characters_cut_between_reads_whole() {
    let mut stream = Utf8Stream::default();
    let text = "naïve — 文字\n".as_bytes();
    let mut out = String::new();
    for byte in text {
        out.push_str(&stream.push(&[*byte]));
    }
    out.push_str(&stream.finish());
    assert_eq!(out, "naïve — 文字\n");
}

#[test]
fn shows_bytes_that_arent_utf8_as_a_replacement() {
    let mut stream = Utf8Stream::default();
    assert_eq!(stream.push(b"ok \xff\xfe then"), "ok \u{FFFD}\u{FFFD} then");
    // A character cut off at the very end.
    assert_eq!(stream.push(b" caf\xc3"), " caf");
    assert_eq!(stream.finish(), "\u{FFFD}");
}

#[test]
fn says_there_is_nothing_to_stop() {
    assert!(!stop(u64::MAX));
}

/// The start of a Windows program for `subsystem`, as a linker writes it: a DOS header
/// saying where the PE header is, then the PE header, then the optional header (`magic`
/// 0x10b for 32-bit, 0x20b for 64-bit).
fn windows_program(subsystem: u16, magic: u16) -> Vec<u8> {
    let mut start = vec![0u8; 0x200];
    start[..2].copy_from_slice(b"MZ");
    start[0x3c..0x40].copy_from_slice(&0x80u32.to_le_bytes());
    start[0x80..0x84].copy_from_slice(b"PE\0\0");
    let optional = 0x80 + 4 + 20;
    start[optional..optional + 2].copy_from_slice(&magic.to_le_bytes());
    start[optional + 68..optional + 70].copy_from_slice(&subsystem.to_le_bytes());
    start
}

#[test]
fn reads_what_a_windows_program_is_made_for() {
    assert_eq!(windows_subsystem(&windows_program(2, 0x20b)), Some(2));
    assert_eq!(windows_subsystem(&windows_program(3, 0x20b)), Some(3));
    assert_eq!(windows_subsystem(&windows_program(2, 0x10b)), Some(2));
    // Not a Windows program: a script, a document, too short, or a header that isn't one.
    assert_eq!(windows_subsystem(b"#!/bin/sh\necho hi\n"), None);
    assert_eq!(windows_subsystem(b"{\"FileVersion\": 3}"), None);
    assert_eq!(windows_subsystem(b"MZ"), None);
    assert_eq!(windows_subsystem(&[]), None);
    let mut moved = windows_program(2, 0x20b);
    moved[0x3c..0x40].copy_from_slice(&0x1000u32.to_le_bytes());
    assert_eq!(windows_subsystem(&moved), None);
    let mut unknown = windows_program(2, 0x20b);
    unknown[0x80 + 24..0x80 + 26].copy_from_slice(&0x107u16.to_le_bytes());
    assert_eq!(windows_subsystem(&unknown), None);
}

#[test]
fn tells_a_program_with_a_window_of_its_own() {
    let folder = Scratch::new("apps");
    let write = |name: &str, bytes: &[u8]| {
        let path = folder.path().join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, bytes).unwrap();
        path
    };
    let editor = write("UnrealEditor.exe", &windows_program(2, 0x20b));
    let console = write("UnrealEditor-Cmd.exe", &windows_program(3, 0x20b));
    let script = write("build.sh", b"#!/bin/sh\nexit 0\n");
    let mac = write(
        "Unreal.app/Contents/MacOS/UnrealEditor",
        b"\xcf\xfa\xed\xfe",
    );
    let beside = write("Unreal.app/Contents/Resources/helper", b"\xcf\xfa\xed\xfe");
    assert!(opens_a_window(&editor));
    assert!(!opens_a_window(&console));
    assert!(!opens_a_window(&script));
    assert!(opens_a_window(&mac));
    assert!(!opens_a_window(&beside));
    assert!(!opens_a_window(&folder.path().join("missing.exe")));
    // Found as a command finds its program: here, an absolute path, and one in the repository.
    let typed = editor.to_string_lossy().to_string();
    assert!(is_app(&typed, folder.path(), None, None));
    assert!(!is_app(
        &console.to_string_lossy(),
        folder.path(),
        None,
        None
    ));
    assert!(is_app(
        "./Unreal.app/Contents/MacOS/UnrealEditor",
        folder.path(),
        None,
        None
    ));
    assert!(!is_app(
        "no-such-program-anywhere",
        folder.path(),
        None,
        None
    ));
}

#[test]
fn the_index_isnt_refreshed_while_a_command_runs() {
    let folder = Scratch::new("index");
    let args = ["--version".to_owned()];
    let refreshes = std::cell::RefCell::new(Vec::new());
    let print = |_| {
        let refresh = crate::git::refreshing_index(folder.path());
        refreshes.borrow_mut().push(refresh.is_some());
    };
    let id = 900_629;
    run(id, folder.path(), "git", &args, &print).unwrap();
    assert!(!refreshes.borrow().is_empty(), "git printed nothing");
    assert!(!refreshes.borrow().contains(&true));
    // An app can stay open for hours.
    refreshes.borrow_mut().clear();
    run_app(id, folder.path(), "git", &args, &print).unwrap();
    assert!(refreshes.borrow().contains(&true));
    // It's done.
    assert!(crate::git::refreshing_index(folder.path()).is_some());
}
