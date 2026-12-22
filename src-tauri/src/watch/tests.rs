use notify::event::{AccessKind, CreateKind, DataChange, RenameMode};

use super::*;

/// A folder of its own for a test, as a repository's working tree.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let root =
            std::env::temp_dir().join(format!("tributary-watch-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join(".git/info")).unwrap();
        std::fs::write(root.join(".gitignore"), "Saved/\n*.log\n").unwrap();
        Self(root)
    }

    fn part(&self, path: &str) -> Option<Part> {
        part(&self.0.join(path), &self.0, &ignore_rules(&self.0))
    }

    /// The burst these events make, each a second after the one before, from 1 on.
    fn burst(&self, events: &[(EventKind, &str)], refreshed: Option<SystemTime>) -> Burst {
        let mut gathered = Gathered::default();
        for (n, (kind, path)) in events.iter().enumerate() {
            let event = Event::new(*kind).add_path(self.0.join(path));
            gathered.add(
                &event,
                second(n as u64 + 1),
                &self.0,
                &ignore_rules(&self.0),
            );
        }
        gathered.over(refreshed)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn second(n: u64) -> SystemTime {
    SystemTime::UNIX_EPOCH + Duration::from_secs(n)
}

const WRITTEN: EventKind = EventKind::Modify(ModifyKind::Data(DataChange::Any));
/// What Windows says of a file that was written, and of the folder it's in.
const MODIFIED: EventKind = EventKind::Modify(ModifyKind::Any);
const RENAMED: EventKind = EventKind::Modify(ModifyKind::Name(RenameMode::To));
const CREATED: EventKind = EventKind::Create(CreateKind::Any);

#[test]
fn leaves_out_ignored_files_and_git_internals() {
    let folder = Folder::new("rules");
    assert_eq!(folder.part("src/main.rs"), Some(Part::File));
    assert_eq!(folder.part("Saved/Autosave/level.umap"), None);
    assert_eq!(folder.part("build.log"), None);
    assert_eq!(folder.part(".git/index"), Some(Part::Index));
    assert_eq!(folder.part(".git/refs/heads/main"), Some(Part::History));
    assert_eq!(folder.part(".git/HEAD"), Some(Part::History));
    assert_eq!(folder.part(".git/config"), Some(Part::History));
    assert_eq!(folder.part(".git/MERGE_HEAD"), Some(Part::History));
    assert_eq!(folder.part(".git/objects/ab/cdef"), None);
    assert_eq!(folder.part(".git/logs/HEAD"), None);
    assert_eq!(folder.part(".git/index.lock"), None);
    assert_eq!(folder.part(".git/refs/heads/main.lock"), None);
    assert_eq!(folder.part(".git"), None);
    let rules = ignore_rules(&folder.0);
    assert_eq!(part(Path::new("/elsewhere/file"), &folder.0, &rules), None);
}

#[test]
fn leaves_out_tributarys_own_refs() {
    let folder = Folder::new("own-refs");
    assert_eq!(folder.part(".git/refs/tributary"), None);
    assert_eq!(folder.part(".git/refs/tributary/discarded/1"), None);
    assert_eq!(folder.part(".git/refs/tributary/snapshots/1"), None);
    assert_eq!(folder.part(".git/index.stash.2030"), None);
    // A branch by that name isn't one.
    assert_eq!(
        folder.part(".git/refs/heads/tributary/x"),
        Some(Part::History)
    );
    assert_eq!(folder.part(".git/refs/stash"), Some(Part::History));
}

#[test]
fn says_when_the_files_and_the_history_last_changed() {
    let folder = Folder::new("burst");
    let burst = folder.burst(
        &[
            (WRITTEN, ".git/refs/heads/main"),
            (WRITTEN, "src/main.rs"),
            (RENAMED, ".git/index"),
            (WRITTEN, "build.log"),
            (EventKind::Access(AccessKind::Any), "src/lib.rs"),
        ],
        None,
    );
    assert_eq!(
        burst,
        Burst {
            files: Some(second(3)),
            history: Some(second(1))
        }
    );
    let changed = burst.of("/game".into());
    assert_eq!((changed.files, changed.history), (Some(3000), Some(1000)));

    let nothing = folder.burst(
        &[(WRITTEN, "build.log"), (CREATED, ".git/index.lock")],
        None,
    );
    assert_eq!(nothing, Burst::default());
}

#[test]
fn a_folder_counts_when_its_renamed_not_when_a_file_in_it_changed() {
    let folder = Folder::new("folders");
    std::fs::create_dir_all(folder.0.join("src")).unwrap();
    std::fs::create_dir_all(folder.0.join(".git/refs/tributary/discarded")).unwrap();
    let burst = folder.burst(&[(MODIFIED, "src"), (MODIFIED, ".git/refs")], None);
    assert_eq!(burst, Burst::default());
    // The folder's new name, and one that's gone.
    for (kind, path) in [(RENAMED, "src"), (CREATED, "src"), (MODIFIED, "old")] {
        let burst = folder.burst(&[(kind, path)], None);
        assert_eq!(burst.files, Some(second(1)), "{kind:?} {path}");
    }
}

#[test]
fn the_index_refreshed_in_the_background_isnt_a_change() {
    let folder = Folder::new("refreshed");
    let index = folder.0.join(".git/index");
    std::fs::write(&index, "as refreshed").unwrap();
    let written = index.metadata().unwrap().modified().unwrap();
    let events = [(RENAMED, ".git/index")];
    assert_eq!(folder.burst(&events, Some(written)), Burst::default());
    // Written by anyone else, before or after a refresh, it is.
    for refreshed in [None, Some(second(1))] {
        assert_eq!(folder.burst(&events, refreshed).files, Some(second(1)));
    }
    // So is a file that changed in the same burst.
    let burst = folder.burst(
        &[(WRITTEN, "src/main.rs"), (RENAMED, ".git/index")],
        Some(written),
    );
    assert_eq!(burst.files, Some(second(1)));
    // And an index that's gone.
    std::fs::remove_file(&index).unwrap();
    assert_eq!(folder.burst(&events, None).files, Some(second(1)));
}
