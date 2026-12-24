use super::*;

fn timeline(kinds: &[&str]) -> Vec<RawEvent> {
    serde_json::from_value(kinds.iter().map(|kind| json!({ "type": kind })).collect())
        .unwrap_or_else(|e| panic!("{e}"))
}

fn checks(states: &[Option<CheckState>]) -> Vec<Check> {
    states
        .iter()
        .map(|state| Check {
            state: *state,
            ..Check::default()
        })
        .collect()
}

#[test]
fn knows_whether_it_merges_by_itself_from_its_timeline() {
    assert!(!merges_by_itself(&timeline(&[])));
    assert!(!merges_by_itself(&timeline(&["pull_push", "comment"])));
    // Neither pushing to it nor closing it undoes it.
    assert!(merges_by_itself(&timeline(&[
        "pull_push",
        "pull_scheduled_merge",
        "comment",
        "pull_push",
        "close",
        "reopen"
    ])));
    let undone = ["pull_scheduled_merge", "pull_cancel_scheduled_merge"];
    assert!(!merges_by_itself(&timeline(&undone)));
    let again = [undone[0], undone[1], undone[0], "change_title"];
    assert!(merges_by_itself(&timeline(&again)));
}

#[test]
fn turns_down_merging_after_the_first_check() {
    let [passed, failed, running] = [
        CheckState::Success,
        CheckState::Failure,
        CheckState::Pending,
    ]
    .map(Some);
    let waits = |states: &[Option<CheckState>]| waits_for(false, &checks(states));
    // Forgejo merges once any passes, so with several, one of them can still fail after.
    assert_eq!(waits(&[running, running]), WaitsFor::First);
    assert_eq!(waits(&[passed, running]), WaitsFor::First);
    assert_eq!(waits(&[failed, running, passed]), WaitsFor::First);
    // One check is all of them, a skipped one counts for nothing, and passed is passed.
    assert_eq!(waits(&[running]), WaitsFor::Checks);
    assert_eq!(waits(&[running, None]), WaitsFor::Checks);
    assert_eq!(waits(&[passed, passed]), WaitsFor::Checks);
    assert_eq!(waits(&[]), WaitsFor::Nothing);
    assert_eq!(waits(&[None]), WaitsFor::Nothing);
    // The branch says which have to pass: it waits for those, reported yet or not.
    for states in [&[][..], &[running, failed][..]] {
        assert_eq!(waits_for(true, &checks(states)), WaitsFor::Checks);
    }
}

#[test]
fn notices_who_wasnt_asked() {
    let names = |names: &[&str]| {
        names
            .iter()
            .map(|name| (*name).to_owned())
            .collect::<Vec<_>>()
    };
    let wanted = names(&["rosa", "Theo", "artists"]);
    assert!(left_out(&wanted, &names(&["Rosa", "theo", "artists", "lena"])).is_empty());
    assert_eq!(left_out(&wanted, &names(&["theo"])), ["rosa", "artists"]);
}
