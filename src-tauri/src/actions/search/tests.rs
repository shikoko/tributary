use super::*;

#[test]
fn reads_lists_of_ids() {
    assert_eq!(
        id_list("PROJ-123, PROJ-456\tproj_2-7;#12  #13 PROJ-123"),
        Some(vec![
            "PROJ-123".to_owned(),
            "PROJ-456".into(),
            "proj_2-7".into(),
            "#12".into(),
            "#13".into(),
        ])
    );
    // The same id twice, in another case, is one.
    assert_eq!(
        id_list("BILL-1 bill-1 BILL-2"),
        Some(vec!["BILL-1".to_owned(), "BILL-2".into()])
    );
    // One id, words, or ids with words: looked for as typed.
    assert_eq!(id_list("PROJ-123"), None);
    assert_eq!(id_list("PROJ-123 PROJ-124 fix"), None);
    assert_eq!(id_list("fix the crash"), None);
    assert_eq!(id_list("PROJ- PROJ-1"), None);
    assert_eq!(id_list("1-2 3-4"), None);
    assert_eq!(id_list("# #1"), None);
    assert_eq!(id_list("BILL-1 BILL-1"), None);
}

#[test]
fn finds_whole_ids_only() {
    assert!(mentions("PROJ-12 Fix the crash", "proj-12"));
    assert!(mentions("Fix the crash (PROJ-12)", "PROJ-12"));
    assert!(mentions("Fixes #12.", "#12"));
    assert!(mentions("PROJ-1234 then PROJ-12", "PROJ-12"));
    assert!(!mentions("PROJ-123 Fix the crash", "PROJ-12"));
    assert!(!mentions("XPROJ-12 Fix the crash", "PROJ-12"));
    assert!(!mentions("SUB-PROJ-12 Fix the crash", "PROJ-12"));
    assert!(!mentions("Fixes #123", "#12"));
    assert_eq!(
        mention_pattern("PROJ-12"),
        "(^|[^[:alnum:]_-])PROJ-12([^[:digit:]]|$)"
    );
}

#[test]
fn makes_path_patterns() {
    assert_eq!(path_pattern("store"), ":(icase)*store*");
    assert_eq!(path_pattern(" *.psd "), ":(icase)*.psd");
    // No pathspec magic of the user's own.
    assert_eq!(path_pattern(":(top)x"), ":(icase)*(top)x*");
}

#[test]
fn reads_found_commits() {
    let output =
        "\u{1}abc\0Fix it\0Maya Chen\x001700000000\nsrc/a.ts\n\n\u{1}def\0Add it\0Sam\0oops\n";
    let commits = found_commits(output);
    assert_eq!(commits.len(), 2);
    assert_eq!(
        commits[0],
        FoundCommit {
            id: "abc".into(),
            summary: "Fix it".into(),
            author: "Maya Chen".into(),
            time: 1_700_000_000,
        }
    );
    assert_eq!(commits[1].time, 0);
}

#[test]
fn tells_what_could_be_an_id() {
    assert!(looks_like_id("35e1a92"));
    assert!(!looks_like_id("35e"));
    assert!(!looks_like_id("export"));
}
