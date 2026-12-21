//! Remotes' addresses: their HTTPS address, and the host and user in one (see `refs`).

use std::path::Path;

use gix::bstr::ByteSlice;

/// The address the remote `name` fetches from, when it's an HTTPS one (which can name the
/// account to sign in as: `https://maya@github.com/…`).
pub(crate) fn remote_https_url(path: &Path, name: &str) -> Option<String> {
    let repo = crate::repo::open(path).ok()?;
    let remote = repo.find_remote(name).ok()?;
    let url = remote
        .url(gix::remote::Direction::Fetch)?
        .to_bstring()
        .to_str_lossy()
        .into_owned();
    url.get(..8)
        .is_some_and(|scheme| scheme.eq_ignore_ascii_case("https://"))
        .then_some(url)
}

/// The authority of an HTTPS address, split: the user name in it (decoded), if any, and the
/// server with its port, in lower case. `https://maya%40work@GitHub.com/o/r` →
/// (Some("maya@work"), "github.com").
fn url_parts(url: &str) -> Option<(Option<String>, String)> {
    let rest = url
        .get(8..)
        .filter(|_| url[..8].eq_ignore_ascii_case("https://"))?;
    let authority = rest.split(['/', '?', '#']).next()?;
    let (userinfo, server) = match authority.rsplit_once('@') {
        Some((userinfo, server)) => (Some(userinfo), server),
        None => (None, authority),
    };
    if server.is_empty() {
        return None;
    }
    let user = userinfo
        .map(|info| info.split_once(':').map_or(info, |(user, _)| user))
        .filter(|user| !user.is_empty())
        .map(percent_decode);
    Some((user, server.to_ascii_lowercase()))
}

/// The server (with its port) of an HTTPS address, in lower case.
pub(crate) fn url_host(url: &str) -> Option<String> {
    url_parts(url).map(|(_, server)| server)
}

/// The account an HTTPS address names, like `maya` in `https://maya@github.com/o/r`.
pub(crate) fn url_user(url: &str) -> Option<String> {
    url_parts(url).and_then(|(user, _)| user)
}

/// Whether an HTTPS address has a password (or token) in it, after its user name.
pub(crate) fn url_has_password(url: &str) -> bool {
    url.get(8..).is_some_and(|rest| {
        rest.split(['/', '?', '#'])
            .next()
            .and_then(|authority| authority.rsplit_once('@'))
            .is_some_and(|(userinfo, _)| userinfo.contains(':'))
    })
}

/// `url` naming `user` as the account to sign in as (in place of any it named), or none.
/// None when it isn't an HTTPS address.
pub(crate) fn url_with_user(url: &str, user: Option<&str>) -> Option<String> {
    let (scheme, rest) = (url.get(..8)?, url.get(8..)?);
    if !scheme.eq_ignore_ascii_case("https://") {
        return None;
    }
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let (authority, tail) = rest.split_at(end);
    let server = authority
        .rsplit_once('@')
        .map_or(authority, |(_, server)| server);
    Some(match user {
        Some(user) => format!("{scheme}{}@{server}{tail}", percent_encode_user(user)),
        None => format!("{scheme}{server}{tail}"),
    })
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(hex) = text.get(i + 1..i + 3)
            && let Ok(byte) = u8::from_str_radix(hex, 16)
        {
            out.push(byte);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A user name as an address takes it: `@`, `:` and the like as `%40`, `%3A`.
fn percent_encode_user(user: &str) -> String {
    let mut out = String::new();
    for byte in user.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}
