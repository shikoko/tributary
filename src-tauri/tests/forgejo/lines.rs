//! Comments on the lines of a pull request's changes on a server: where they are, as more is
//! pushed, and answering them.

use tributary_lib::reviews::{Comment, LineSide};

use super::*;

/// Lines 1 to 20, with some of them replaced (or taken out, with "").
fn lines(changes: &[(usize, &str)]) -> String {
    (1..=20)
        .map(|n| {
            let changed = changes.iter().find(|(at, _)| *at == n);
            changed.map_or_else(|| format!("line {n}\n"), |(_, new)| (*new).to_owned())
        })
        .collect()
}

/// The conversation's comments on lines, in its order.
fn on_lines(repo: &TempRepo, number: u64) -> Vec<Comment> {
    let conversation = wait(reviews::conversation(repo.path(), number)).unwrap();
    let comments = conversation.comments.into_iter();
    comments.filter(|comment| comment.path.is_some()).collect()
}

/// Where each is: what it says, its side and line, and whether that line has changed.
fn places(comments: &[Comment]) -> Vec<(&str, LineSide, u64, bool)> {
    comments
        .iter()
        .map(|comment| {
            let (side, line) = (comment.side.unwrap(), comment.line.unwrap());
            (comment.body.as_str(), side, line, comment.outdated)
        })
        .collect()
}

#[test]
#[ignore = "needs a Forgejo server"]
fn server_shows_and_answers_comments_on_lines() {
    let server = Server::from_env();
    common::sign_ins_kept_apart();
    wait(account::sign_in(&server.host, &server.maya)).unwrap();
    let name = format!("wicks-{}", std::process::id());
    server.api(
        &server.maya,
        Method::POST,
        "/user/repos",
        json!({ "name": name, "auto_init": true, "default_branch": "main" }),
    );
    let mut repo = TempRepo::empty("forgejo-lines");
    let address = format!("https://{}/maya/{name}.git", server.host);
    repo.git(&["clone", "--quiet", &address, "."]);
    // In a folder and with a space, as the address of a file has to be written out.
    let file = "art/the wicks.txt";
    std::fs::create_dir(repo.path().join("art")).unwrap();
    repo.commit(file, &lines(&[]));
    repo.git(&["push", "--quiet", "origin", "main"]);
    repo.git(&["switch", "--quiet", "--create", "wicks"]);
    let changed = lines(&[(5, "line five\nline five and a half\n"), (15, "")]);
    repo.commit(file, &changed);
    repo.git(&["push", "--quiet", "origin", "wicks"]);
    let request = NewRequest {
        branch: "wicks".into(),
        base: "main".into(),
        title: "Trim the wicks".into(),
        body: String::new(),
        draft: false,
        reviewers: Vec::new(),
    };
    let number = wait(create_request(repo.path(), request)).unwrap().number;
    assert_eq!(on_lines(&repo, number), []);

    // rosa comments on a line that's new, and on one that's gone.
    let api = format!("/repos/maya/{name}/pulls/{number}/reviews");
    server.api(
        &server.rosa,
        Method::POST,
        &api,
        json!({ "event": "COMMENT", "body": "Two things", "comments": [
            { "path": file, "body": "Why five?", "new_position": 5 },
            { "path": file, "body": "Still needed?", "old_position": 15 },
        ] }),
    );
    let (before, after) = (LineSide::Before, LineSide::After);
    let comments = on_lines(&repo, number);
    assert_eq!(
        places(&comments),
        [
            ("Why five?", after, 5, false),
            ("Still needed?", before, 15, false)
        ]
    );
    let first = &comments[0];
    assert_eq!(
        (first.author.as_str(), first.path.as_deref(), first.reply),
        ("rosa", Some(file), false)
    );
    assert_eq!(
        first.hunk.as_deref(),
        Some(" line 3\n line 4\n-line 5\n+line five")
    );
    let threads: Vec<_> = comments
        .iter()
        .map(|comment| comment.thread.clone())
        .collect();
    assert!(threads.iter().all(Option::is_some) && threads[0] != threads[1]);

    // maya answers both, in rosa's review.
    for (thread, body) in threads.iter().zip(["It reads better.", "Not any more."]) {
        let said = wait(reviews::comment(
            repo.path(),
            number,
            body.into(),
            thread.clone(),
        ));
        assert_eq!(said.unwrap(), "Replied");
    }
    let answered = |five: (u64, bool), fifteen: (u64, bool)| {
        [
            ("Why five?", after, five.0, five.1),
            ("It reads better.", after, five.0, five.1),
            ("Still needed?", before, fifteen.0, fifteen.1),
            ("Not any more.", before, fifteen.0, fifteen.1),
        ]
    };
    let comments = on_lines(&repo, number);
    assert_eq!(places(&comments), answered((5, false), (15, false)));
    let replies: Vec<_> = comments
        .iter()
        .map(|comment| (comment.author.as_str(), comment.reply, &comment.thread))
        .collect();
    assert_eq!(
        replies,
        [
            ("rosa", false, &threads[0]),
            ("maya", true, &threads[0]),
            ("rosa", false, &threads[1]),
            ("maya", true, &threads[1]),
        ]
    );
    // It's one review, rosa's, with what it says once.
    let (_, reviews) = server.ask(&server.maya, Method::GET, &api, None);
    assert_eq!(reviews.as_array().unwrap().len(), 1, "{reviews}");

    // Lines added at the top take the new line's comments with them.
    let push = |repo: &mut TempRepo, text: &str| {
        repo.commit(file, text);
        repo.git(&["push", "--quiet", "origin", "wicks"]);
        let head = repo.git(&["rev-parse", "HEAD"]);
        // The server takes a moment to notice the push.
        let started = Instant::now();
        loop {
            let (_, pull) = server.ask(
                &server.maya,
                Method::GET,
                &format!("/repos/maya/{name}/pulls/{number}"),
                None,
            );
            if pull["head"]["sha"].as_str() == Some(head.trim()) {
                break;
            }
            assert!(started.elapsed() < Duration::from_secs(20), "{pull}");
            std::thread::sleep(Duration::from_millis(200));
        }
    };
    push(&mut repo, &format!("a wick\nanother\n{changed}"));
    assert_eq!(
        places(&on_lines(&repo, number)),
        answered((7, false), (15, false))
    );
    // Once the line itself changes, they say so, and stay where they were written.
    push(&mut repo, &changed.replace("line five\n", "line 5!\n"));
    let comments = on_lines(&repo, number);
    assert_eq!(places(&comments), answered((5, true), (15, false)));

    // They can still be answered.
    let last = wait(reviews::comment(
        repo.path(),
        number,
        "Changed it.".into(),
        threads[0].clone(),
    ));
    assert_eq!(last.unwrap(), "Replied");
    let comments = on_lines(&repo, number);
    assert_eq!(comments.len(), 5);
    assert_eq!(
        (comments[2].body.as_str(), &comments[2].thread),
        ("Changed it.", &threads[0])
    );
}
