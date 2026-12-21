//! What git or ssh is asking, read from its prompt (see `askpass`).

use super::Question;

impl Question {
    /// What `prompt` asks, read from git's or ssh's wording. `style` is how ssh wants it
    /// asked (`SSH_ASKPASS_PROMPT`).
    pub fn read(prompt: &str, style: Option<&str>) -> Question {
        let text = prompt.trim().to_owned();
        match style {
            Some("none") => return Question::Touch { text },
            Some("confirm") => return Question::Confirm { text },
            _ => {}
        }
        let lower = text.to_ascii_lowercase();
        // "Username for 'https://gitlab.com': "
        if let Some((host, _)) = text
            .strip_prefix("Username for ")
            .and_then(quoted)
            .map(site)
        {
            return Question::SignIn { host };
        }
        // "Password for 'https://maya@gitlab.com': "
        if let Some((host, user)) = text
            .strip_prefix("Password for ")
            .and_then(quoted)
            .map(site)
        {
            return Question::Password { host, user };
        }
        // "The authenticity of host 'gitlab.com (172.65.251.78)' can't be established. …"
        if lower.contains("authenticity of host")
            && let Some(host) = quoted(&text)
        {
            let host = host.split(" (").next().unwrap_or(host).trim().to_owned();
            let (key_type, fingerprint) = fingerprint(&text);
            return Question::NewHost {
                host,
                key_type,
                fingerprint,
            };
        }
        // "Enter passphrase for key '/home/maya/.ssh/id_ed25519': "
        if lower.contains("passphrase") {
            return Question::Passphrase {
                key: quoted(&text).map(str::to_owned),
            };
        }
        // "git@example.com's password: ", "(git@example.com) Password: "
        if lower.ends_with("password:") {
            let account = text
                .strip_suffix("'s password:")
                .or_else(|| {
                    text.strip_prefix('(')
                        .and_then(|rest| rest.split_once(") ").map(|(account, _)| account))
                })
                .filter(|account| !account.contains(char::is_whitespace));
            if let Some(account) = account {
                let (user, host) = match account.rsplit_once('@') {
                    Some((user, host)) => (Some(user.to_owned()), host.to_owned()),
                    None => (None, account.to_owned()),
                };
                return Question::Password { host, user };
            }
        }
        if lower.contains("(yes/no") {
            return Question::Confirm { text };
        }
        Question::Other { text }
    }
}

/// What's between the first pair of quotes in `text` (single ones, or ssh-keygen's double).
fn quoted(text: &str) -> Option<&str> {
    let at = text.find(['\'', '"'])?;
    let mark = text[at..].chars().next()?;
    let rest = &text[at + 1..];
    let (inside, _) = rest.split_once(mark)?;
    Some(inside)
}

/// A site's address, as git names it in a question ("https://maya@gitlab.com:8443/team"):
/// its host (with the port, when it has one), and the user name in it.
fn site(address: &str) -> (String, Option<String>) {
    let rest = address.split_once("://").map_or(address, |(_, rest)| rest);
    let rest = rest.split('/').next().unwrap_or(rest);
    match rest.rsplit_once('@') {
        Some((user, host)) => (host.to_owned(), Some(percent_decoded(user))),
        None => (rest.to_owned(), None),
    }
}

/// git writes a user name's special characters as %XX ("maya%40studio.com").
fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%'
            && let Some(byte) = text
                .get(at + 1..at + 3)
                .and_then(|hex| u8::from_str_radix(hex, 16).ok())
        {
            out.push(byte);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// "ED25519 key fingerprint is SHA256:eUXG….": the key's type and fingerprint.
fn fingerprint(text: &str) -> (Option<String>, Option<String>) {
    for line in text.lines() {
        if let Some((kind, print)) = line.split_once(" key fingerprint is ") {
            let print = print.trim().trim_end_matches('.').to_owned();
            let kind = kind.trim();
            return ((!kind.is_empty()).then(|| kind.to_owned()), Some(print));
        }
    }
    (None, None)
}
