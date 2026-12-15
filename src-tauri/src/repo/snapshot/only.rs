//! A search's matches on their own: only the commits found, each joined to the nearest
//! earlier ones among them, as a file's history on its own is drawn.

use std::collections::{HashMap, HashSet};

use gix::ObjectId;

/// Follows the history from its newest commits to its oldest, and works out each wanted
/// commit's parents in a history of the wanted commits alone: the nearest wanted commits
/// before it, through any number of others in between.
pub(super) struct Joiner {
    wanted: HashSet<ObjectId>,
    /// Commits not visited yet, each with the wanted commits after it that lead to it
    /// through unwanted ones only, and whether they do through first parents all the way.
    waiting: HashMap<ObjectId, Vec<(ObjectId, bool)>>,
    /// Each wanted commit visited, with its parents among the wanted ones: the one reached
    /// through first parents first, when there is one.
    pub drawn: HashMap<ObjectId, Vec<ObjectId>>,
}

impl Joiner {
    pub fn new(wanted: HashSet<ObjectId>) -> Self {
        Joiner {
            wanted,
            waiting: HashMap::new(),
            drawn: HashMap::new(),
        }
    }

    /// Every wanted commit has been visited: the ones still to come can't be joined to any.
    pub fn done(&self) -> bool {
        self.drawn.len() == self.wanted.len()
    }

    /// Visits a commit with its parents, after the commits whose parent it is. Says whether
    /// it's one of the wanted ones.
    pub fn visit(&mut self, id: ObjectId, parents: &[ObjectId]) -> bool {
        let reaching = self.waiting.remove(&id).unwrap_or_default();
        if self.wanted.contains(&id) {
            for (child, first) in reaching {
                let drawn = self.drawn.entry(child).or_default();
                drawn.retain(|parent| *parent != id);
                if first {
                    drawn.insert(0, id);
                } else {
                    drawn.push(id);
                }
            }
            self.drawn.entry(id).or_default();
            for (index, parent) in parents.iter().enumerate() {
                self.wait(*parent, id, index == 0);
            }
            return true;
        }
        for (index, parent) in parents.iter().enumerate() {
            for (child, first) in &reaching {
                self.wait(*parent, *child, *first && index == 0);
            }
        }
        false
    }

    /// `child` (a wanted commit) leads to `commit`, which isn't visited yet.
    fn wait(&mut self, commit: ObjectId, child: ObjectId, first: bool) {
        let reaching = self.waiting.entry(commit).or_default();
        match reaching.iter_mut().find(|(each, _)| *each == child) {
            Some((_, was)) => *was |= first,
            None => reaching.push((child, first)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(n: u8) -> ObjectId {
        ObjectId::from_bytes_or_panic(&[n; 20])
    }

    /// Visits `history` (each commit with its parents, newest first) wanting `wanted`, and
    /// gives the parents drawn for each wanted commit.
    fn join(history: &[(u8, &[u8])], wanted: &[u8]) -> Vec<(u8, Vec<u8>)> {
        let mut joiner = Joiner::new(wanted.iter().map(|n| id(*n)).collect());
        let mut kept = Vec::new();
        for (commit, parents) in history {
            let parents: Vec<ObjectId> = parents.iter().map(|n| id(*n)).collect();
            if joiner.visit(id(*commit), &parents) {
                kept.push(*commit);
            }
        }
        kept.into_iter()
            .map(|commit| {
                let drawn = joiner.drawn[&id(commit)]
                    .iter()
                    .map(|parent| parent.as_bytes()[0])
                    .collect();
                (commit, drawn)
            })
            .collect()
    }

    #[test]
    fn joins_each_match_to_the_nearest_one_before_it() {
        // 5 - 4 - 3 - 2 - 1, in a line.
        let line: &[(u8, &[u8])] = &[(5, &[4]), (4, &[3]), (3, &[2]), (2, &[1]), (1, &[])];
        assert_eq!(
            join(line, &[5, 3, 1]),
            vec![(5, vec![3]), (3, vec![1]), (1, vec![])]
        );
        assert_eq!(join(line, &[4]), vec![(4, vec![])], "nothing before it");
    }

    #[test]
    fn keeps_both_sides_of_a_merge() {
        // 6 merges 5 (main) and 4 (a branch from 2): 6 - 5 - 3 - 2 - 1, 4 - 2.
        let history: &[(u8, &[u8])] = &[
            (6, &[5, 4]),
            (5, &[3]),
            (4, &[2]),
            (3, &[2]),
            (2, &[1]),
            (1, &[]),
        ];
        assert_eq!(
            join(history, &[6, 3, 4, 1]),
            vec![(6, vec![3, 4]), (4, vec![1]), (3, vec![1]), (1, vec![])],
            "the main side first, then the branch"
        );
        // Without the branch's own match, both sides lead to 1: one line, not two.
        assert_eq!(join(history, &[6, 1]), vec![(6, vec![1]), (1, vec![])]);
    }

    #[test]
    fn puts_the_first_parent_first_however_the_walk_meets_them() {
        // 4 merges 2 (first) and 3; 3 is newer, so the walk meets it first.
        let history: &[(u8, &[u8])] = &[(4, &[2, 3]), (3, &[1]), (2, &[1]), (1, &[])];
        assert_eq!(
            join(history, &[4, 3, 2]),
            vec![(4, vec![2, 3]), (3, vec![]), (2, vec![])]
        );
    }

    #[test]
    fn knows_when_every_match_is_found() {
        let mut joiner = Joiner::new([id(2)].into_iter().collect());
        assert!(!joiner.done());
        assert!(!joiner.visit(id(3), &[id(2)]));
        assert!(joiner.visit(id(2), &[id(1)]));
        assert!(joiner.done());
    }
}
