//! Reading a repository's files from a Forgejo server.

use super::{Repo, get, unreachable};
use crate::error::Result;
use crate::git::Credential;

/// A file of the repository as it is at `commit`; None when it isn't there.
pub(crate) async fn file_at(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    path: &str,
    commit: &str,
) -> Result<Option<String>> {
    let path = crate::bitbucket::encode(path);
    let url = format!("{}/raw/{path}?ref={commit}", repo.api());
    let answer = get(client, repo, &url, sign_in).await?;
    match answer.status() {
        status if status.is_success() => Ok(Some(
            answer.text().await.map_err(|e| unreachable(repo, &e))?,
        )),
        reqwest::StatusCode::NOT_FOUND => Ok(None),
        status => Err(format!("{} didn't give a file ({status}).", repo.site()).into()),
    }
}
