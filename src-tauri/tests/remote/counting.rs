//! Who committed where lately, and how far branches are ahead and behind.

use super::*;

#[test]
fn sums_up_who_committed_where_lately() {
    let _turn = remote_turn();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    let remote = TempRepo::bare("team-remote.git");
    let alice = TempRepo::new("team-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    std::fs::write(alice.path().join("a.txt"), "a\n").unwrap();
    alice.git(&["add", "a.txt"]);
    alice.git_at(&["commit", "-qm", "Start"], now - 3600 * 5);
    alice.git(&["push", "-q", "-u", "origin", "main"]);

    let bob = TempRepo::clone_of("team-bob", &remote);
    bob.git(&["switch", "-q", "-c", "feature/export"]);
    for (index, file) in ["export.txt", "zip.txt"].iter().enumerate() {
        std::fs::write(bob.path().join(file), "x\n").unwrap();
        bob.git(&["add", file]);
        bob.git_at(&["commit", "-qm", file], now - 3600 * (3 - index as i64));
    }
    bob.git(&["push", "-q", "origin", "feature/export"]);
    // An old branch doesn't count.
    bob.git(&["switch", "-q", "-c", "old", "main"]);
    std::fs::write(bob.path().join("old.txt"), "x\n").unwrap();
    bob.git(&["add", "old.txt"]);
    bob.git_at(&["commit", "-qm", "Long ago"], now - 3600 * 24 * 90);
    bob.git(&["push", "-q", "origin", "old"]);

    alice.git(&["fetch", "-q", "origin"]);
    let team = tributary_lib::actions::team_activity(alice.path(), 30).unwrap();
    assert_eq!(team.main, "origin/main");
    assert_eq!(team.main_commits, 1);
    let names: Vec<&str> = team.branches.iter().map(|b| b.name.as_str()).collect();
    assert_eq!(names, ["origin/feature/export"]);
    let export = &team.branches[0];
    assert_eq!((export.ahead, export.behind, export.files), (2, 0, 2));
    assert_eq!(export.people.len(), 1);
    assert_eq!(export.people[0].commits, 2);
    // Both test identities committed: the clone's commits and alice's.
    assert!(!team.people.is_empty());
    let total: usize = team.people.iter().map(|p| p.commits).sum();
    assert_eq!(total, 3);
    // Each commit's time, the newest first.
    let times: usize = team.people.iter().map(|p| p.times.len()).sum();
    assert_eq!(times, 3);
    assert!(
        team.people
            .iter()
            .all(|p| p.times.windows(2).all(|w| w[0] >= w[1]))
    );
    assert_eq!(export.times.len(), 2);
    assert_eq!(team.days, 30);
    // The old branch's commit is in the period before.
    assert!(team.previous.is_empty());

    // What changed: three .txt files, each once.
    let work = tributary_lib::actions::team_work(alice.path(), 30).unwrap();
    assert_eq!(work.commits.len(), 3);
    assert_eq!(work.kinds.len(), 1);
    assert_eq!(work.kinds[0].files, 3);
    assert_eq!(work.kinds[0].work, 3.0);
    // Two people, three commits (the old branch's is long ago).
    let pulse = tributary_lib::actions::team_pulse(alice.path(), 30).unwrap();
    assert_eq!((pulse.people, pulse.commits), (team.people.len(), 3));
    assert_eq!(work.hotspots.len(), 3);
    assert!(
        work.hotspots
            .iter()
            .all(|spot| spot.changes == 1 && !spot.unmergeable)
    );
}

#[test]
fn counts_ahead_and_behind_over_the_whole_history() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("track-remote.git");
    let mut alice = TempRepo::new("track-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "start");
    alice.git(&["push", "-q", "-u", "origin", "main"]);
    let mut bob = TempRepo::clone_of("track-bob", &remote);
    for n in 0..5 {
        bob.commit("b.txt", &format!("bob {n}"));
    }
    bob.git(&["push", "-q", "origin", "main"]);
    // Newer than bob's, so it's among the commits loaded.
    alice.clock = bob.clock + 100;
    alice.commit("c.txt", "alice's own");
    alice.git(&["fetch", "-q", "origin"]);

    // Only two commits loaded: git still counts all five.
    let snapshot = tributary_lib::repo::load(alice.path(), 2, false).unwrap();
    let main = snapshot
        .commits
        .iter()
        .flat_map(|commit| &commit.refs)
        .find(|label| label.name == "main")
        .expect("main is loaded");
    assert_eq!((main.ahead, main.behind), (Some(1), Some(5)));
    assert_eq!(
        (main.ahead_commits, main.behind_commits),
        (Some(1), Some(5))
    );
}

#[test]
fn counts_a_merged_branch_once() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("merged-remote.git");
    let mut alice = TempRepo::new("merged-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "start");
    alice.git(&["push", "-q", "-u", "origin", "main"]);
    // Bob merges a pull request's branch with a merge commit: two commits on main.
    let mut bob = TempRepo::clone_of("merged-bob", &remote);
    bob.git(&["checkout", "-q", "-b", "feature"]);
    bob.commit("b.txt", "the feature");
    bob.git(&["checkout", "-q", "main"]);
    bob.git(&[
        "merge",
        "-q",
        "--no-ff",
        "feature",
        "-m",
        "Merge the feature",
    ]);
    bob.git(&["push", "-q", "origin", "main"]);
    alice.git(&["fetch", "-q", "origin"]);

    let snapshot = tributary_lib::repo::load(alice.path(), 50, false).unwrap();
    let main = snapshot
        .commits
        .iter()
        .flat_map(|commit| &commit.refs)
        .find(|label| label.name == "main")
        .expect("main is loaded");
    // One step along main, which brings in two commits.
    assert_eq!((main.ahead, main.behind), (Some(0), Some(1)));
    assert_eq!(
        (main.ahead_commits, main.behind_commits),
        (Some(0), Some(2))
    );
    // The start screen counts the same way.
    let summary = tributary_lib::repo::summary(alice.path());
    assert_eq!((summary.ahead, summary.behind), (0, 1));
    // With the checked-out commit, for a custom command set up for this repository elsewhere.
    let head = alice.git(&["rev-parse", "HEAD"]);
    assert_eq!(summary.head.as_deref(), Some(head.trim()));
    // Fetched just now: the workspaces' overview says when.
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    let fetched = summary.last_fetched.expect("it was fetched");
    assert!((now - fetched).abs() < 120, "fetched {fetched}, now {now}");
}
