//! Before and after signing in: the open pull requests, signing in, your repositories, and
//! what's said when Bitbucket refuses; signing out.

use super::*;

/// Before signing in.
pub(super) fn signed_out(bitbucket: &StandIn, repo: &TempRepo) {
    // Without signing in: the open pull requests from the repository's own branches, and
    // the builds of the first few only.
    let pulls = wait(open_requests(repo.path())).unwrap();
    assert_eq!(
        pulls.iter().map(|pull| pull.number).collect::<Vec<_>>(),
        [5624, 5620, 5648, 5647]
    );
    assert!(pulls.iter().all(|pull| pull.forge == Forge::Bitbucket));
    let reviewers = pulls.iter().find(|pull| pull.number == 5647).unwrap();
    assert_eq!(reviewers.branch, "issue/ATLAS-212-reviewers");
    assert_eq!(reviewers.checks, Some(CheckState::Success));
    assert_eq!(
        reviewers.url,
        "https://bitbucket.org/northwind/atlas-ui/pull-requests/5647"
    );
    let asked = bitbucket.asked();
    assert!(asked.iter().all(|asked| asked.who.is_none()), "{asked:?}");
    assert!(asked[0].query.contains("state=OPEN"));
    assert!(asked[0].query.contains("fields="));
    assert_eq!(
        asked
            .iter()
            .filter(|asked| asked.path.ends_with("/statuses"))
            .count(),
        4
    );
    // Asked again within minutes, without a sign-in: Bitbucket isn't.
    assert_eq!(wait(open_requests(repo.path())).unwrap().len(), 4);
    assert!(
        bitbucket
            .asked()
            .iter()
            .all(|asked| !asked.path.ends_with("/pullrequests")),
    );
}

/// Signing in, your repositories, and what's asked once signed in.
pub(super) fn signing_in(bitbucket: &StandIn, repo: &TempRepo, api_host: &str) {
    // Signing in: an email that isn't one, tokens Bitbucket turns down or that lack scopes.
    let typo = wait(account::sign_in("maya.example.com", GOOD)).unwrap_err();
    assert_eq!(
        typo.to_string(),
        "Type the email address of your Atlassian account."
    );
    assert!(bitbucket.asked().is_empty());
    let refused = wait(account::sign_in("maya@example.com", "ATATT3x-wrong")).unwrap_err();
    assert!(
        refused
            .to_string()
            .starts_with("Bitbucket didn't accept that email and token."),
        "{refused}"
    );
    let no_user = wait(account::sign_in("maya@example.com", NO_USER_SCOPE)).unwrap_err();
    assert_eq!(
        no_user.to_string(),
        "That token can't read who you are: make one with the read:user:bitbucket scope."
    );
    let no_pulls = wait(account::sign_in("maya@example.com", NO_PULL_SCOPE)).unwrap_err();
    assert!(
        no_pulls
            .to_string()
            .starts_with("That token is missing the read:pullrequest:bitbucket scope"),
        "{no_pulls}"
    );
    bitbucket.asked();
    let status = wait(account::status(None)).unwrap();
    assert!(status.account.is_none() && !status.token_rejected && status.can_keep_token);

    let you = wait(account::sign_in(
        " maya@example.com ",
        &format!(" {GOOD}\n"),
    ))
    .unwrap();
    assert_eq!(you.username, "maya-chen");
    assert_eq!(you.name.as_deref(), Some("Maya Chen"));
    assert_eq!(you.email, "maya@example.com");
    assert_eq!(you.git_note, None);
    let asked = bitbucket.asked();
    assert!(
        asked
            .iter()
            .all(|asked| asked.who.as_deref() == Some(&format!("maya@example.com:{GOOD}"))),
        "{asked:?}"
    );
    // Git keeps the email and token for the API, and the user name and token for git.
    let kept = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join("tributary-tests.credentials"),
    )
    .unwrap();
    assert!(
        kept.contains(&format!(
            "https://maya%40example.com:{GOOD}@{}",
            api_host.replace(':', "%3a")
        )),
        "{kept}"
    );
    assert!(
        kept.contains(&format!("https://maya-chen:{GOOD}@bitbucket.org")),
        "{kept}"
    );
    let status = wait(account::status(None)).unwrap();
    assert_eq!(
        status.account.map(|account| account.username).as_deref(),
        Some("maya-chen")
    );

    // Your repositories, to clone one: with addresses git signs in to by itself.
    bitbucket.asked();
    let yours = wait(account::repositories(None)).unwrap();
    assert_eq!(yours.len(), 1);
    assert_eq!(yours[0].forge, "Bitbucket");
    assert_eq!(yours[0].url, "https://bitbucket.org/northwind/atlas-ui.git");
    assert_eq!(
        paths(&bitbucket.asked()),
        ["GET /user/workspaces", "GET /repositories/northwind"]
    );

    // Signed in: the list is asked for again, then with its ETag, which Bitbucket answers
    // with "304 Not Modified".
    assert_eq!(wait(open_requests(repo.path())).unwrap().len(), 4);
    assert_eq!(wait(open_requests(repo.path())).unwrap().len(), 4);
    let lists: Vec<Asked> = bitbucket
        .asked()
        .into_iter()
        .filter(|asked| asked.path.ends_with("/pullrequests"))
        .collect();
    assert_eq!(lists.len(), 2);
    assert!(lists.iter().all(|asked| asked.token() == Some(GOOD)));
    assert_eq!(lists[0].if_none_match, None);
    assert_eq!(lists[1].if_none_match.as_deref(), Some("\"open-1\""));

    // The commit dots: the newest commits only.
    let ids: Vec<String> = (0..30)
        .map(|n| format!("{n:02}{}", "a".repeat(38)))
        .chain(["019117301360".to_owned() + &"b".repeat(28)])
        .collect();
    wait(tributary_lib::ci::commit_states(repo.path(), ids)).unwrap();
    let asked = bitbucket.asked();
    assert_eq!(asked.len(), 20, "{:?}", paths(&asked));
}

/// What's said when Bitbucket refuses, and signing out.
pub(super) fn refused_and_signed_out(bitbucket: &StandIn, repo: &TempRepo) {
    // A token that has expired: Tributary says so, and reads a public repository without it.
    bitbucket.switch(|switches| switches.refuse_all = true);
    let status = wait(account::status(None)).unwrap();
    assert!(status.account.is_none() && status.token_rejected);
    bitbucket.asked();
    wait(request_details(repo.path(), 5647)).unwrap();
    let first_two: Vec<Option<String>> = bitbucket
        .asked()
        .into_iter()
        .take(2)
        .map(|asked| asked.who)
        .collect();
    assert!(
        first_two[0].is_some() && first_two[1].is_none(),
        "{first_two:?}"
    );
    bitbucket.switch(|switches| switches.refuse_all = false);

    // One that isn't there.
    let gone = wait(request_details(repo.path(), 404)).unwrap_err();
    assert!(
        gone.to_string()
            .starts_with("Bitbucket didn't show pull request #404"),
        "{gone}"
    );

    // Too many requests: Bitbucket is left alone for as long as it says.
    bitbucket.switch(|switches| switches.too_many = true);
    let slow = wait(request_details(repo.path(), 5647)).unwrap_err();
    assert!(
        slow.to_string()
            .starts_with("Bitbucket asked Tributary to slow down"),
        "{slow}"
    );
    assert!(slow.to_string().contains("in 2 minutes"), "{slow}");
    // Said as a phrase whose count picks "minute" or "minutes" in the language in use.
    assert_eq!(
        serde_json::to_value(&slow).unwrap()["said"],
        json!({ "key": "failed.bitbucketAskedToSlowDownFor", "values": { "count": 2 } })
    );
    bitbucket.asked();
    assert!(wait(request_details(repo.path(), 5647)).is_err());
    assert!(bitbucket.asked().is_empty(), "asked while waiting");

    // Signing out forgets both sign-ins.
    account::sign_out("maya@example.com", Some("maya-chen")).unwrap();
    let kept = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join("tributary-tests.credentials"),
    )
    .unwrap_or_default();
    assert!(!kept.contains("@"), "{kept}");
}
