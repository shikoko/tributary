//! What Bitbucket's errors say, and what to do about them: a token's missing scopes, say (see
//! `bitbucket`).

use serde_json::Value;

use crate::error::Error;
use crate::said::said;

/// The scope an old-style scope name in an error stands for, as an API token's are named:
/// "pullrequest:write" → "write:pullrequest:bitbucket".
pub(crate) fn token_scope(scope: &str) -> String {
    if scope.ends_with(":bitbucket") {
        return scope.to_owned();
    }
    match scope.split_once(':') {
        Some((what, level)) => format!("{level}:{what}:bitbucket"),
        None => match scope {
            "account" => "read:user:bitbucket".to_owned(),
            "team" => "read:workspace:bitbucket".to_owned(),
            "pipeline" | "pullrequest" | "repository" | "issue" | "project" | "webhook"
            | "snippet" | "runner" => format!("read:{scope}:bitbucket"),
            other => other.to_owned(),
        },
    }
}

/// The message of an error answer: `{"type": "error", "error": {"message": …, "detail": …}}`.
pub(crate) fn error_message(body: &Value) -> Option<String> {
    let error = body.get("error")?;
    let message = error.get("message").and_then(Value::as_str)?.trim();
    let detail = error
        .get("detail")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|detail| !detail.is_empty() && !message.contains(detail));
    // A field's own complaint, like {"fields": {"reviewers": ["…"]}}.
    let fields: Vec<String> = error
        .get("fields")
        .and_then(Value::as_object)
        .map(|fields| {
            fields
                .values()
                .flat_map(|value| match value {
                    Value::Array(items) => items
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_owned)
                        .collect(),
                    Value::String(text) => vec![text.clone()],
                    _ => Vec::new(),
                })
                .collect()
        })
        .unwrap_or_default();
    let mut parts: Vec<String> = vec![message.trim_end_matches('.').to_owned()];
    parts.extend(detail.map(|detail| detail.trim_end_matches('.').to_owned()));
    parts.extend(
        fields
            .iter()
            .map(|field| field.trim_end_matches('.').to_owned()),
    );
    let parts: Vec<String> = parts.into_iter().filter(|part| !part.is_empty()).collect();
    (!parts.is_empty()).then(|| format!("{}.", parts.join(": ")))
}

/// The scopes an error says the token lacks (`error.detail.required`), as API tokens name them.
pub(crate) fn missing_scopes(body: &Value) -> Vec<String> {
    body.pointer("/error/detail/required")
        .and_then(Value::as_array)
        .map(|scopes| {
            scopes
                .iter()
                .filter_map(Value::as_str)
                .map(token_scope)
                .collect()
        })
        .unwrap_or_default()
}

/// "read:user:bitbucket", "a and b", "a, b and c".
pub(crate) fn listed(items: &[String]) -> String {
    match items {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// What went wrong, in words, from Bitbucket's answer to trying `doing` (like "merge it").
pub(crate) fn explain(
    status: reqwest::StatusCode,
    body: &Value,
    doing: &str,
    signed_in: bool,
) -> Error {
    let message = error_message(body);
    match status.as_u16() {
        401 if signed_in => said!("failed.bitbucketRefusedTheSignIn").into(),
        401 => format!("Sign in to Bitbucket (Settings, Accounts) to {doing}.").into(),
        403 => {
            let scopes = missing_scopes(body);
            if scopes.is_empty() {
                match message {
                    Some(message) => format!("Bitbucket didn't let you {doing}: {message}").into(),
                    None => format!("Bitbucket didn't let you {doing}.").into(),
                }
            } else {
                format!(
                    "The API token you signed in with can't {doing}: it needs the {} scope{}. Make a token with {}, and sign in with it (Settings, Accounts).",
                    listed(&scopes),
                    if scopes.len() == 1 { "" } else { "s" },
                    if scopes.len() == 1 { "it" } else { "them" },
                )
                .into()
            }
        }
        404 => match message {
            Some(message) => format!("Bitbucket couldn't {doing}: {message}").into(),
            None => {
                format!("Bitbucket couldn't {doing}: it isn't there, or you can't see it.").into()
            }
        },
        _ => {
            let message = message.unwrap_or_else(|| format!("{status}."));
            format!("Bitbucket couldn't {doing}: {message}").into()
        }
    }
}
