//! Fixing what the setup check found (see `setup_check`).

use std::path::Path;

use crate::actions::support::LITERAL;
use crate::error::Result;
use crate::git::Git;

use super::{SetupFix, plural};

/// Put one check right.
pub(in crate::actions) fn fix_setup(git: &Git, workdir: &Path, fix: SetupFix) -> Result<String> {
    match fix {
        SetupFix::Ignore { patterns } => {
            let file = workdir.join(".gitignore");
            let mut text = std::fs::read_to_string(&file).unwrap_or_default();
            if !text.is_empty() && !text.ends_with('\n') {
                text.push('\n');
            }
            text.push_str(
                "\n# The engine's own folders, made on each computer (added by Tributary)\n",
            );
            for pattern in &patterns {
                text.push_str(pattern);
                text.push('\n');
            }
            std::fs::write(&file, text).map_err(|e| format!("Couldn't write .gitignore: {e}"))?;
            Ok(format!(
                "Added {} to .gitignore: commit it to share it",
                plural(patterns.len(), "folder")
            ))
        }
        SetupFix::Untrack { folders } => {
            let mut args = vec!["rm", "-r", "--cached", "--quiet", "--ignore-unmatch", "--"];
            args.extend(folders.iter().map(String::as_str));
            git.run_with_env(&args, &LITERAL)?;
            Ok(format!(
                "Stopped tracking {}: they're still on disk, and the next commit takes them out of the repository",
                plural(folders.len(), "folder")
            ))
        }
        SetupFix::Track { patterns } => {
            crate::actions::lfs::track_with_lfs(git, patterns, Vec::new())
        }
        SetupFix::Lockable { patterns } => {
            let file = workdir.join(".gitattributes");
            let text = std::fs::read_to_string(&file).unwrap_or_default();
            let text = with_lockable(&text, &patterns);
            std::fs::write(&file, text)
                .map_err(|e| format!("Couldn't write .gitattributes: {e}"))?;
            Ok(format!(
                "Made {} lockable: commit .gitattributes to share it",
                patterns.join(", ")
            ))
        }
        SetupFix::TextAuto => {
            let file = workdir.join(".gitattributes");
            let text = std::fs::read_to_string(&file).unwrap_or_default();
            // First, so the lines after it (Git LFS's) still apply to their files.
            std::fs::write(&file, format!("* text=auto\n{text}"))
                .map_err(|e| format!("Couldn't write .gitattributes: {e}"))?;
            Ok("Text files' line endings are now the same for everyone: commit .gitattributes to share it".into())
        }
        SetupFix::LongPaths => {
            git.run(&["config", "--local", "core.longpaths", "true"])?;
            Ok("Turned long paths on in this repository".into())
        }
        SetupFix::InstallLfs => {
            git.run(&["lfs", "install", "--local"])?;
            Ok("Set up Git LFS in this repository".into())
        }
    }
}

/// .gitattributes with `lockable` added to each of `patterns`' lines (or a new Git LFS line
/// for a pattern it doesn't have).
pub fn with_lockable(text: &str, patterns: &[String]) -> String {
    let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
    for pattern in patterns {
        let found = lines
            .iter_mut()
            .rfind(|line| line.split_whitespace().next() == Some(pattern.as_str()));
        match found {
            Some(line) if line.split_whitespace().any(|word| word == "lockable") => {}
            Some(line) => line.push_str(" lockable"),
            None => lines.push(format!(
                "{pattern} filter=lfs diff=lfs merge=lfs -text lockable"
            )),
        }
    }
    let mut text = lines.join("\n");
    text.push('\n');
    text
}
