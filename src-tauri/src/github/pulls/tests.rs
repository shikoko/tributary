use super::*;

fn review(user: &str, state: &str) -> RawReview {
    RawReview {
        user: Some(Login { login: user.into() }),
        state: state.into(),
    }
}

#[test]
fn asks_people_and_the_organizations_teams() {
    let wanted: Vec<String> = [
        "@maya",
        "@studio/art",
        "@other/team",
        "rosa@example.com",
        "@Theo",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    assert_eq!(
        reviewers_and_teams("Studio/feast", &wanted, "theo"),
        (vec!["maya".to_owned()], vec!["art".to_owned()])
    );
}

#[test]
fn keeps_each_reviewers_latest_say() {
    let found = reviews(
        vec![
            review("lena", "COMMENTED"),
            review("lena", "APPROVED"),
            review("lena", "COMMENTED"),
            review("theo", "CHANGES_REQUESTED"),
            review("theo", "DISMISSED"),
            review("sam", "COMMENTED"),
            review("rosa", "APPROVED"),
        ],
        vec!["rosa".into(), "diego".into()],
    );
    let pairs: Vec<_> = found.iter().map(|r| (r.author.as_str(), r.state)).collect();
    assert_eq!(
        pairs,
        [
            ("lena", ReviewState::Approved),
            ("sam", ReviewState::Commented),
            ("rosa", ReviewState::Requested),
            ("diego", ReviewState::Requested),
        ]
    );
}

#[test]
fn tells_whether_it_can_be_merged() {
    assert_eq!(mergeable(Some("clean")), Some(Mergeable::Ready));
    assert_eq!(mergeable(Some("dirty")), Some(Mergeable::Conflicts));
    assert_eq!(mergeable(Some("blocked")), Some(Mergeable::Blocked));
    assert_eq!(mergeable(Some("draft")), None);
    assert_eq!(mergeable(None), None);
}
