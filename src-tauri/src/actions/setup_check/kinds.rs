//! What kind of project a repository is (its engine), and what that says about its files:
//! the folders the engine generates, and the kinds that belong in Git LFS (see `setup_check`).

use std::collections::{BTreeSet, HashMap};

use super::Engine;

/// Where the engine's project is: the folder of an Unreal `.uproject`, or of a Unity
/// project (`Assets` beside `ProjectSettings`), at the top or one folder down.
pub fn find_project(files: &[&str]) -> Option<(Engine, String)> {
    let folder = |path: &str| {
        path.rsplit_once('/')
            .map_or(String::new(), |(dir, _)| dir.to_owned())
    };
    let depth = |path: &str| path.matches('/').count();
    if let Some(project) = files
        .iter()
        .filter(|path| path.ends_with(".uproject") && depth(path) <= 1)
        .min_by_key(|path| depth(path))
    {
        return Some((Engine::Unreal, folder(project)));
    }
    files
        .iter()
        .filter(|path| path.ends_with("ProjectSettings/ProjectVersion.txt") && depth(path) <= 2)
        .min_by_key(|path| depth(path))
        .map(|path| {
            // The folder ProjectSettings is in.
            let settings = folder(path);
            (Engine::Unity, folder(&settings))
        })
}

/// The folders the engine makes on each computer, which don't belong in the repository.
pub fn generated_folders(engine: Engine) -> &'static [&'static str] {
    match engine {
        Engine::Unreal => &[
            "Binaries",
            "DerivedDataCache",
            "Intermediate",
            "Saved",
            ".vs",
        ],
        Engine::Unity => &[
            "Library",
            "Temp",
            "Obj",
            "Logs",
            "UserSettings",
            "MemoryCaptures",
            "Build",
            "Builds",
        ],
    }
}

/// The kinds of file Git LFS should store, for the engine.
pub(super) fn lfs_kinds(engine: Option<Engine>) -> Vec<&'static str> {
    let mut kinds = vec![
        "png", "jpg", "jpeg", "tga", "psd", "exr", "hdr", "tif", "tiff", "dds", "fbx", "obj",
        "blend", "abc", "ma", "mb", "max", "wav", "mp3", "ogg", "flac", "mp4", "mov", "ttf", "otf",
        "zip",
    ];
    match engine {
        Some(Engine::Unreal) => kinds.extend(["uasset", "umap", "ubulk", "uexp", "upk"]),
        Some(Engine::Unity) => kinds.extend(["cubemap", "unitypackage", "bank"]),
        None => {}
    }
    kinds
}

/// The kinds of file that can't be merged and should be lockable, so two people don't
/// change one at once.
pub(super) fn lockable_kinds(engine: Option<Engine>) -> Vec<&'static str> {
    let mut kinds = vec!["psd", "blend", "fbx", "ma", "mb", "max"];
    if engine == Some(Engine::Unreal) {
        kinds.extend(["uasset", "umap"]);
    }
    kinds
}

/// The extension of `path`, lower-case.
pub(super) fn extension(path: &str) -> Option<String> {
    let name = path.rsplit('/').next()?;
    let (stem, extension) = name.rsplit_once('.')?;
    (!stem.is_empty()).then(|| extension.to_ascii_lowercase())
}

/// Names that differ only in capitals: one file or folder on Windows and macOS.
pub fn case_clashes(files: &[&str]) -> Vec<String> {
    let mut names: HashMap<String, BTreeSet<String>> = HashMap::new();
    for path in files {
        let mut prefix = String::new();
        for part in path.split('/') {
            if !prefix.is_empty() {
                prefix.push('/');
            }
            prefix.push_str(part);
            names
                .entry(prefix.to_lowercase())
                .or_default()
                .insert(prefix.clone());
        }
    }
    let mut clashes: Vec<String> = names
        .into_values()
        .filter(|spellings| spellings.len() > 1)
        .map(|spellings| spellings.into_iter().collect::<Vec<_>>().join(" and "))
        .collect();
    clashes.sort();
    clashes
}
