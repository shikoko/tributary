//! Pruning branches, here and on the remote.

use super::*;
use tributary_lib::actions::{PruneCandidate, PruneInfo};

#[path = "pruning/deleting.rs"]
mod deleting;
#[path = "pruning/listing.rs"]
mod listing;

/// Alice, with a commit on main, pushed to a remote of her own. As in a clone, origin/HEAD
/// points at its main.
fn alice_and_origin(name: &str) -> (TempRepo, TempRepo) {
    let remote = TempRepo::bare(&format!("{name}-remote.git"));
    let mut alice = TempRepo::new(&format!("{name}-alice"));
    alice.git(&["config", "user.name", "Test Author"]);
    alice.git(&["config", "user.email", "Author@Example.com"]);
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "-u", "origin", "main"]);
    alice.git(&["remote", "set-head", "origin", "main"]);
    (alice, remote)
}

/// A branch from main with a commit of its own, pushed when asked, leaving main checked out.
fn branch(repo: &mut TempRepo, name: &str, push: bool) -> String {
    repo.git(&["switch", "--quiet", "-c", name, "main"]);
    let id = repo.commit(&format!("{}.txt", name.replace('/', "-")), name);
    if push {
        repo.git(&["push", "--quiet", "-u", "origin", name]);
    }
    repo.git(&["switch", "--quiet", "main"]);
    id
}

fn merge(repo: &TempRepo, name: &str) {
    repo.git(&["merge", "--quiet", "--no-ff", "--no-edit", name]);
}

fn into(repo: &TempRepo, branch: Option<&str>) -> PruneInfo {
    actions::prune_candidates(repo.path(), None, branch).unwrap()
}

fn find<'a>(info: &'a PruneInfo, name: &str) -> &'a PruneCandidate {
    info.candidates
        .iter()
        .find(|candidate| candidate.name == name)
        .unwrap_or_else(|| panic!("{name} isn't offered"))
}

fn names(info: &PruneInfo) -> Vec<&str> {
    let mut names: Vec<&str> = info.candidates.iter().map(|c| c.name.as_str()).collect();
    names.sort_unstable();
    names
}

/// A candidate's local branch, to delete it or put it back.
fn here(candidate: &PruneCandidate) -> BranchTip {
    BranchTip {
        name: candidate.name.clone(),
        id: candidate.here.as_ref().unwrap().id.clone(),
        remote: candidate.remote.clone(),
        merge: candidate.merge.clone(),
        on_remote: None,
    }
}

/// Its copy on origin.
fn there(candidate: &PruneCandidate) -> BranchTip {
    on_origin(&candidate.name, &candidate.there.as_ref().unwrap().id)
}

fn on_origin(name: &str, id: &str) -> BranchTip {
    BranchTip {
        name: name.into(),
        id: id.into(),
        remote: None,
        merge: None,
        on_remote: Some("origin".into()),
    }
}

fn delete(repo: &TempRepo, branches: &[BranchTip]) -> Result<String, String> {
    let branches = branches.to_vec();
    run(repo, Action::DeleteBranches { branches })
}

fn put_back(repo: &TempRepo, branches: &[BranchTip]) -> Result<String, String> {
    let branches = branches.to_vec();
    run(repo, Action::RestoreBranches { branches })
}

fn branches_of(repo: &TempRepo) -> Vec<String> {
    repo.git(&["for-each-ref", "--format=%(refname:short)", "refs/heads"])
        .lines()
        .map(str::to_owned)
        .collect()
}
