//! Opening a pull request, Team activity, and your forks.

use super::*;

/// Opening a pull request, Team activity, and your forks.
pub(super) fn opening_one(bitbucket: &StandIn, repo: &TempRepo) {
    // Opening one: the people asked for are found in the workspace, the repository's default
    // reviewers are added, and you aren't asked to review your own.
    let request = |reviewers: &[&str]| NewRequest {
        branch: "art/icons".into(),
        base: "master".into(),
        title: "Redraw the toolbar icons".into(),
        body: "At 2x as well.".into(),
        draft: true,
        reviewers: reviewers.iter().map(|name| (*name).to_owned()).collect(),
    };
    let missing = wait(create_request(repo.path(), request(&["@lena", "@rosa"]))).unwrap_err();
    assert!(
        missing
            .to_string()
            .starts_with("rosa isn't in the northwind workspace"),
        "{missing}"
    );
    assert!(
        bitbucket.asked().iter().all(|asked| asked.method == "GET"),
        "nothing opened"
    );
    let opened = wait(create_request(repo.path(), request(&["@lena", "maya"]))).unwrap();
    assert_eq!(opened.number, 5701);
    assert_eq!(opened.forge, Forge::Bitbucket);
    assert_eq!(opened.branch, "art/icons");
    assert!(opened.draft);
    let sent = bitbucket
        .asked()
        .into_iter()
        .find(|asked| asked.method == "POST")
        .unwrap();
    assert_eq!(
        sent.body,
        json!({
            "title": "Redraw the toolbar icons",
            "description": "At 2x as well.",
            "source": { "branch": { "name": "art/icons" } },
            "destination": { "branch": { "name": "master" } },
            "draft": true,
            "reviewers": [{ "uuid": LENA }, { "uuid": SAM }],
        })
    );

    // Team activity: every state, the most recently changed first.
    let recent = wait(recent_requests(repo.path())).unwrap();
    assert_eq!(recent.len(), 5);
    assert!(
        recent
            .iter()
            .any(|request| request.number == 5510 && request.closed.is_some())
    );
    let asked = bitbucket.asked();
    assert!(
        asked[0].query.contains("sort=-updated_on"),
        "{:?}",
        asked[0]
    );
    assert!(asked[0].query.contains("state=DECLINED"), "{:?}", asked[0]);

    // Your forks, in each of your workspaces: the repositories that are forks.
    let forks = wait(tributary_lib::bitbucket::forks::forks());
    assert!(forks.signed_in && forks.error.is_none(), "{forks:?}");
    assert_eq!(
        forks
            .forks
            .iter()
            .map(|fork| format!(
                "{}/{} from {}/{}",
                fork.owner, fork.name, fork.parent.owner, fork.parent.name
            ))
            .collect::<Vec<_>>(),
        [
            "northwind/atlas-tools-modules from harbour/atlas-tools",
            "northwind/forge-workshop from harbour/getting-started"
        ]
    );
    let asked = bitbucket.asked();
    assert_eq!(
        paths(&asked),
        ["GET /user/workspaces", "GET /repositories/northwind"]
    );
    assert!(
        asked[1].query.contains("role=contributor"),
        "{:?}",
        asked[1]
    );
    assert!(
        asked[1].query.contains("q=parent.uuid%20%21%3D%20null"),
        "{:?}",
        asked[1]
    );
}
