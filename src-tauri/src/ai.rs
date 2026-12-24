//! Commit messages written by an AI, with the person's own key: Claude (Anthropic), OpenAI,
//! Google Gemini, or a model on their own computer (Ollama, LM Studio, or another server
//! that answers like OpenAI's).
//!
//! Nothing is sent until they ask for a message. Then only this goes, straight from their
//! computer to the provider: the staged changes (each file's cut short when it's long, and
//! the whole kept under a limit), the names of staged files that aren't text or are in Git
//! LFS (never what's in them), the branch's name, the last commits' summaries when the
//! message is to read like them, and what they'd typed in the summary already. The key is
//! kept by git's credential helper, like the other sign-ins: Tributary doesn't keep it.
//!
//! The models are the provider's own list, asked for each time: none are written in here.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::{Error, ErrorKind, Result};

mod keys;
mod messages;
mod models;
mod sending;
mod staged;

use keys::key_for;
pub use keys::{forget_key, key, save_key};
use messages::{instructions, prompt, read_message};
use models::list_models;
pub use models::models;
use sending::ask;
use staged::gather;

/// Who writes the messages.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum AiProvider {
    Anthropic,
    Openai,
    Gemini,
    /// A server on this computer (or the local network) that answers like OpenAI's.
    Local,
}

/// Which AI writes the messages, as chosen in Settings.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AiSetup {
    pub provider: AiProvider,
    /// The model's id as the provider lists it; empty for the one Tributary picks
    /// ([`AiModels::picked`]).
    #[serde(default)]
    pub model: String,
    /// For a model on this computer: its server's address, like `http://localhost:11434/v1`
    /// (empty for that one, Ollama's).
    #[serde(default)]
    pub address: String,
}

/// One of the provider's models.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AiModel {
    pub id: String,
    /// Its name, like "Claude Haiku 4.5"; the id when the provider gives none.
    pub name: String,
}

/// The provider's models, and the one used when none is chosen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AiModels {
    pub models: Vec<AiModel>,
    /// The newest of the provider's quick, cheap ones (enough for a commit message), or its
    /// newest.
    pub picked: Option<String>,
}

/// Whether a key is kept for the provider.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AiKey {
    pub kept: bool,
    /// Its last four characters, to tell which key it is.
    pub ends: Option<String>,
}

/// How a message is written.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum MessageStyle {
    /// Like the repository's last commits.
    Repository,
    /// Conventional Commits: "feat: …", "fix(scope): …".
    Conventional,
    /// One line, with no description.
    Summary,
}

/// A message the AI wrote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WrittenMessage {
    pub summary: String,
    pub description: String,
    /// The provider, for "Written by Claude": "Claude", "OpenAI", "Gemini", or the model's
    /// name for one on this computer.
    pub by: String,
    /// How many staged files' changes were sent.
    pub files: u32,
    /// Staged files whose contents weren't sent (only their names): in Git LFS, or not text.
    pub left_out: Vec<String>,
    /// Some changes were cut short, to keep what's sent small.
    pub shortened: bool,
}

const ANTHROPIC: &str = "https://api.anthropic.com/v1";
const OPENAI: &str = "https://api.openai.com/v1";
const GEMINI: &str = "https://generativelanguage.googleapis.com/v1beta";
/// Ollama's, the likeliest server on this computer.
pub const LOCAL: &str = "http://localhost:11434/v1";
const ANTHROPIC_VERSION: &str = "2026-10-21";
/// Enough for a message, with room for a model that thinks first.
const MOST_TOKENS: u32 = 8192;
/// Each file's changes are cut short after this many bytes…
const MOST_PER_FILE: usize = 6_000;
/// …and only the names of the files after this many are sent.
const MOST_IN_ALL: usize = 40_000;
/// How many of the last commits' summaries show the repository's style.
const RECENT: &str = "12";
/// Looking up a kept key.
const LOOKUP: Duration = Duration::from_secs(10);
/// Writing can take a while: a big change, a model that thinks, or one on a slow computer.
const WRITING: Duration = Duration::from_secs(120);

/// Where a provider's API is, and how it's named in messages.
struct Endpoint {
    provider: AiProvider,
    base: String,
}

impl Endpoint {
    fn of(setup: &AiSetup) -> Result<Self> {
        let base = match setup.provider {
            AiProvider::Anthropic => ANTHROPIC.to_owned(),
            AiProvider::Openai => OPENAI.to_owned(),
            AiProvider::Gemini => GEMINI.to_owned(),
            AiProvider::Local => local_base(&setup.address)?,
        };
        Ok(Endpoint {
            provider: setup.provider,
            base,
        })
    }

    fn name(&self) -> &'static str {
        name(self.provider)
    }

    /// The host git keeps the key for: the API's.
    fn host(&self) -> Result<String> {
        let url = reqwest::Url::parse(&self.base).map_err(|e| Error::Message(e.to_string()))?;
        let host = url.host_str().ok_or("That address has no host.")?;
        Ok(match url.port() {
            Some(port) => format!("{host}:{port}"),
            None => host.to_owned(),
        })
    }

    /// On this computer: no proxy, and no need for one.
    fn on_this_computer(&self) -> bool {
        reqwest::Url::parse(&self.base).is_ok_and(|url| {
            let host = url.host_str().unwrap_or_default();
            host == "localhost"
                || host
                    .trim_matches(['[', ']'])
                    .parse::<std::net::IpAddr>()
                    .is_ok_and(|ip| ip.is_loopback())
        })
    }

    fn client(&self, timeout: Duration) -> Result<reqwest::Client> {
        crate::github::client_waiting(timeout, !self.on_this_computer())
    }
}

/// The provider's name, as messages say it.
fn name(provider: AiProvider) -> &'static str {
    match provider {
        AiProvider::Anthropic => "Claude",
        AiProvider::Openai => "OpenAI",
        AiProvider::Gemini => "Gemini",
        AiProvider::Local => "The model on this computer",
    }
}

/// A local server's address, with its scheme and without a slash at the end.
fn local_base(address: &str) -> Result<String> {
    let address = address.trim().trim_end_matches('/');
    if address.is_empty() {
        return Ok(LOCAL.to_owned());
    }
    let base = if address.contains("://") {
        address.to_owned()
    } else {
        format!("http://{address}")
    };
    match reqwest::Url::parse(&base) {
        Ok(url) if matches!(url.scheme(), "http" | "https") && url.host_str().is_some() => Ok(base),
        _ => Err(Error::known(
            ErrorKind::AiSetup,
            format!("{address} isn't a server's address: it's like http://localhost:11434/v1."),
        )),
    }
}

/// Write a commit message for the staged changes in `path`, with the AI in `setup`. `draft`
/// is what the person had typed in the summary, to build on.
pub async fn write_commit_message(
    path: &Path,
    setup: &AiSetup,
    style: MessageStyle,
    draft: &str,
) -> Result<WrittenMessage> {
    let endpoint = Endpoint::of(setup)?;
    let (staged, branch, recent) = {
        let path = path.to_owned();
        tauri::async_runtime::spawn_blocking(move || gather(&path, style))
            .await
            .map_err(|e| Error::Message(e.to_string()))??
    };
    let key = key_for(&endpoint).await?;
    let model = match setup.model.trim() {
        "" => list_models(&endpoint, key.as_deref())
            .await?
            .picked
            .ok_or_else(|| {
                Error::known(
                    ErrorKind::AiSetup,
                    format!("{} has no models to write with.", endpoint.name()),
                )
            })?,
        chosen => chosen.to_owned(),
    };
    let text = ask(
        &endpoint,
        key.as_deref(),
        &model,
        &instructions(style),
        &prompt(&staged, branch.as_deref(), &recent, draft),
    )
    .await?;
    let (summary, description) = read_message(&text, style).ok_or_else(|| {
        Error::Message(format!(
            "{} didn't write a message. Try again.",
            endpoint.name()
        ))
    })?;
    Ok(WrittenMessage {
        summary,
        description,
        by: match endpoint.provider {
            AiProvider::Local => model,
            provider => name(provider).to_owned(),
        },
        files: staged.files + staged.only_named.len() as u32,
        left_out: staged.left_out,
        shortened: staged.shortened,
    })
}

#[cfg(test)]
mod tests;
