use super::requests::parse_request;
use super::{in_words, parse_counts};

#[test]
fn names_the_remotes_in_words() {
    let names =
        |list: &[&str]| in_words(&list.iter().map(|name| name.to_string()).collect::<Vec<_>>());
    assert_eq!(names(&["origin"]), "origin");
    assert_eq!(names(&["origin", "upstream"]), "origin and upstream");
    assert_eq!(
        names(&["origin", "upstream", "mirror"]),
        "origin, upstream and mirror"
    );
}

#[test]
fn reads_fetched_pull_requests_refs() {
    assert_eq!(
        parse_request("refs/tributary/requests/1700000000000/origin/12"),
        Some((1_700_000_000_000, "origin".into(), 12))
    );
    assert_eq!(
        parse_request("refs/tributary/requests/1/team/upstream/7"),
        Some((1, "team/upstream".into(), 7))
    );
    assert_eq!(parse_request("refs/tributary/requests/1/12"), None);
    assert_eq!(parse_request("refs/tributary/requests/x/origin/12"), None);
    assert_eq!(parse_request("refs/tributary/backups/1/origin/12"), None);
}

#[test]
fn reads_ahead_and_behind() {
    assert_eq!(parse_counts("2\t5\n"), (2, 5));
    assert_eq!(parse_counts("0\t0"), (0, 0));
    assert_eq!(parse_counts(""), (0, 0));
}
