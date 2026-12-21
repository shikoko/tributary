//! The provider's models, as it lists them, and the one Tributary picks (see `ai`).

use std::time::Duration;

use super::keys::key_for;
use super::sending::{authorise, send};
use super::{AiModel, AiModels, AiProvider, AiSetup, Endpoint};
use crate::error::Result;

/// The provider's models, newest first, with the one Tributary would pick.
pub async fn models(setup: &AiSetup) -> Result<AiModels> {
    let endpoint = Endpoint::of(setup)?;
    let key = key_for(&endpoint).await?;
    list_models(&endpoint, key.as_deref()).await
}

/// The provider's models, newest first, with the one Tributary would pick.
pub(super) async fn list_models(endpoint: &Endpoint, key: Option<&str>) -> Result<AiModels> {
    let client = endpoint.client(Duration::from_secs(20))?;
    let mut models = Vec::new();
    match endpoint.provider {
        AiProvider::Anthropic => {
            // Newest first, a page at a time.
            let mut after: Option<String> = None;
            for _ in 0..10 {
                let mut url = format!("{}/models?limit=1000", endpoint.base);
                if let Some(after) = &after {
                    url.push_str(&format!("&after_id={after}"));
                }
                let page = send(endpoint, authorise(endpoint, client.get(url), key)).await?;
                for model in page["data"].as_array().into_iter().flatten() {
                    if let Some(id) = model["id"].as_str() {
                        models.push(AiModel {
                            id: id.to_owned(),
                            name: model["display_name"].as_str().unwrap_or(id).to_owned(),
                        });
                    }
                }
                after = page["last_id"].as_str().map(str::to_owned);
                if page["has_more"].as_bool() != Some(true) || after.is_none() {
                    break;
                }
            }
        }
        AiProvider::Openai | AiProvider::Local => {
            let url = format!("{}/models", endpoint.base);
            let page = send(endpoint, authorise(endpoint, client.get(url), key)).await?;
            let mut listed: Vec<(i64, AiModel)> = page["data"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|model| {
                    let id = model["id"].as_str()?;
                    let model_name = model["name"].as_str().unwrap_or(id);
                    Some((
                        model["created"].as_i64().unwrap_or(0),
                        AiModel {
                            id: id.to_owned(),
                            name: model_name.to_owned(),
                        },
                    ))
                })
                .filter(|(_, model)| {
                    endpoint.provider == AiProvider::Local || writes_chat(&model.id)
                })
                .collect();
            // OpenAI's list isn't in order; a local server's is its own, kept as it is.
            if endpoint.provider == AiProvider::Openai {
                listed.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
            }
            models.extend(listed.into_iter().map(|(_, model)| model));
        }
        AiProvider::Gemini => {
            let mut token: Option<String> = None;
            for _ in 0..10 {
                let mut url = format!("{}/models?pageSize=1000", endpoint.base);
                if let Some(token) = &token {
                    url.push_str(&format!("&pageToken={token}"));
                }
                let page = send(endpoint, authorise(endpoint, client.get(url), key)).await?;
                for model in page["models"].as_array().into_iter().flatten() {
                    let writes =
                        model["supportedGenerationMethods"]
                            .as_array()
                            .is_some_and(|methods| {
                                methods.iter().any(|method| method == "generateContent")
                            });
                    let Some(id) = model["name"]
                        .as_str()
                        .map(|name| name.trim_start_matches("models/"))
                    else {
                        continue;
                    };
                    if writes && writes_gemini(id) {
                        models.push(AiModel {
                            id: id.to_owned(),
                            name: model["displayName"].as_str().unwrap_or(id).to_owned(),
                        });
                    }
                }
                token = page["nextPageToken"]
                    .as_str()
                    .filter(|token| !token.is_empty())
                    .map(str::to_owned);
                if token.is_none() {
                    break;
                }
            }
            // Newest version first; at the same version, the finished ones before previews.
            models.sort_by(|a, b| {
                gemini_version(&b.id)
                    .total_cmp(&gemini_version(&a.id))
                    .then_with(|| unfinished(&a.id).cmp(&unfinished(&b.id)))
            });
        }
    }
    let picked = pick(endpoint.provider, &models);
    Ok(AiModels { models, picked })
}

/// OpenAI models that write chat messages, not pictures, speech, embeddings or searches.
pub(super) fn writes_chat(id: &str) -> bool {
    let chat = id.starts_with("gpt-")
        || id.starts_with("chatgpt-")
        || (id.starts_with('o') && id[1..].starts_with(|c: char| c.is_ascii_digit()));
    const NOT: [&str; 14] = [
        "audio",
        "realtime",
        "tts",
        "transcribe",
        "search",
        "image",
        "embedding",
        "moderation",
        "instruct",
        "whisper",
        "dall-e",
        "codex",
        "-pro",
        "deep-research",
    ];
    chat && !NOT.iter().any(|not| id.contains(not))
}

/// Gemini models that write text.
pub(super) fn writes_gemini(id: &str) -> bool {
    const NOT: [&str; 8] = [
        "embedding",
        "image",
        "tts",
        "audio",
        "live",
        "robotics",
        "aqa",
        "computer-use",
    ];
    id.starts_with("gemini") && !NOT.iter().any(|not| id.contains(not))
}

/// "gemini-2.5-flash" → 2.5.
pub(super) fn gemini_version(id: &str) -> f64 {
    id.split('-')
        .nth(1)
        .and_then(|version| version.parse().ok())
        .unwrap_or(0.0)
}

/// A preview or experiment, not a finished model.
fn unfinished(id: &str) -> bool {
    id.contains("preview") || id.contains("exp")
}

/// The model used when none is chosen: the newest of the quick, cheap ones, which are
/// plenty for a commit message (Claude's Haiku, OpenAI's mini, Gemini's Flash), else the
/// newest.
pub(super) fn pick(provider: AiProvider, models: &[AiModel]) -> Option<String> {
    let quick = |id: &str| match provider {
        AiProvider::Anthropic => id.contains("haiku"),
        AiProvider::Openai => id.contains("mini") && !id.contains("nano"),
        AiProvider::Gemini => id.contains("flash") && !id.contains("lite") && !unfinished(id),
        AiProvider::Local => false,
    };
    models
        .iter()
        .find(|model| quick(&model.id))
        .or(models.first())
        .map(|model| model.id.clone())
}
