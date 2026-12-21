//! Sending requests to the provider, and saying in plain words why one failed (see `ai`).

use serde_json::{Value, json};

use super::{ANTHROPIC_VERSION, AiProvider, Endpoint, MOST_TOKENS, WRITING};
use crate::error::{Error, ErrorKind, Result};

/// A request with the provider's key in the header it reads.
pub(super) fn authorise(
    endpoint: &Endpoint,
    request: reqwest::RequestBuilder,
    key: Option<&str>,
) -> reqwest::RequestBuilder {
    let Some(key) = key else { return request };
    match endpoint.provider {
        AiProvider::Anthropic => request
            .header("x-api-key", key)
            .header("anthropic-version", ANTHROPIC_VERSION),
        AiProvider::Gemini => request.header("x-goog-api-key", key),
        AiProvider::Openai | AiProvider::Local => request.bearer_auth(key),
    }
}

/// Send a request and read its JSON, or say in plain words why it failed.
pub(super) async fn send(endpoint: &Endpoint, request: reqwest::RequestBuilder) -> Result<Value> {
    let response = request
        .send()
        .await
        .map_err(|e| unreachable(endpoint, &e))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|e| unreachable(endpoint, &e))?;
    if status.is_success() {
        return serde_json::from_str(&text).map_err(|_| {
            Error::Message(format!(
                "{} answered with something that isn't JSON.",
                endpoint.name()
            ))
        });
    }
    // Every provider says what's wrong in the same place: {"error": {"message": …}}.
    let said = serde_json::from_str::<Value>(&text)
        .ok()
        .and_then(|body| match &body["error"] {
            Value::String(message) => Some(message.clone()),
            error => error["message"].as_str().map(str::to_owned),
        })
        .filter(|message| !message.trim().is_empty());
    Err(refused(endpoint, status.as_u16(), said))
}

/// Why the provider refused, in plain words.
fn refused(endpoint: &Endpoint, status: u16, said: Option<String>) -> Error {
    let name = endpoint.name();
    let and_said = said
        .as_deref()
        .map(|said| format!(" It said: {said}"))
        .unwrap_or_default();
    // Gemini says a key is wrong with a 400.
    let key_refused = status == 400
        && said
            .as_deref()
            .is_some_and(|said| said.to_lowercase().contains("api key"));
    match status {
        _ if key_refused => Error::known(
            ErrorKind::AiSetup,
            format!(
                "{name} didn't accept the key. Check that it was copied whole, and hasn't been revoked.{and_said}"
            ),
        ),
        401 | 403 => Error::known(
            ErrorKind::AiSetup,
            format!(
                "{name} didn't accept the key. Check that it was copied whole, and hasn't been revoked.{and_said}"
            ),
        ),
        404 => Error::known(
            ErrorKind::AiSetup,
            format!(
                "{name} doesn't have that model, or isn't at that address: check Settings → AI.{and_said}"
            ),
        ),
        429 => Error::Message(format!(
            "{name} has had too many requests from this key, or its account is out of credit. Try again in a minute.{and_said}"
        )),
        500..=599 => Error::Message(format!(
            "{name} is having trouble right now. Try again in a minute.{and_said}"
        )),
        _ => Error::Message(format!("{name} refused the request ({status}).{and_said}")),
    }
}

/// The provider couldn't be reached.
fn unreachable(endpoint: &Endpoint, error: &reqwest::Error) -> Error {
    if endpoint.provider == AiProvider::Local {
        return Error::known(
            ErrorKind::AiSetup,
            format!(
                "Nothing answered at {}. Check that Ollama, LM Studio or the other server is running, with its server on.",
                endpoint.base
            ),
        );
    }
    if error.is_timeout() {
        return Error::Message(format!(
            "{} took too long to answer. Try again.",
            endpoint.name()
        ));
    }
    Error::Message(format!(
        "Couldn't reach {}: check the internet connection. ({error})",
        endpoint.name()
    ))
}

/// Ask the provider for a message, and read what it wrote.
pub(super) async fn ask(
    endpoint: &Endpoint,
    key: Option<&str>,
    model: &str,
    system: &str,
    prompt: &str,
) -> Result<String> {
    let client = endpoint.client(WRITING)?;
    match endpoint.provider {
        AiProvider::Anthropic => {
            let body = json!({
                "model": model,
                "max_tokens": MOST_TOKENS,
                "system": system,
                "messages": [{ "role": "user", "content": prompt }],
            });
            let url = format!("{}/messages", endpoint.base);
            let reply = send(
                endpoint,
                authorise(endpoint, client.post(url).json(&body), key),
            )
            .await?;
            if reply["stop_reason"] == "refusal" {
                return Err("Claude wouldn't write a message for these changes.".into());
            }
            // Only the text: a model that thinks first gives its thinking too.
            Ok(reply["content"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|block| block["type"] == "text")
                .filter_map(|block| block["text"].as_str())
                .collect::<Vec<_>>()
                .join(""))
        }
        AiProvider::Openai | AiProvider::Local => {
            let body = json!({
                "model": model,
                "messages": [
                    { "role": "system", "content": system },
                    { "role": "user", "content": prompt },
                ],
            });
            let url = format!("{}/chat/completions", endpoint.base);
            let reply = send(
                endpoint,
                authorise(endpoint, client.post(url).json(&body), key),
            )
            .await?;
            let text = reply["choices"][0]["message"]["content"]
                .as_str()
                .unwrap_or_default();
            // Some local models put their thinking first, between <think> tags.
            Ok(match text.rfind("</think>") {
                Some(at) => text[at + "</think>".len()..].to_owned(),
                None => text.to_owned(),
            })
        }
        AiProvider::Gemini => {
            let body = json!({
                "systemInstruction": { "parts": [{ "text": system }] },
                "contents": [{ "role": "user", "parts": [{ "text": prompt }] }],
            });
            let url = format!("{}/models/{model}:generateContent", endpoint.base);
            let reply = send(
                endpoint,
                authorise(endpoint, client.post(url).json(&body), key),
            )
            .await?;
            Ok(reply["candidates"][0]["content"]["parts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|part| part["thought"] != true)
                .filter_map(|part| part["text"].as_str())
                .collect::<Vec<_>>()
                .join(""))
        }
    }
}
