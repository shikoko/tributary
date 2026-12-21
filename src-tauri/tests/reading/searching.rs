//! Finding a commit, and searching history by file, code, ticket ids, message, author and id.

use super::*;

#[test]
fn loads_only_the_commits_a_search_found() {
    let mut repo = TempRepo::new("only-matches");
    with_identity(&repo);
    std::fs::create_dir(repo.path().join("sync")).unwrap();
    repo.commit("a.txt", "base");
    let client = repo.commit("sync/client.txt", "sync client");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    let retry = repo.commit("sync/retry.txt", "sync retry");
    repo.commit("docs.txt", "docs");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("readme.txt", "readme");
    let deletes = repo.commit("sync/deletes.txt", "sync deletes");
    repo.git(&["merge", "--quiet", "--no-ff", "--no-edit", "feature"]);
    repo.git(&["tag", "v1"]);
    std::fs::write(repo.path().join("readme.txt"), "stashed").unwrap();
    repo.git(&["stash", "--quiet"]);
    std::fs::write(repo.path().join("a.txt"), "uncommitted").unwrap();

    let load = |only: &[&str], change: fn(&mut LoadOptions)| {
        let mut options = LoadOptions {
            include_status: true,
            only: only.iter().map(|id| (*id).to_owned()).collect(),
            ..options(100)
        };
        change(&mut options);
        repo::load_with(repo.path(), options).unwrap()
    };
    fn ids(snapshot: &repo::RepoSnapshot) -> Vec<&str> {
        snapshot.commits.iter().map(|c| c.id.as_str()).collect()
    }

    let found = [deletes.as_str(), retry.as_str(), client.as_str()];
    let snapshot = load(&found, |_| {});
    assert_eq!(
        ids(&snapshot),
        vec![&deletes, &retry, &client],
        "only them, newest first"
    );
    assert_eq!(snapshot.only, found, "what was asked for, as it was asked");
    assert!(
        snapshot.commits.iter().all(|c| c.kind == RowKind::Commit),
        "no stash or uncommitted changes rows"
    );
    assert!(
        snapshot.worktree.is_some(),
        "the uncommitted changes are still read"
    );
    assert_eq!(
        snapshot.lane_count, 2,
        "both join the one before them: one line from each"
    );
    assert_eq!(
        snapshot.commits[0].parents.len(),
        1,
        "its real parent is kept"
    );
    assert!(!snapshot.truncated);
    // What isn't a row is still listed, where it really points.
    let unlisted: Vec<String> = snapshot
        .unlisted
        .iter()
        .flat_map(|row| row.refs.iter().map(|r| r.name.clone()))
        .collect();
    for name in ["main", "feature", "v1", "stash@{0}"] {
        assert!(unlisted.contains(&name.to_owned()), "{name}: {unlisted:?}");
    }

    // In the order git found them, or any other: the same.
    let reordered = load(&[client.as_str(), deletes.as_str(), retry.as_str()], |_| {});
    assert_eq!(ids(&reordered), ids(&snapshot));

    // Ids that aren't commits here are left out.
    let unknown = "0123456789012345678901234567890123456789";
    let some = load(&[client.as_str(), unknown, "not an id"], |_| {});
    assert_eq!(ids(&some), vec![&client]);

    // At most the limit, newest first.
    let limited = load(&found, |options| options.limit = 2);
    assert_eq!(ids(&limited), vec![&deletes, &retry]);
    assert!(limited.truncated);

    // Only the checked-out branch's own history: retry is on the branch merged in.
    let own = load(&found, |options| options.first_parent = true);
    assert_eq!(ids(&own), vec![&deletes, &client]);
    assert_eq!(own.lane_count, 1, "a straight line");

    // With a folder's history too: the matches among the commits that changed it.
    let folder = load(&[deletes.as_str(), retry.as_str()], |options| {
        options.paths = vec!["sync".into()]
    });
    assert_eq!(ids(&folder), vec![&deletes, &retry]);
    assert_eq!(folder.paths, vec!["sync"]);

    // Without them, everything as before.
    let all = load(&[], |_| {});
    assert!(all.only.is_empty() && all.unlisted.is_empty());
    assert_eq!(all.commits[0].kind, RowKind::Worktree);
}

#[test]
fn finds_a_commit_by_id_branch_tag_or_day() {
    use tributary_lib::actions::find_commit;
    let repo = TempRepo::new("goto");
    // Days apart: 2026-03-01, 2026-03-02 and 2026-03-03, at noon (UTC).
    let noon = |day: i64| 1_772_366_400 + day * 86_400;
    std::fs::write(repo.path().join("notes.txt"), "one\n").unwrap();
    repo.git_at(&["add", "-A"], noon(0));
    repo.git_at(&["commit", "-qm", "First"], noon(0));
    let first = repo.git(&["rev-parse", "HEAD"]);
    repo.git_at(&["tag", "v1.0"], noon(0));
    std::fs::write(repo.path().join("notes.txt"), "two\n").unwrap();
    repo.git_at(&["commit", "-qam", "Second"], noon(1));
    let second = repo.git(&["rev-parse", "HEAD"]);
    repo.git_at(&["switch", "-q", "-c", "feature"], noon(1));
    std::fs::write(repo.path().join("notes.txt"), "three\n").unwrap();
    repo.git_at(&["commit", "-qam", "Third"], noon(2));
    let third = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["switch", "-q", "main"]);

    let find = |query: &str| find_commit(repo.path(), query).unwrap();
    assert_eq!(find(&first), Some(first.clone()));
    assert_eq!(find(&second[..8]), Some(second.clone()));
    assert_eq!(find(" feature "), Some(third.clone()));
    // A tag names its commit.
    assert_eq!(find("v1.0"), Some(first.clone()));
    assert_eq!(find("main~1"), Some(first.clone()));
    // A day: the newest commit in any branch by its end, a branch that isn't checked out too.
    assert_eq!(find("2026-03-02"), Some(second));
    assert_eq!(find("2026-03-03"), Some(third));
    assert_eq!(find("2026-02-01"), None);
    assert_eq!(find("no-such-branch"), None);
    assert_eq!(find(""), None);
    // Never read as an option.
    assert_eq!(find("--all"), None);
}

#[test]
fn searches_history_by_file_and_by_code() {
    use tributary_lib::actions::{SearchMode, search_commits};
    let repo = TempRepo::new("search");
    std::fs::create_dir_all(repo.path().join("src/Store")).unwrap();
    std::fs::write(
        repo.path().join("src/Store/notes.ts"),
        "export const LIMIT = 10;\n",
    )
    .unwrap();
    std::fs::write(repo.path().join("README.md"), "Notes\n").unwrap();
    repo.git(&["add", "-A"]);
    repo.git(&["commit", "-qm", "Start"]);
    let start = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["switch", "-q", "-c", "feature"]);
    std::fs::write(
        repo.path().join("src/Store/notes.ts"),
        "export const LIMIT = 500;\n",
    )
    .unwrap();
    repo.git(&["commit", "-qam", "Bigger pages"]);
    let bigger = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["switch", "-q", "main"]);
    std::fs::write(repo.path().join("README.md"), "Notes, faster\n").unwrap();
    repo.git(&["commit", "-qam", "Readme"]);

    // Any branch, any case, anywhere in the path.
    let found = search_commits(repo.path(), SearchMode::Files, "store/NOTES").unwrap();
    assert_eq!(found.ids, [bigger.clone(), start.clone()]);
    let patterns = search_commits(repo.path(), SearchMode::Files, "*.md").unwrap();
    assert_eq!(patterns.ids.len(), 2);
    // Where "LIMIT = 500" came in.
    let code = search_commits(repo.path(), SearchMode::Code, "LIMIT = 500").unwrap();
    assert_eq!(code.ids, [bigger]);
    assert!(
        search_commits(repo.path(), SearchMode::Code, "")
            .unwrap()
            .ids
            .is_empty()
    );
    assert!(
        search_commits(repo.path(), SearchMode::Code, "--all")
            .unwrap()
            .ids
            .is_empty()
    );
}

#[test]
fn searches_history_for_a_list_of_ticket_ids() {
    use tributary_lib::actions::{SearchMode, search_commits, search_overview};
    let mut repo = TempRepo::new("search-list");
    let round = repo.commit("a.txt", "BILL-142 Round invoice totals");
    let slow = repo.commit("b.txt", "Log slow queries\n\nFor BILL-1423.");
    let refunds = repo.commit("c.txt", "Add refunds\n\nRefs bill-153, and #7.");
    let export = repo.commit("d.txt", "(BILL-142) Round exported totals too");

    // Any of them, as a whole id, in any line of the message.
    let found = search_commits(
        repo.path(),
        SearchMode::Messages,
        "BILL-142, BILL-153 BILL-170;#7",
    )
    .unwrap();
    assert_eq!(found.ids, [export.clone(), refunds.clone(), round.clone()]);
    let listed: Vec<(&str, Vec<&str>)> = found
        .listed
        .as_ref()
        .unwrap()
        .iter()
        .map(|each| {
            (
                each.id.as_str(),
                each.commits.iter().map(String::as_str).collect(),
            )
        })
        .collect();
    assert_eq!(
        listed,
        [
            ("BILL-142", vec![export.as_str(), round.as_str()]),
            ("BILL-153", vec![refunds.as_str()]),
            ("BILL-170", vec![]),
            ("#7", vec![refunds.as_str()]),
        ]
    );
    // Everything at once finds them the same way.
    let overview = search_overview(repo.path(), "BILL-142 BILL-153").unwrap();
    assert_eq!(
        overview.messages.ids,
        [export.clone(), refunds, round.clone()]
    );
    assert!(overview.messages.listed.is_some());

    // One id is looked for as it's typed, so it finds longer ones too.
    let one = search_commits(repo.path(), SearchMode::Messages, "BILL-142").unwrap();
    assert_eq!(one.ids, [export.clone(), slow.clone(), round.clone()]);
    assert!(one.listed.is_none());

    // Anything else is searched for as before: an id among other words, a phrase, and the
    // other kinds, which never read a list.
    let phrase = search_commits(repo.path(), SearchMode::Messages, "BILL-142 Round").unwrap();
    assert_eq!(phrase.ids, [round]);
    assert!(phrase.listed.is_none());
    let words = search_commits(repo.path(), SearchMode::Messages, "round exported").unwrap();
    assert_eq!(words.ids, [export]);
    let text = search_overview(repo.path(), "slow queries").unwrap();
    assert_eq!(text.messages.ids, [slow]);
    assert!(text.messages.listed.is_none());
    for mode in [
        SearchMode::Authors,
        SearchMode::Files,
        SearchMode::Code,
        SearchMode::Hashes,
    ] {
        let other = search_commits(repo.path(), mode, "BILL-142 BILL-153").unwrap();
        assert!(other.ids.is_empty(), "{mode:?} found {:?}", other.ids);
        assert!(other.listed.is_none());
    }
    let author = search_commits(repo.path(), SearchMode::Authors, "test author").unwrap();
    assert_eq!(author.ids.len(), 4);
}

#[test]
fn searches_history_by_message_author_and_id_and_all_at_once() {
    use tributary_lib::actions::{SearchMode, search_commits, search_overview};
    let repo = TempRepo::new("search-all");
    const MAYA: &str = "--author=Maya Chen <maya@example.com>";
    let commit = |file: &str, message: &str, author: &str| {
        let path = repo.path().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, message).unwrap();
        repo.git(&["add", "-A"]);
        repo.git(&["commit", "-q", author, "-m", message]);
        repo.git(&["rev-parse", "HEAD"])
    };
    commit("notes.md", "Start the notes", MAYA);
    let pdf = commit(
        "src/export/pdf.ts",
        "Print notebooks\n\nExport them as PDFs, for sharing.",
        MAYA,
    );
    repo.git(&["switch", "-q", "-c", "feature"]);
    let tidy = commit(
        "notes.md",
        "Tidy the notes",
        "--author=Sam Okafor <sam@example.com>",
    );

    // Any line of the message, any case, in any branch.
    let messages = search_commits(repo.path(), SearchMode::Messages, "export them").unwrap();
    assert_eq!(messages.ids, std::slice::from_ref(&pdf));
    assert_eq!(messages.commits[0].summary, "Print notebooks");
    assert_eq!(messages.commits[0].author, "Maya Chen");
    // Not a pattern: the text as it is.
    assert!(
        search_commits(repo.path(), SearchMode::Messages, "no.es")
            .unwrap()
            .ids
            .is_empty()
    );
    let authors = search_commits(repo.path(), SearchMode::Authors, "SAM@").unwrap();
    assert_eq!(authors.ids, std::slice::from_ref(&tidy));
    let ids = search_commits(repo.path(), SearchMode::Hashes, &tidy[..7]).unwrap();
    assert_eq!(ids.ids, std::slice::from_ref(&tidy));
    assert!(
        search_commits(repo.path(), SearchMode::Hashes, "notes")
            .unwrap()
            .ids
            .is_empty()
    );

    let overview = search_overview(repo.path(), "export").unwrap();
    assert_eq!(overview.messages.ids, std::slice::from_ref(&pdf));
    assert_eq!(overview.files.len(), 1);
    assert_eq!(overview.files[0].path, "src/export/pdf.ts");
    assert_eq!(overview.files[0].commits, 1);
    assert_eq!(overview.file_commits.ids, [pdf]);
    assert!(overview.authors.is_empty() && overview.hashes.ids.is_empty());
    let people = search_overview(repo.path(), "example.com").unwrap();
    let names: Vec<(&str, usize)> = people
        .authors
        .iter()
        .map(|author| (author.name.as_str(), author.commits))
        .collect();
    assert_eq!(names, [("Maya Chen", 2), ("Sam Okafor", 1)]);
}
