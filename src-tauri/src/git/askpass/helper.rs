//! The helper's side of asking: Tributary started again by git or ssh, which hands the
//! question to the running app and prints its answer (see `askpass`).

use std::ffi::OsStr;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use super::VARIABLE;
use super::server::{MOST, Request, answer_in};
use crate::git::Git;

static HELPER: OnceLock<PathBuf> = OnceLock::new();

/// Start `program` as the helper, rather than this program (for tests, whose program isn't
/// Tributary).
pub fn use_helper(program: impl Into<PathBuf>) {
    let _ = HELPER.set(program.into());
}

/// The helper, as git (or ssh) runs it: this program, by its path where git runs. In the
/// Flatpak, git runs outside the sandbox, so it's a script that starts this program in it.
pub(super) fn helper_program(git: &Git) -> Option<String> {
    if let Some(program) = HELPER.get() {
        return git.path_arg(program).ok();
    }
    let program = std::env::current_exe().ok()?;
    if crate::host::in_flatpak() {
        let app = std::env::var("FLATPAK_ID").ok()?;
        return flatpak_helper(&std::env::temp_dir(), &app, &program)
            .ok()
            .map(|script| script.display().to_string());
    }
    git.path_arg(&program).ok()
}

/// The Flatpak's helper, in `folder` (which the computer sees at the same path): a script
/// that starts `program` in app `app`'s sandbox, where it can reach the app.
pub(super) fn flatpak_helper(folder: &Path, app: &str, program: &Path) -> std::io::Result<PathBuf> {
    let script = folder.join("tributary-askpass");
    let text = flatpak_script(app, program);
    if std::fs::read_to_string(&script).ok().as_deref() != Some(text.as_str()) {
        std::fs::create_dir_all(folder)?;
        std::fs::write(&script, text)?;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755))?;
    }
    Ok(script)
}

pub(super) fn flatpak_script(app: &str, program: &Path) -> String {
    let quote = |text: &str| format!("'{}'", text.replace('\'', r"'\''"));
    format!(
        "#!/bin/sh\n\
         # Asks Tributary for a password git or ssh needs (src-tauri/src/git/askpass.rs).\n\
         TRIBUTARY_ASKER=$PPID exec flatpak run --command={} {} \"$@\"\n",
        quote(&program.display().to_string()),
        quote(app)
    )
}

/// When Tributary was started by git or ssh to ask something (see the top): asks the
/// running app, prints the answer for git or ssh, and gives the exit code to end with
/// (0 for an answer). None when it wasn't started for that, to start as usual.
pub fn helper() -> Option<i32> {
    let value = std::env::var_os(VARIABLE)?;
    let prompt = std::env::args_os()
        .skip(1)
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join(" ");
    let style = std::env::var("SSH_ASKPASS_PROMPT").ok();
    // Who's asking: ssh (or git), which started this. The Flatpak's script says, as this
    // runs in the sandbox, which has process ids of its own.
    let asker = std::env::var("TRIBUTARY_ASKER")
        .ok()
        .and_then(|id| id.parse().ok())
        .or_else(parent_id);
    let Some(answer) = ask_app(&value, &prompt, style.as_deref(), asker) else {
        return Some(1);
    };
    let mut out = std::io::stdout().lock();
    let written = out
        .write_all(answer.as_bytes())
        .and_then(|()| out.write_all(b"\n"))
        .and_then(|()| out.flush());
    Some(if written.is_ok() { 0 } else { 1 })
}

/// The process that started this one.
fn parent_id() -> Option<u32> {
    #[cfg(unix)]
    return Some(std::os::unix::process::parent_id());
    #[cfg(not(unix))]
    None
}

/// The running app's answer to `prompt`, through the connection `value` names: None when
/// there's none (cancelled, or the app can't be reached).
pub(super) fn ask_app(
    value: &OsStr,
    prompt: &str,
    style: Option<&str>,
    asker: Option<u32>,
) -> Option<String> {
    let value = value.to_str()?;
    let (port, key) = value.split_once(':')?;
    let port: u16 = port.parse().ok()?;
    let mut stream = TcpStream::connect_timeout(
        &SocketAddr::from((Ipv4Addr::LOCALHOST, port)),
        Duration::from_secs(5),
    )
    .ok()?;
    let request = Request {
        key: key.to_owned(),
        prompt: prompt.to_owned(),
        asker,
        style: style.map(str::to_owned),
    };
    writeln!(stream, "{}", serde_json::to_string(&request).ok()?).ok()?;
    stream.flush().ok()?;
    let mut line = String::new();
    BufReader::new(stream.take(MOST))
        .read_line(&mut line)
        .ok()?;
    answer_in(&line)
}
