//! The Forgejo server the `server_` tests sign in to and write to (see
//! `.github/scripts/forgejo.sh`).

use super::*;

/// The Forgejo server the `server_` tests sign in to and write to, and the access tokens
/// of two people on it: maya, who owns the repositories, and rosa, who reviews. Read from
/// `TRIBUTARY_FORGEJO_HOST` (like "git.studio.test:3000"), `TRIBUTARY_FORGEJO_TOKEN` and
/// `TRIBUTARY_FORGEJO_REVIEWER_TOKEN`, as `.github/scripts/forgejo.sh` sets them.
pub(super) struct Server {
    pub(super) host: String,
    pub(super) maya: String,
    pub(super) rosa: String,
    pub(super) client: reqwest::Client,
}

impl Server {
    pub(super) fn from_env() -> Self {
        let var = |name: &str| {
            std::env::var(name).unwrap_or_else(|_| {
                panic!("{name} isn't set: these tests need a Forgejo server (see .github/scripts/forgejo.sh)")
            })
        };
        // As the app does before its first request.
        tributary_lib::github::install_tls_provider();
        Server {
            host: var("TRIBUTARY_FORGEJO_HOST"),
            maya: var("TRIBUTARY_FORGEJO_TOKEN"),
            rosa: var("TRIBUTARY_FORGEJO_REVIEWER_TOKEN"),
            client: reqwest::Client::builder()
                .user_agent("Tributary tests")
                .build()
                .unwrap(),
        }
    }

    /// The server's API, as the one whose token it is: the answer's status and body.
    pub(super) fn ask(
        &self,
        token: &str,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> (u16, Value) {
        wait(async {
            let url = format!("https://{}/api/v1{path}", self.host);
            let mut request = self
                .client
                .request(method, url)
                .header("Authorization", format!("token {token}"));
            if let Some(body) = body {
                request = request.json(&body);
            }
            let answer = request.send().await.unwrap();
            let status = answer.status().as_u16();
            let text = answer.text().await.unwrap();
            (
                status,
                serde_json::from_str(&text).unwrap_or(Value::String(text)),
            )
        })
    }

    /// Like [`Server::ask`], for what has to work: its answer.
    pub(super) fn api(&self, token: &str, method: Method, path: &str, body: Value) -> Value {
        let what = format!("{method} {path}");
        let (status, answer) = self.ask(token, method, path, Some(body));
        assert!((200..300).contains(&status), "{what}: {status} {answer}");
        answer
    }
}
