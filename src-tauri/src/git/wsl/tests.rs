use super::*;

fn debian() -> Distro {
    Distro {
        name: "Debian".into(),
        version: "2.47.3".into(),
        mounts: "/mnt/".into(),
    }
}

fn at(distro: &str, share: &str, path: &str) -> Option<Location> {
    Some(Location {
        distro: distro.into(),
        share: share.into(),
        path: path.into(),
    })
}

#[test]
fn finds_folders_inside_wsl_however_windows_writes_them() {
    let home = "/home/sam/notebook";
    assert_eq!(
        locate(r"\\wsl.localhost\Debian\home\sam\notebook"),
        at("Debian", r"\\wsl.localhost\Debian", home)
    );
    assert_eq!(
        locate(r"\\wsl$\Debian\home\sam\notebook\"),
        at("Debian", r"\\wsl$\Debian", home)
    );
    assert_eq!(
        locate(r"\\?\UNC\wsl.localhost\Ubuntu-24.04\home\sam\notebook"),
        at("Ubuntu-24.04", r"\\?\UNC\wsl.localhost\Ubuntu-24.04", home)
    );
    assert_eq!(
        locate("//WSL.LOCALHOST/Debian/home/sam/notebook"),
        at("Debian", r"\\WSL.LOCALHOST\Debian", home)
    );
    assert_eq!(
        locate(r"\\wsl.localhost\Debian"),
        at("Debian", r"\\wsl.localhost\Debian", "/")
    );
}

#[test]
fn opens_where_a_link_leads_as_if_chosen_there() {
    let opened = |target: &str| as_opened(target);
    assert_eq!(
        opened(r"\\?\UNC\wsl.localhost\Debian\home\sam\notebook"),
        Some(PathBuf::from(r"\\wsl.localhost\Debian\home\sam\notebook"))
    );
    assert_eq!(
        opened(r"\\?\UNC\wsl$\Ubuntu-24.04\home\sam\my app\"),
        Some(PathBuf::from(r"\\wsl$\Ubuntu-24.04\home\sam\my app"))
    );
    assert_eq!(
        opened(r"\\wsl$\Debian\srv"),
        Some(PathBuf::from(r"\\wsl$\Debian\srv"))
    );
    assert_eq!(opened(r"\\?\C:\sources\notebook"), None);
    assert_eq!(opened(r"\\?\UNC\fileserver\projects\notebook"), None);
    // Anything else is opened as it's written.
    assert_eq!(through_link(&std::env::temp_dir()), None);
    assert_eq!(
        through_link(Path::new(r"\\wsl.localhost\Debian\home\sam")),
        None
    );
}

#[test]
fn leaves_other_folders_alone() {
    for path in [
        r"C:\Users\sam\notebook",
        r"\\?\C:\Users\sam\notebook",
        r"\\fileserver\projects\notebook",
        r"\\wsl.localhost\",
        r"\\wsl.localhost",
        "/home/sam/notebook",
        "notebook",
    ] {
        assert_eq!(locate(path), None, "{path}");
    }
}

#[test]
fn gives_git_linux_paths() {
    let debian = debian();
    let linux = |path: &str| debian.linux_path(Path::new(path));
    assert_eq!(
        linux(r"\\wsl.localhost\Debian\home\sam\notebook\.git\index"),
        Some("/home/sam/notebook/.git/index".into())
    );
    assert_eq!(
        linux(r"\\wsl$\debian\tmp"),
        Some("/tmp".into()),
        "the same distribution, written in lower case"
    );
    assert_eq!(
        linux(r"C:\Users\sam\AppData\Local\Temp\tributary-lines-1.patch"),
        Some("/mnt/c/Users/sam/AppData/Local/Temp/tributary-lines-1.patch".into())
    );
    assert_eq!(
        linux(r"\\?\D:\work\fix.patch"),
        Some("/mnt/d/work/fix.patch".into())
    );
    assert_eq!(linux("E:/"), Some("/mnt/e".into()));
    assert_eq!(
        linux(r"\\wsl.localhost\Ubuntu\home\sam"),
        None,
        "another distribution"
    );
    assert_eq!(linux(r"\\fileserver\projects"), None);
    assert_eq!(linux("notes.txt"), None);
}

#[test]
fn follows_where_the_distribution_mounts_the_drives() {
    let distro = understand("Debian", "git version 2.47.3\n/c/\n").unwrap();
    assert_eq!(
        distro.linux_path(Path::new(r"C:\Users\sam")),
        Some("/c/Users/sam".into())
    );
    assert_eq!(
        distro.windows_path(r"\\wsl.localhost\Debian", "/c/Users/sam"),
        PathBuf::from(r"C:\Users\sam")
    );
}

#[test]
fn reaches_what_git_printed_from_windows() {
    let debian = debian();
    let share = r"\\wsl.localhost\Debian";
    assert_eq!(
        debian.windows_path(share, "/home/sam/notebook/.git"),
        PathBuf::from(r"\\wsl.localhost\Debian\home\sam\notebook\.git")
    );
    assert_eq!(
        debian.windows_path(share, "/mnt/c/Users/sam/template.txt"),
        PathBuf::from(r"C:\Users\sam\template.txt")
    );
    assert_eq!(
        debian.windows_path(share, "/mnt/wsl/shared"),
        PathBuf::from(r"\\wsl.localhost\Debian\mnt\wsl\shared"),
        "not a drive"
    );
    assert_eq!(debian.windows_path(share, ".git"), PathBuf::from(".git"));
}

#[test]
fn understands_what_the_distribution_says() {
    let distro = understand("Debian", "git version 2.47.3\n/mnt/c/\n").unwrap();
    assert_eq!(distro.version, "2.47.3");
    assert_eq!(distro.mounts, "/mnt/");
    let distro = understand("Debian", "git version 2.39.5 (Apple Git-154)\n").unwrap();
    assert_eq!(distro.version, "2.39.5");
    assert_eq!(
        distro.mounts, "/mnt/",
        "the usual place when it doesn't say"
    );
    assert!(understand("Alpine", "").is_none(), "no git");
    assert!(understand("Alpine", "sh: git: not found\n").is_none());
}

#[test]
fn runs_git_in_the_distribution_with_its_environment() {
    let mut git = Command::new("git");
    git.args([
        "-C",
        "/home/sam/notebook",
        "commit",
        "--message",
        "Fix \"it\"",
    ])
    .env("GIT_TERMINAL_PROMPT", "0")
    .env("LANGUAGE", "en")
    .env("PATH", r"C:\Program Files\Git\cmd")
    .env_remove("GIT_INDEX_FILE");
    let wsl = debian().wrap(&git);
    assert_eq!(wsl.get_program(), "wsl.exe");
    let args: Vec<_> = wsl
        .get_args()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();
    assert_eq!(
        args,
        [
            "--distribution",
            "Debian",
            "--exec",
            "git",
            "-C",
            "/home/sam/notebook",
            "commit",
            "--message",
            "Fix \"it\""
        ]
    );
    let env = |name: &str| {
        wsl.get_envs()
            .find(|(set, _)| *set == name)
            .map(|(_, value)| value.map(|v| v.to_string_lossy().into_owned()))
    };
    assert_eq!(env("GIT_TERMINAL_PROMPT"), Some(Some("0".into())));
    assert_eq!(env("GIT_INDEX_FILE"), Some(None));
    let passed = env("WSLENV").flatten().unwrap();
    let mut names: Vec<&str> = passed.split(':').collect();
    names.sort_unstable();
    assert!(
        names.ends_with(&["GIT_TERMINAL_PROMPT", "LANGUAGE"]),
        "{passed}"
    );
    assert!(
        !names.contains(&"PATH"),
        "Windows' PATH stays out: {passed}"
    );
}

#[test]
fn starts_in_the_folder_given_as_the_distribution_sees_it() {
    let mut git = Command::new("git");
    git.args(["diff", "--no-index", "--", "a", "b"])
        .current_dir(r"C:\Users\sam\AppData\Local\Temp\tributary-diff-1");
    let args: Vec<_> = debian()
        .wrap(&git)
        .get_args()
        .map(|arg| arg.to_string_lossy().into_owned())
        .take(5)
        .collect();
    assert_eq!(
        args,
        [
            "--distribution",
            "Debian",
            "--cd",
            "/mnt/c/Users/sam/AppData/Local/Temp/tributary-diff-1",
            "--exec"
        ]
    );
}
