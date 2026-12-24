//! The person's key for the AI provider, kept by git's credential helper like the other
//! sign-ins (see `ai`).

use super::models::list_models;
use super::{AiKey, AiProvider, AiSetup, Endpoint, LOOKUP};
use crate::error::{Error, ErrorKind, Result};
use crate::git::{Credential, Git};

fn git() -> Result<Git> {
    Ok(Git::find(std::env::temp_dir())?.in_background())
}

/// The key git keeps for the provider, if it keeps one.
fn kept_key(endpoint: &Endpoint) -> Result<Option<String>> {
    Ok(git()?
        .fill_credential(&endpoint.host()?, false, LOOKUP)
        .map(|credential| credential.password))
}

/// Whether a key is kept for the provider.
pub fn key(setup: &AiSetup) -> Result<AiKey> {
    let endpoint = Endpoint::of(setup)?;
    Ok(match kept_key(&endpoint)? {
        Some(key) => AiKey {
            kept: true,
            ends: Some(ends(&key)),
        },
        None => AiKey::default(),
    })
}

/// A key's last four characters.
pub(super) fn ends(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    chars[chars.len().saturating_sub(4)..].iter().collect()
}

/// Check a key with the provider (by asking for its models), then hand it to git's
/// credential helper.
pub async fn save_key(setup: &AiSetup, key: &str) -> Result<AiKey> {
    let endpoint = Endpoint::of(setup)?;
    let key = key.trim().to_owned();
    if key.is_empty() || key.contains(char::is_whitespace) {
        return Err(Error::known(
            ErrorKind::AiSetup,
            format!("Paste the API key {} gave you.", endpoint.name()),
        ));
    }
    list_models(&endpoint, Some(&key)).await?;
    let host = endpoint.host()?;
    let saved = key.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let git = git()?;
        let credential = Credential {
            username: "api-key".to_owned(),
            password: saved.clone(),
        };
        // A key kept from before would be found first: forget it.
        git.reject_credential(&host)?;
        git.approve_credential(&host, &credential)?;
        // Without a credential helper, git keeps nothing, and says nothing about it.
        let kept = git.fill_credential(&host, false, LOOKUP);
        if kept.is_none_or(|kept| kept.password != saved) {
            return Err(Error::Message(
                "Git has nowhere safe to keep the key: set up a credential helper, like Git Credential Manager (https://gh.io/gcm), and try again.".into(),
            ));
        }
        Ok(())
    })
    .await
    .map_err(|e| Error::Message(e.to_string()))??;
    Ok(AiKey {
        kept: true,
        ends: Some(ends(&key)),
    })
}

/// Forget the provider's key (in git's credential helper).
pub fn forget_key(setup: &AiSetup) -> Result<()> {
    git()?.reject_credential(&Endpoint::of(setup)?.host()?)
}

/// The key to send, from git: a model on this computer may not need one.
pub(super) async fn key_for(endpoint: &Endpoint) -> Result<Option<String>> {
    let found = {
        let host = endpoint.host()?;
        tauri::async_runtime::spawn_blocking(move || {
            Ok::<_, Error>(git()?.fill_credential(&host, false, LOOKUP))
        })
        .await
        .map_err(|e| Error::Message(e.to_string()))??
    };
    match found {
        Some(credential) => Ok(Some(credential.password)),
        None if endpoint.provider == AiProvider::Local => Ok(None),
        None => Err(Error::known(
            ErrorKind::AiSetup,
            format!(
                "Add your {} API key in Settings → AI first.",
                provider_company(endpoint.provider)
            ),
        )),
    }
}

/// Whose key it is: "Anthropic", "OpenAI", "Google AI Studio".
fn provider_company(provider: AiProvider) -> &'static str {
    match provider {
        AiProvider::Anthropic => "Anthropic",
        AiProvider::Openai => "OpenAI",
        AiProvider::Gemini => "Google AI Studio",
        AiProvider::Local => "server's",
    }
}
