use super::*;

/// As Forgejo 17 quotes changes: up to the line commented on.
const ADDED: &str = "@@ -3,3 +3,3 @@\n line 3\n line 4\n-line 5\n+line five";
const REMOVED: &str = "@@ -12,7 +13,6 @@ line 11\n line 12\n line 13\n line 14\n-line 15";

/// A file of `line 1` to `line 20`, with some of its lines replaced.
fn file(changes: &[(usize, &str)]) -> String {
    (1..=20)
        .map(|n| {
            let changed = changes.iter().find(|(at, _)| *at == n);
            changed.map_or_else(|| format!("line {n}\n"), |(_, line)| format!("{line}\n"))
        })
        .collect()
}

fn now(file: &str, hunk: &str, side: LineSide, was: u64) -> Option<u64> {
    line_now(file, &quoted(hunk, side), was)
}

#[test]
fn quotes_each_sides_lines() {
    let after = ["line 3", "line 4", "line five"];
    assert_eq!(quoted(ADDED, LineSide::After), after);
    let before = ["line 12", "line 13", "line 14", "line 15"];
    assert_eq!(quoted(REMOVED, LineSide::Before), before);
    assert!(quoted("", LineSide::After).is_empty());
    assert!(
        quoted(
            "@@ -0,0 +1 @@\n\\ No newline at end of file",
            LineSide::After
        )
        .is_empty()
    );
}

#[test]
fn follows_a_line_to_where_it_is_now() {
    let after = |file: &str| now(file, ADDED, LineSide::After, 5);
    // Untouched, though other lines changed.
    assert_eq!(after(&file(&[(5, "line five"), (9, "changed")])), Some(5));
    // Pushed down by lines added above it, on Windows' line endings too.
    let pushed = format!("top\ntop\n{}", file(&[(5, "line five")]));
    assert_eq!(after(&pushed), Some(7));
    assert_eq!(after(&pushed.replace('\n', "\r\n")), Some(7));
    // The lines before it changed: it's still there, or the only one like it.
    assert_eq!(after(&file(&[(4, "four"), (5, "line five")])), Some(5));
    assert_eq!(after(&file(&[(4, "four"), (12, "line five")])), Some(12));
    // The one with the same lines before it, of two alike.
    let twice = format!("line five\n{}", file(&[(5, "line five")]));
    assert_eq!(after(&twice), Some(6));
    // Changed, or gone.
    assert_eq!(after(&file(&[(5, "line 5!")])), None);
    assert_eq!(after("line 1\n"), None);
    assert_eq!(after(""), None);
    // On the side before the changes.
    let base = format!("top\n{}", file(&[]));
    assert_eq!(now(&base, REMOVED, LineSide::Before, 15), Some(16));
}

#[test]
fn doesnt_guess_between_lines_that_are_alike() {
    let hunk = "@@ -1,2 +1,2 @@\n fn one() {\n+}";
    let file = "use a;\nuse b;\nfn uno() {\n}\nfn two() {\n}\n";
    assert_eq!(now(file, hunk, LineSide::After, 2), None);
    let blank = "@@ -1,2 +1,2 @@\n use a;\n+";
    assert_eq!(
        now("use b;\nuse c;\n\nuse d;\n", blank, LineSide::After, 2),
        None
    );
}

fn reviews(json: serde_json::Value) -> Vec<RawReview> {
    serde_json::from_value(json).unwrap_or_else(|e| panic!("{e}"))
}

fn raw(json: serde_json::Value) -> Vec<RawLineComment> {
    serde_json::from_value(json).unwrap_or_else(|e| panic!("{e}"))
}

#[test]
fn puts_comments_on_their_lines_and_in_threads() {
    let reviews = reviews(json!([
        { "id": 21, "state": "COMMENT", "comments_count": 5, "commit_id": "old" },
        { "id": 22, "state": "APPROVED", "comments_count": 1, "commit_id": "head" },
    ]));
    let at = |id: u64, login: &str, new: u64, old: u64, hunk: &str| {
        json!({ "id": id, "user": { "login": login }, "body": format!("Comment {id}"), "created_at": "2026-12-22T23:21:16Z",
            "path": "a.txt", "position": new, "original_position": old, "diff_hunk": hunk })
    };
    let mut two = at(190, "rosa", 9, 0, "@@ -9,1 +9,1 @@\n+line 9");
    two["extra_lines_count"] = json!(1);
    let first = raw(json!([
        at(188, "rosa", 5, 0, ADDED),
        at(189, "rosa", 0, 15, REMOVED),
        two,
        at(192, "maya", 5, 0, ADDED),
        at(193, "rosa", 6, 0, "@@ -6,1 +6,1 @@\n+line six"),
    ]));
    let second = raw(json!([at(194, "theo", 5, 0, "@@ -5,1 +5,1 @@\n+line 5")]));
    // A line was added at the top since the first review.
    let after = format!("top\n{}", file(&[(5, "line five")]));
    let before = file(&[]);
    let found = line_comments(
        reviews.iter().zip([first, second]).collect(),
        Some("head"),
        |side, path| {
            assert_eq!(path, "a.txt");
            Some(match side {
                LineSide::Before => before.as_str(),
                LineSide::After => after.as_str(),
            })
        },
    );
    let places: Vec<_> = found
        .iter()
        .map(|comment| {
            (
                comment.id.as_str(),
                comment.side,
                comment.line,
                comment.outdated,
            )
        })
        .collect();
    let (before, after) = (Some(LineSide::Before), Some(LineSide::After));
    assert_eq!(
        places,
        [
            ("line-188", after, Some(6), false),
            ("line-189", before, Some(15), false),
            // About two lines: on the second.
            ("line-190", after, Some(11), false),
            ("line-192", after, Some(6), false),
            // Its line has changed: where it was.
            ("line-193", after, Some(6), true),
            // Written on the changes as they are.
            ("line-194", after, Some(5), false),
        ]
    );
    let threads: Vec<_> = found
        .iter()
        .map(|comment| (comment.thread.as_deref().unwrap_or_default(), comment.reply))
        .collect();
    assert_eq!(
        threads,
        [
            ("21/188", false),
            ("21/189", false),
            ("21/190", false),
            ("21/188", true),
            ("21/193", false),
            // The same line, in a review of its own.
            ("22/194", false),
        ]
    );
    assert_eq!(found[0].author, "rosa");
    assert_eq!(
        found[0].hunk.as_deref(),
        Some(" line 3\n line 4\n-line 5\n+line five")
    );
}

#[test]
fn keeps_comments_whose_file_or_line_is_gone() {
    let reviews = reviews(json!([{ "id": 21, "state": "COMMENT", "commit_id": "old" }]));
    let comments = raw(json!([
        { "id": 1, "user": null, "created_at": "2026-12-22T23:21:16Z", "path": "gone.txt", "position": 5, "diff_hunk": ADDED },
        // Some older servers leave the line out once it has changed.
        { "id": 2, "user": null, "created_at": "2026-12-22T23:21:16Z", "path": "a.txt" },
    ]));
    let found = line_comments(vec![(&reviews[0], comments)], Some("head"), |_, _| None);
    let places: Vec<_> = found
        .iter()
        .map(|comment| (comment.line, comment.outdated, comment.hunk.is_some()))
        .collect();
    assert_eq!(places, [(Some(5), true, true), (None, true, false)]);
}
