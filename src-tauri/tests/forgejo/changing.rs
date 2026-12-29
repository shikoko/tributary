//! Changing an open pull request on a server: drafts, reviewers, and merging by itself.

use tributary_lib::requests::RequestDetails;

use super::*;

/// How long the server may take to merge one after its checks pass.
const PATIENCE: Duration = Duration::from_secs(30);

/// A pull request in a repository of an organization, with a team that has rosa in it.
struct Open<'a> {
    server: &'a Server,
    repo: TempRepo,
    /// Like "/repos/studio-123/lantern".
    api: String,
    number: u64,
    head: String,
}

impl Open<'_> {
    fn details(&self) -> RequestDetails {
        wait(request_details(self.repo.path(), self.number)).unwrap()
    }

    /// What Tributary says once it's changed.
    fn change(&self, change: RequestChange) -> String {
        wait(change_request(self.repo.path(), self.number, change)).unwrap()
    }

    /// Why it isn't changed.
    fn refused(&self, change: RequestChange) -> String {
        wait(change_request(self.repo.path(), self.number, change))
            .unwrap_err()
            .to_string()
    }

    /// Who's asked for a review, and hasn't given it.
    fn asked(&self) -> Vec<String> {
        self.details()
            .reviews
            .into_iter()
            .filter(|review| review.state == ReviewState::Requested)
            .map(|review| review.author)
            .collect()
    }

    fn check(&self, name: &str, state: &str) {
        self.server.api(
            &self.server.maya,
            Method::POST,
            &format!("{}/statuses/{}", self.api, self.head),
            json!({ "state": state, "context": name }),
        );
    }
}

fn open<'a>(server: &'a Server, studio: &str) -> Open<'a> {
    let write = |method, path: &str, body| server.api(&server.maya, method, path, body);
    write(Method::POST, "/orgs", json!({ "username": studio }));
    let team = write(
        Method::POST,
        &format!("/orgs/{studio}/teams"),
        json!({ "name": "artists", "permission": "write", "units": ["repo.code", "repo.pulls"], "includes_all_repositories": true }),
    );
    write(
        Method::PUT,
        &format!("/teams/{}/members/rosa", team["id"]),
        Value::Null,
    );
    write(
        Method::POST,
        &format!("/orgs/{studio}/repos"),
        json!({ "name": "lantern", "auto_init": true, "default_branch": "main" }),
    );
    let mut repo = TempRepo::empty("forgejo-changing");
    let address = format!("https://{}/{studio}/lantern.git", server.host);
    repo.git(&["clone", "--quiet", &address, "."]);
    repo.git(&["switch", "--quiet", "--create", "art/lantern"]);
    let head = repo.commit("LANTERN.md", "Light the lantern");
    repo.git(&["push", "--quiet", "origin", "art/lantern"]);
    let number = wait(create_request(
        repo.path(),
        NewRequest {
            branch: "art/lantern".into(),
            base: "main".into(),
            title: "Light the lantern".into(),
            body: String::new(),
            draft: false,
            reviewers: Vec::new(),
        },
    ))
    .unwrap()
    .number;
    Open {
        server,
        repo,
        api: format!("/repos/{studio}/lantern"),
        number,
        head,
    }
}

fn reviewers(names: &[&str]) -> RequestChange {
    RequestChange::Reviewers {
        reviewers: names.iter().map(|name| (*name).to_owned()).collect(),
    }
}

fn merge_by_itself(on: bool) -> RequestChange {
    RequestChange::AutoMerge {
        on,
        method: Some("squash".into()),
    }
}

#[test]
#[ignore = "needs a Forgejo server"]
fn server_changes_an_open_pull_request() {
    let server = Server::from_env();
    common::sign_ins_kept_apart();
    wait(account::sign_in(&server.host, &server.maya)).unwrap();
    let studio = format!("studio-{}", std::process::id());
    let pull = open(&server, &studio);
    let number = pull.number;

    // Back to a draft and ready again, by its title.
    assert_eq!(
        pull.change(RequestChange::Draft { draft: true }),
        format!("#{number} is a draft again")
    );
    let details = pull.details();
    assert_eq!(
        (details.state, details.title.as_str()),
        (RequestState::Draft, "WIP: Light the lantern")
    );
    assert_eq!(
        pull.change(RequestChange::Draft { draft: false }),
        format!("#{number} is ready for review")
    );
    let details = pull.details();
    assert_eq!(
        (details.state, details.title.as_str()),
        (RequestState::Open, "Light the lantern")
    );

    asks_for_reviews(&pull, &studio);
    merges_once_its_checks_pass(&pull);
}

/// People and teams, as code owners name them; and who can't be asked.
fn asks_for_reviews(pull: &Open, studio: &str) {
    let number = pull.number;
    let nobody = pull.refused(reviewers(&["nobody"]));
    assert!(
        nobody.contains("nobody") && !nobody.contains("token"),
        "{nobody}"
    );
    let author = pull.refused(reviewers(&["@maya"]));
    assert!(author.contains("author"), "{author}");
    let team = pull.refused(reviewers(&[&format!("@{studio}/sculptors")]));
    assert!(
        team.contains("sculptors") && !team.contains("token"),
        "{team}"
    );
    assert_eq!(pull.asked(), [""; 0]);

    let both = reviewers(&["@rosa", &format!("@{studio}/artists"), "maya"]);
    let said = format!("Asked rosa, artists to review #{number}");
    assert_eq!(pull.change(both.clone()), said);
    assert_eq!(pull.asked(), ["rosa", "artists"]);
    // Asked again, they're still asked.
    assert_eq!(pull.change(both), said);
    assert_eq!(pull.asked(), ["rosa", "artists"]);
}

/// Forgejo merges it after the last of the checks its branch requires, and not before.
fn merges_once_its_checks_pass(pull: &Open) {
    let number = pull.number;
    let none = pull.refused(merge_by_itself(true));
    assert!(none.contains("no checks to wait for"), "{none}");
    pull.check("build", "pending");
    pull.check("test", "pending");
    let first = pull.refused(merge_by_itself(true));
    assert!(
        first.contains("as soon as its first check passes"),
        "{first}"
    );
    assert!(!pull.details().auto_merge);

    pull.server.api(
        &pull.server.maya,
        Method::POST,
        &format!("{}/branch_protections", pull.api),
        json!({ "rule_name": "main", "enable_status_check": true, "status_check_contexts": ["*"] }),
    );
    // Gitea takes a moment to see whether a new pull request has conflicts.
    let started = Instant::now();
    while pull.details().mergeable != Some(Mergeable::Ready) {
        assert!(started.elapsed() < PATIENCE, "#{number} can't be merged");
        std::thread::sleep(Duration::from_millis(500));
    }
    let on = format!("#{number} merges by itself once its checks pass");
    assert_eq!(pull.change(merge_by_itself(true)), on);
    assert!(pull.details().auto_merge);
    assert_eq!(
        pull.change(merge_by_itself(false)),
        format!("#{number} won't merge by itself")
    );
    assert!(!pull.details().auto_merge);
    assert_eq!(pull.change(merge_by_itself(true)), on);

    pull.check("build", "success");
    std::thread::sleep(Duration::from_secs(2));
    let details = pull.details();
    assert_eq!(
        (details.state, details.auto_merge),
        (RequestState::Open, true)
    );
    pull.check("test", "success");
    let started = Instant::now();
    while pull.details().state != RequestState::Merged {
        assert!(started.elapsed() < PATIENCE, "#{number} never merged");
        std::thread::sleep(Duration::from_millis(500));
    }
    assert!(!pull.details().auto_merge);
}
