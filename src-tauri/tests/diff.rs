//! What changed in a file: in a commit, staged, unstaged or new; text and images.

// Test helpers may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{TempRepo, outcome, run, with_identity};
use tributary_lib::actions::{
    self, Action, DiffSource, FileDiff, LineKind, MediaKind, MergeMode, file_diff,
};

fn diff(repo: &TempRepo, source: DiffSource, file: &str) -> FileDiff {
    file_diff(repo.path(), source, file, None, false).unwrap()
}

/// The lines as "+text", "-text" and " text".
fn lines(diff: &FileDiff) -> Vec<String> {
    diff.hunks
        .iter()
        .flat_map(|hunk| &hunk.lines)
        .map(|line| {
            let mark = match line.kind {
                LineKind::Added => '+',
                LineKind::Removed => '-',
                LineKind::Context => ' ',
            };
            format!("{mark}{}", line.text)
        })
        .collect()
}

#[test]
fn shows_what_changed_in_commits_and_in_your_changes() {
    let mut repo = TempRepo::new("diff");
    let first = repo.commit("notes.txt", "one\ntwo\nthree\n");
    // A repository's first commit is compared with nothing.
    let initial = diff(&repo, DiffSource::Commit { id: first }, "notes.txt");
    assert_eq!(lines(&initial), vec!["+one", "+two", "+three"]);

    let second = repo.commit("notes.txt", "one\nTWO\nthree\n");
    let changed = diff(&repo, DiffSource::Commit { id: second }, "notes.txt");
    assert_eq!(lines(&changed), vec![" one", "-two", "+TWO", " three"]);
    assert_eq!((changed.additions, changed.deletions), (1, 1));
    let numbers: Vec<_> = changed.hunks[0]
        .lines
        .iter()
        .map(|l| (l.old, l.new))
        .collect();
    assert_eq!(
        numbers,
        vec![
            (Some(1), Some(1)),
            (Some(2), None),
            (None, Some(2)),
            (Some(3), Some(3))
        ]
    );

    // Staged, then a further change that isn't.
    std::fs::write(repo.path().join("notes.txt"), "one\nTWO\nthree\nfour\n").unwrap();
    repo.git(&["add", "notes.txt"]);
    std::fs::write(
        repo.path().join("notes.txt"),
        "zero\none\nTWO\nthree\nfour\n",
    )
    .unwrap();
    assert_eq!(
        lines(&diff(&repo, DiffSource::Staged, "notes.txt")),
        vec![" one", " TWO", " three", "+four"]
    );
    assert_eq!(
        lines(&diff(&repo, DiffSource::Unstaged, "notes.txt"))[0],
        "+zero"
    );

    // A new file: every line is added.
    std::fs::write(repo.path().join("new.txt"), "hello\nworld\n").unwrap();
    assert_eq!(
        lines(&diff(&repo, DiffSource::Unstaged, "new.txt")),
        vec!["+hello", "+world"]
    );

    // Changes to spacing only, with whitespace ignored: nothing to show.
    repo.git(&["checkout", "--quiet", "--", "notes.txt"]);
    repo.git(&["reset", "--quiet"]);
    std::fs::write(repo.path().join("notes.txt"), "one  \nTWO\nthree\n").unwrap();
    assert_eq!(
        diff(&repo, DiffSource::Unstaged, "notes.txt").hunks.len(),
        1
    );
    let ignoring = file_diff(repo.path(), DiffSource::Unstaged, "notes.txt", None, true).unwrap();
    assert!(ignoring.hunks.is_empty());

    // Paths that look like options are refused.
    assert!(file_diff(repo.path(), DiffSource::Staged, "--output=x", None, false).is_err());
}

#[test]
fn shows_images_before_and_after() {
    let repo = TempRepo::new("diff-images");
    // Two tiny "images": not text, so git treats them as binary.
    let png = |shade: u8| -> Vec<u8> { [&b"\x89PNG\r\n\x1a\n\0\0\0"[..], &[shade; 64]].concat() };
    std::fs::write(repo.path().join("hero.png"), png(1)).unwrap();
    repo.git(&["add", "hero.png"]);
    repo.git(&["commit", "--quiet", "-m", "Hero"]);
    std::fs::write(repo.path().join("hero.png"), png(2)).unwrap();
    repo.git(&["add", "hero.png"]);
    repo.git(&["commit", "--quiet", "-m", "Hero, brighter"]);
    let id = repo.git(&["rev-parse", "HEAD"]);

    let changed = diff(&repo, DiffSource::Commit { id }, "hero.png");
    assert!(changed.binary && changed.hunks.is_empty());
    assert_eq!(
        (changed.size_before, changed.size_after),
        (Some(75), Some(75))
    );
    let images = changed.media.unwrap();
    assert_eq!(images.kind, MediaKind::Image);
    assert!(images.before.unwrap().starts_with("data:image/png;base64,"));
    assert_ne!(images.after, None);
}

#[test]
fn opens_the_diff_tool_set_up_in_git() {
    let mut repo = TempRepo::new("difftool");
    repo.commit("notes.txt", "one\n");
    let second = repo.commit("notes.txt", "two\n");
    // A "diff tool" that writes down the two versions it was given.
    let recorded = repo.path().join(".git").join("recorded.txt");
    repo.git(&["config", "diff.tool", "record"]);
    let command = format!(r#"cat "$LOCAL" "$REMOTE" > '{}'"#, recorded.display());
    repo.git(&["config", "difftool.record.cmd", &command]);

    let opened = outcome(
        &repo,
        Action::OpenInDiffTool {
            source: DiffSource::Commit { id: second },
            path: "notes.txt".into(),
        },
    );
    assert_eq!(opened.message, "Opened notes.txt in your diff tool");
    // The app only waits a moment for a tool (they stay open), so this one may still be
    // starting, as on a slow Windows runner: wait for what it writes.
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
    let written = loop {
        match std::fs::read_to_string(&recorded) {
            Ok(text) if text == "one\ntwo\n" => break text,
            _ if std::time::Instant::now() > deadline => {
                break std::fs::read_to_string(&recorded).unwrap_or_default();
            }
            _ => std::thread::sleep(std::time::Duration::from_millis(100)),
        }
    };
    assert_eq!(written, "one\ntwo\n");

    // A new file has nothing to be compared with.
    std::fs::write(repo.path().join("new.txt"), "new\n").unwrap();
    let new = actions::run_with_progress(
        repo.path(),
        Action::OpenInDiffTool {
            source: DiffSource::Unstaged,
            path: "new.txt".into(),
        },
        &|_| {},
    );
    assert!(new.unwrap_err().to_string().contains("is new"));
}

#[test]
fn shows_text_stored_with_git_lfs_line_by_line() {
    if !common::lfs_installed() {
        return;
    }
    let mut repo = TempRepo::new("diff-lfs-text");
    repo.git(&["lfs", "install", "--local"]);
    std::fs::write(
        repo.path().join(".gitattributes"),
        "*.json filter=lfs diff=lfs merge=lfs -text\n",
    )
    .unwrap();
    repo.git(&["add", ".gitattributes"]);
    repo.commit(
        "level.json",
        "{\n  \"enemies\": 3,\n  \"name\": \"Tavern\"\n}\n",
    );
    let second = repo.commit(
        "level.json",
        "{\n  \"enemies\": 5,\n  \"name\": \"Tavern\"\n}\n",
    );

    // A commit: the real lines, not the pointer files' oid and size lines.
    let changed = diff(&repo, DiffSource::Commit { id: second }, "level.json");
    assert!(changed.lfs && !changed.binary);
    assert_eq!((changed.additions, changed.deletions), (1, 1));
    assert!(lines(&changed).contains(&"+  \"enemies\": 5,".to_owned()));

    // Your changes too.
    std::fs::write(
        repo.path().join("level.json"),
        "{\n  \"enemies\": 5,\n  \"name\": \"Cellar\"\n}\n",
    )
    .unwrap();
    let edited = diff(&repo, DiffSource::Unstaged, "level.json");
    assert_eq!(
        lines(&edited)
            .into_iter()
            .filter(|line| !line.starts_with(' '))
            .collect::<Vec<_>>(),
        vec!["-  \"name\": \"Tavern\"", "+  \"name\": \"Cellar\""]
    );
}

#[test]
fn sets_the_diff_and_merge_tools() {
    use tributary_lib::actions::{Scope, diff_tool_settings, set_diff_tool};
    let repo = TempRepo::new("diff-tools");
    let here = Some(repo.path());
    // In this repository's own settings, so the computer's stay as they are.
    let set = |merge: bool, tool: Option<&str>, command: Option<&str>| {
        set_diff_tool(
            here,
            merge,
            tool.map(Into::into),
            command.map(Into::into),
            Scope::Local,
        )
    };
    assert_eq!(
        set(false, Some("vscode"), None).unwrap(),
        "Diffs open in Visual Studio Code"
    );
    assert_eq!(
        set(true, Some("custom"), Some(r#"mymerge "$MERGED""#)).unwrap(),
        "Conflicts open in your command"
    );
    let settings = diff_tool_settings(here, false).unwrap();
    assert_eq!(settings.diff.as_deref(), Some("vscode"));
    assert_eq!(
        settings.diff_command.as_deref(),
        Some(r#"code --wait --diff "$LOCAL" "$REMOTE""#)
    );
    assert_eq!(settings.merge.as_deref(), Some("custom"));
    assert_eq!(
        settings.merge_command.as_deref(),
        Some(r#"mymerge "$MERGED""#)
    );

    // A custom tool needs its command; odd names aren't taken.
    assert!(set(false, Some("custom"), None).is_err());
    assert!(set(false, Some("rm -rf"), None).is_err());

    // Back to git's default (twice is fine).
    set(false, None, None).unwrap();
    set(false, None, None).unwrap();
    // The repository's setting is gone (the computer's own may still apply).
    let local = repo.git(&["config", "--local", "--list"]);
    assert!(!local.contains("diff.tool="), "{local}");
}

#[test]
fn shows_sounds_videos_svgs_and_3d_models_as_what_they_are() {
    let mut repo = TempRepo::new("diff-media");
    // Not real recordings: what matters is that they're binary, and their kinds.
    let wav = |n: u8| [b"RIFF\0\0\0\0WAVE".as_slice(), &[0, n, 0, 1]].concat();
    std::fs::write(repo.path().join("Theme.wav"), wav(1)).unwrap();
    std::fs::write(repo.path().join("Intro.mp4"), [0u8, 0, 0, 24, 1]).unwrap();
    // OBJ models are text: shown in 3D, and line by line too.
    std::fs::write(
        repo.path().join("Chair.obj"),
        "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n",
    )
    .unwrap();
    let svg = |fill: &str| {
        format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 8 8\">\n<circle cx=\"4\" cy=\"4\" r=\"4\" fill=\"{fill}\"/>\n</svg>\n"
        )
    };
    std::fs::write(repo.path().join("Logo.svg"), svg("teal")).unwrap();
    repo.git(&["add", "."]);
    repo.git(&["commit", "--quiet", "-m", "Media"]);
    std::fs::write(repo.path().join("Theme.wav"), wav(2)).unwrap();
    std::fs::write(
        repo.path().join("Chair.obj"),
        "v 0 0 0\nv 2 0 0\nv 0 1 0\nf 1 2 3\n",
    )
    .unwrap();
    std::fs::write(repo.path().join("Logo.svg"), svg("orange")).unwrap();
    repo.commit("notes.txt", "notes");

    let sound = diff(&repo, DiffSource::Unstaged, "Theme.wav");
    let media = sound.media.unwrap();
    assert_eq!(
        (media.kind, media.format.as_str()),
        (MediaKind::Audio, "wav")
    );
    assert!(media.before.unwrap().starts_with("data:audio/wav;base64,"));
    assert!(media.after.unwrap().starts_with("data:audio/wav;base64,"));

    let model = diff(&repo, DiffSource::Unstaged, "Chair.obj");
    assert_eq!(model.media.unwrap().kind, MediaKind::Model);
    assert_eq!((model.additions, model.deletions), (1, 1));

    // SVGs are text too: shown as pictures, and line by line.
    let logo = diff(&repo, DiffSource::Unstaged, "Logo.svg");
    let media = logo.media.unwrap();
    assert_eq!(
        (media.kind, media.format.as_str()),
        (MediaKind::Image, "svg")
    );
    assert!(
        media
            .before
            .unwrap()
            .starts_with("data:image/svg+xml;base64,")
    );
    assert!(
        media
            .after
            .unwrap()
            .starts_with("data:image/svg+xml;base64,")
    );
    assert_eq!((logo.additions, logo.deletions, logo.binary), (1, 1, false));

    // A video added in a commit: nothing before it.
    let added = repo.git(&["log", "-1", "--format=%H", "--", "Intro.mp4"]);
    let video = diff(&repo, DiffSource::Commit { id: added }, "Intro.mp4");
    let media = video.media.unwrap();
    assert_eq!((media.kind, media.before), (MediaKind::Video, None));
    assert!(media.after.unwrap().starts_with("data:video/mp4;base64,"));
}

#[test]
fn compares_two_branches_directly_and_since_they_split() {
    let mut repo = TempRepo::new("diff-compare");
    let base = repo.commit("shared.txt", "shared");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("feature.txt", "feature work");
    let feature = repo.commit("shared.txt", "feature's take");
    repo.git(&["switch", "--quiet", "main"]);
    let main = repo.commit("main.txt", "main work");

    // Since they split: what the feature branch changed, like a pull request.
    let split = tributary_lib::repo::compare(repo.path(), &main, &feature, true).unwrap();
    assert_eq!(split.split_at.as_deref(), Some(base.as_str()));
    assert_eq!(split.base.as_deref(), Some(base.as_str()));
    assert_eq!((split.only_from, split.only_to), (1, 2));
    let paths: Vec<&str> = split.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["feature.txt", "shared.txt"]);

    // Directly: main's own file shows as removed too.
    let direct = tributary_lib::repo::compare(repo.path(), &main, &feature, false).unwrap();
    assert_eq!(direct.base.as_deref(), Some(main.as_str()));
    let paths: Vec<&str> = direct.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["feature.txt", "main.txt", "shared.txt"]);

    // A file's change between them.
    let diff = actions::file_diff(
        repo.path(),
        DiffSource::Range {
            from: base.clone(),
            to: feature.clone(),
        },
        "shared.txt",
        None,
        false,
    )
    .unwrap();
    assert_eq!((diff.additions, diff.deletions), (1, 1));
    assert!(tributary_lib::repo::compare(repo.path(), "nope", &feature, true).is_err());
}

#[test]
fn lists_the_commits_a_branch_is_missing_and_those_already_picked() {
    use tributary_lib::repo::missing;
    let mut repo = TempRepo::new("diff-missing");
    repo.commit("shared.txt", "shared");
    repo.git(&["branch", "stable"]);
    let round = repo.commit("totals.txt", "BILL-142 Round invoice totals");
    let crash = repo.commit("lines.txt", "BILL-145 Fix a crash with no lines");
    let retry = repo.commit("retry.txt", "BILL-150 Retry card payments");
    let tests = repo.commit("tests.txt", "Tidy up the payment tests");
    let main = repo.git(&["rev-parse", "main"]);

    // A hotfix on stable: one ticket picked as it was, one with -x and changed on the way.
    repo.git(&["switch", "--quiet", "stable"]);
    repo.clock += 60;
    repo.git(&["cherry-pick", &crash]);
    repo.clock += 60;
    repo.git(&["cherry-pick", "-x", "--no-commit", &retry]);
    std::fs::write(repo.path().join("retry.txt"), "retried differently").unwrap();
    repo.git(&["add", "retry.txt"]);
    repo.git(&["commit", "--quiet", "--no-edit"]);
    let stable = repo.git(&["rev-parse", "stable"]);

    let found = missing(repo.path(), &stable, Some("stable"), &main, Some("main")).unwrap();
    assert_eq!(
        (found.from.as_str(), found.to.as_str()),
        (stable.as_str(), main.as_str())
    );
    assert_eq!(
        found.ids,
        [tests.clone(), retry.clone(), crash.clone(), round.clone()]
    );
    assert_eq!(found.picked, [retry.clone(), crash.clone()]);
    assert!(!found.truncated);

    // stable has moved since it was compared: read by its name, it's where it is now.
    repo.clock += 60;
    repo.git(&["cherry-pick", &round]);
    let moved = missing(repo.path(), &stable, Some("stable"), &main, Some("main")).unwrap();
    assert_eq!(moved.from, repo.git(&["rev-parse", "stable"]));
    assert_eq!(moved.picked, [retry.clone(), crash.clone(), round.clone()]);
    // Without its name (or with one that isn't a branch), the commit it was at.
    let then = missing(repo.path(), &stable, Some("a1b2c3d"), &main, None).unwrap();
    assert_eq!(then.from, stable);
    assert_eq!(then.picked, [retry, crash]);

    // The other way round: stable's own commits, and nothing of main's merged in.
    let back = missing(repo.path(), &main, None, &stable, None).unwrap();
    assert_eq!(back.ids.len(), 2);
    assert_eq!(
        back.picked.len(),
        1,
        "the copy picked as it was has the same changes"
    );
    assert!(missing(repo.path(), "nope", None, &main, None).is_err());
}

/// Whether a file is new or has conflicts is read from the index: one with whole folders in
/// place of their files (a sparse index) too.
#[test]
fn tells_new_files_and_conflicts_from_the_index() {
    let mut repo = TempRepo::new("diff-index");
    std::fs::create_dir_all(repo.path().join("docs")).unwrap();
    repo.commit("docs/guide.txt", "one\n");
    repo.commit("notes.txt", "one\n");
    repo.git(&["switch", "--quiet", "--create", "theirs"]);
    repo.commit("notes.txt", "theirs\n");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("notes.txt", "ours\n");

    // New, in a folder named as a file that's there, and with a name git could take as a pattern.
    for name in ["docs/new [1].txt", "notes.txt.bak"] {
        std::fs::write(repo.path().join(name), "new\n").unwrap();
        assert_eq!(lines(&diff(&repo, DiffSource::Unstaged, name)), ["+new"]);
    }
    // Told to git (`git add -N`), but not staged: still all of it.
    repo.git(&["add", "--intent-to-add", "notes.txt.bak"]);
    let told = diff(&repo, DiffSource::Unstaged, "notes.txt.bak");
    assert_eq!(lines(&told), ["+new"]);
    std::fs::remove_file(repo.path().join("notes.txt.bak")).unwrap();
    repo.git(&["rm", "--quiet", "--cached", "notes.txt.bak"]);

    // Conflicts: what the merge left, compared with our side.
    with_identity(&repo);
    let merge = Action::Merge {
        target: "theirs".into(),
        mode: MergeMode::Default,
    };
    assert!(run(&repo, merge).is_err());
    let conflicted = diff(&repo, DiffSource::Unstaged, "notes.txt");
    assert!(lines(&conflicted).contains(&"+theirs".to_owned()));
    assert!(lines(&conflicted).contains(&" ours".to_owned()));
    repo.git(&["merge", "--abort"]);

    // With only one folder's files checked out, and a sparse index.
    std::fs::create_dir_all(repo.path().join("art")).unwrap();
    repo.commit("art/hero.txt", "one\n");
    repo.git(&["sparse-checkout", "set", "--cone", "--sparse-index", "docs"]);
    std::fs::write(repo.path().join("docs/guide.txt"), "two\n").unwrap();
    std::fs::write(repo.path().join("docs/more.txt"), "new\n").unwrap();
    let changed = diff(&repo, DiffSource::Unstaged, "docs/guide.txt");
    assert_eq!(lines(&changed), ["-one", "+two"]);
    let new = diff(&repo, DiffSource::Unstaged, "docs/more.txt");
    assert_eq!(lines(&new), ["+new"]);
}
