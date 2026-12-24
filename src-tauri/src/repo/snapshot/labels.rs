//! The repository's refs as the graph labels them (see `snapshot`).

use std::collections::HashMap;
use std::path::Path;

use gix::ObjectId;

use crate::repo::refs::{HiddenRef, RefKind, RefLabel, collect_refs, upstream_counts};

/// The repository's refs by the commit each points to, labelled for the graph: each branch
/// with how far it is from its upstream, HEAD when it's detached, and only the refs shown
/// (see `LoadOptions`'s `hidden` and `solo`), the checked-out branch's first. Also the refs
/// left out.
pub(super) fn labelled_refs(
    repo: &gix::Repository,
    location: &Path,
    head_branch: Option<&str>,
    head_commit: Option<ObjectId>,
    hidden: &[String],
    solo: &[String],
) -> (HashMap<ObjectId, Vec<RefLabel>>, Vec<HiddenRef>) {
    let mut refs = collect_refs(repo, head_branch);
    // How far each branch is from its upstream, over the whole history (not just the
    // commits loaded).
    let counts = upstream_counts(location);
    for label in refs.values_mut().flatten() {
        if label.kind == RefKind::Branch
            && let Some(distance) = counts.get(&label.name)
        {
            label.ahead = Some(distance.ahead);
            label.behind = Some(distance.behind);
            label.ahead_commits = Some(distance.ahead_commits);
            label.behind_commits = Some(distance.behind_commits);
            label.rebased = distance.rebased;
        }
    }
    if let (None, Some(id)) = (&head_branch, head_commit) {
        refs.entry(id).or_default().push(RefLabel {
            name: "HEAD".into(),
            kind: RefKind::Head,
            current: true,
            upstream: None,
            target: None,
            ahead: None,
            behind: None,
            ahead_commits: None,
            behind_commits: None,
            rebased: None,
        });
    }

    // Hidden (or not soloed) refs aren't labelled, and their history is only loaded if
    // something shown leads to it. The checked-out branch is always shown.
    let mut hidden_refs = Vec::new();
    if !hidden.is_empty() || !solo.is_empty() {
        for (id, labels) in refs.iter_mut() {
            labels.retain(|label| {
                let Some(full_name) = label.full_name() else {
                    return true;
                };
                let shown = label.current
                    || if solo.is_empty() {
                        !hidden.contains(&full_name)
                    } else {
                        solo.contains(&full_name)
                    };
                if !shown {
                    hidden_refs.push(HiddenRef {
                        name: label.name.clone(),
                        kind: label.kind,
                        commit: id.to_string(),
                        upstream: label.upstream.clone(),
                    });
                }
                shown
            });
        }
        refs.retain(|_, labels| !labels.is_empty());
        hidden_refs.sort_by(|a, b| a.kind.cmp(&b.kind).then_with(|| a.name.cmp(&b.name)));
    }
    for labels in refs.values_mut() {
        labels.sort_by(|a, b| {
            b.current
                .cmp(&a.current)
                .then(a.kind.cmp(&b.kind))
                .then_with(|| a.name.cmp(&b.name))
        });
    }
    (refs, hidden_refs)
}
