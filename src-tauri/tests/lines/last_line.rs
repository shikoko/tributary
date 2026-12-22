//! Choosing lines at the end of a file that has no line break after its last line.

use std::process::Command;

use super::lines;
use crate::common::{TempRepo, outcome, read, run, with_identity};
use tributary_lib::actions::{Action, LineMode};

/// A repository with `menu.txt` committed as `committed`, and then saved as `now`.
fn menu(name: &str, committed: &str, now: &str) -> TempRepo {
    let repo = TempRepo::new(name);
    with_identity(&repo);
    // These say which line breaks there are, down to the last one.
    repo.git(&["config", "core.autocrlf", "false"]);
    std::fs::write(repo.path().join("menu.txt"), committed).unwrap();
    repo.git(&["add", "menu.txt"]);
    repo.git(&["commit", "-qm", "the menu"]);
    std::fs::write(repo.path().join("menu.txt"), now).unwrap();
    repo
}

/// What's staged of `menu.txt`, exactly (the helper that runs git trims what it says).
fn staged(repo: &TempRepo) -> String {
    let shown = Command::new("git")
        .args(["show", ":menu.txt"])
        .current_dir(repo.path())
        .output()
        .unwrap();
    assert!(shown.status.success());
    String::from_utf8(shown.stdout).unwrap()
}

/// What `menu.txt` has, staged, once some lines of the change to it are staged.
fn stage(name: &str, committed: &str, now: &str, added: &[u32], removed: &[u32]) -> String {
    let repo = menu(name, committed, now);
    run(&repo, lines("menu.txt", LineMode::Stage, added, removed)).unwrap();
    // The file itself is untouched.
    assert_eq!(read(&repo, "menu.txt"), now);
    staged(&repo)
}

/// What `menu.txt` has, staged, once some lines of a staged change to it are unstaged.
fn unstage(name: &str, committed: &str, now: &str, added: &[u32], removed: &[u32]) -> String {
    let repo = menu(name, committed, now);
    repo.git(&["add", "menu.txt"]);
    run(&repo, lines("menu.txt", LineMode::Unstage, added, removed)).unwrap();
    assert_eq!(read(&repo, "menu.txt"), now);
    staged(&repo)
}

/// What `menu.txt` has once some lines of the change to it are discarded. Putting them back
/// brings back the file as it was.
fn discard(name: &str, committed: &str, now: &str, added: &[u32], removed: &[u32]) -> String {
    let repo = menu(name, committed, now);
    let discarded = outcome(&repo, lines("menu.txt", LineMode::Discard, added, removed));
    let after = read(&repo, "menu.txt");
    assert_eq!(staged(&repo), committed);
    let reference = discarded.backup.expect("kept for undo");
    run(&repo, Action::RestoreDiscarded { reference }).unwrap();
    assert_eq!(read(&repo, "menu.txt"), now);
    after
}

const COFFEE: &str = "Coffee 3.00";
const ALL_FOUR: &str = "Coffee 3.00\nTea 2.50\nCake 4.00\nScone 3.50\n";
const WITHOUT_TEA: &str = "Coffee 3.00\nCake 4.00\nScone 3.50\n";

#[test]
fn stages_lines_after_a_last_line_without_a_line_break() {
    assert_eq!(
        stage("last-stage", COFFEE, ALL_FOUR, &[3, 4], &[]),
        WITHOUT_TEA
    );
    // And one that has no line break after it either.
    let unended = ALL_FOUR.trim_end();
    assert_eq!(
        stage("last-stage-unended", COFFEE, unended, &[4], &[]),
        "Coffee 3.00\nScone 3.50"
    );
    // The last line isn't in the file any more: the staged ones still go after it.
    assert_eq!(
        stage("last-stage-gone", COFFEE, "Tea\nCake\n", &[2], &[]),
        "Coffee 3.00\nCake\n"
    );
}

#[test]
fn stages_no_line_break_that_was_not_chosen() {
    // A line above the last one, which got a line break in the file.
    assert_eq!(
        stage(
            "last-above",
            "Milk\nCoffee",
            "Oat milk\nCoffee\nTea\n",
            &[1],
            &[1]
        ),
        "Oat milk\nCoffee"
    );
    assert_eq!(
        stage("last-before", COFFEE, "Tea\nCoffee 3.00\n", &[1], &[]),
        "Tea\nCoffee 3.00"
    );
    // Chosen, on its own.
    assert_eq!(
        stage("last-break", COFFEE, "Coffee 3.00\nTea\n", &[1], &[1]),
        "Coffee 3.00\n"
    );
}

#[test]
fn stages_removed_lines_up_to_a_new_last_line() {
    // Only "Tea" goes: the lines after it stay, and so does every line break.
    assert_eq!(
        stage("last-removed", ALL_FOUR, COFFEE, &[], &[2]),
        WITHOUT_TEA
    );
    assert_eq!(
        stage("last-removed-all", ALL_FOUR, COFFEE, &[1], &[1, 2, 3, 4]),
        COFFEE
    );
}

#[test]
fn unstages_removed_lines_back_to_where_they_were() {
    assert_eq!(
        unstage("last-unstage", ALL_FOUR, COFFEE, &[], &[3, 4]),
        WITHOUT_TEA
    );
    let unended = ALL_FOUR.trim_end();
    assert_eq!(
        unstage("last-unstage-unended", unended, COFFEE, &[], &[3, 4]),
        WITHOUT_TEA.trim_end()
    );
    assert_eq!(
        unstage("last-unstage-added", COFFEE, ALL_FOUR, &[2], &[]),
        WITHOUT_TEA
    );
}

#[test]
fn unstages_a_last_line_without_a_line_break_before_other_lines() {
    // "Coffee" comes back above "Tea", which is still staged.
    assert_eq!(
        unstage("last-unstage-joined", COFFEE, "Tea\nCake\n", &[2], &[1]),
        "Coffee 3.00\nTea\n"
    );
}

#[test]
fn discards_removed_lines_back_to_where_they_were() {
    assert_eq!(
        discard("last-discard", ALL_FOUR, COFFEE, &[], &[3, 4]),
        WITHOUT_TEA
    );
    assert_eq!(
        discard("last-discard-added", COFFEE, ALL_FOUR, &[2], &[]),
        WITHOUT_TEA
    );
    assert_eq!(
        discard("last-discard-all", COFFEE, ALL_FOUR, &[1, 2, 3, 4], &[1]),
        COFFEE
    );
}

#[test]
fn gives_the_last_line_the_line_break_the_others_have() {
    let windows = |text: &str| text.replace('\n', "\r\n");
    let (four, three) = (windows(ALL_FOUR), windows(WITHOUT_TEA));
    assert_eq!(stage("last-crlf", COFFEE, &four, &[3, 4], &[]), three);
    assert_eq!(
        unstage("last-crlf-unstage", &four, COFFEE, &[], &[3, 4]),
        three
    );
    assert_eq!(
        discard("last-crlf-discard", &four, COFFEE, &[], &[3, 4]),
        three
    );
}

#[test]
fn keeps_windows_line_breaks_that_git_converts() {
    // Git for Windows' own setting: \r\n in the file, \n in what's committed.
    let windows = |text: &str| text.replace('\n', "\r\n");
    let repo = menu("last-autocrlf", ALL_FOUR, COFFEE);
    repo.git(&["config", "core.autocrlf", "true"]);
    run(&repo, lines("menu.txt", LineMode::Discard, &[], &[3, 4])).unwrap();
    assert_eq!(read(&repo, "menu.txt"), windows(WITHOUT_TEA));

    std::fs::write(repo.path().join("menu.txt"), windows("Coffee 3.00\nTea")).unwrap();
    repo.git(&["commit", "-qam", "shorter"]);
    std::fs::write(
        repo.path().join("menu.txt"),
        windows("Coffee 3.00\nTea\nCake\nScone\n"),
    )
    .unwrap();
    run(&repo, lines("menu.txt", LineMode::Stage, &[4], &[])).unwrap();
    assert_eq!(staged(&repo), "Coffee 3.00\nTea\nScone\n");
}

#[test]
fn refuses_a_line_break_that_the_next_lines_need() {
    let windows = ALL_FOUR.replace('\n', "\r\n");
    for (name, committed) in [("last-needed", ALL_FOUR), ("last-needed-crlf", &windows)] {
        let repo = menu(name, committed, COFFEE);
        let refused = run(&repo, lines("menu.txt", LineMode::Stage, &[1], &[1])).unwrap_err();
        assert!(refused.contains("Choose those lines too"), "{refused}");
        assert_eq!(staged(&repo), committed);
    }
}
