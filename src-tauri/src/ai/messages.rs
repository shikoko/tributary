//! What the AI is asked for a commit message, and reading the message from its answer (see
//! `ai`).

use super::MessageStyle;
use super::staged::Staged;

/// What the AI is told to do.
pub(super) fn instructions(style: MessageStyle) -> String {
    let form = match style {
        MessageStyle::Repository => {
            "Write it the way the repository's recent commit summaries are written: the same tense, capitals, prefixes and length. Then, when the summary alone doesn't say enough, a blank line and a short description of what changed and why, in plain sentences, with no line breaks inside a paragraph."
        }
        MessageStyle::Conventional => {
            "Use the Conventional Commits form: type(scope): summary, where type is one of feat, fix, docs, style, refactor, perf, test, build, ci, chore or revert, and the scope is optional. Then, when the summary alone doesn't say enough, a blank line and a short description of what changed and why, in plain sentences, with no line breaks inside a paragraph."
        }
        MessageStyle::Summary => "Write only the summary line, with no description.",
    };
    format!(
        "You write git commit messages. You're given a repository's staged changes as a diff (shortened where it's long), the branch's name, and sometimes the repository's recent commit summaries and what the person has started writing.\n\n\
         The message starts with a summary line of at most 72 characters, in the imperative mood (\"Add\", \"Fix\"), saying what the commit does. {form}\n\n\
         Describe only what the changes show: don't invent reasons, issue numbers or names. If the person has started writing, keep their meaning. \
         Reply with the commit message alone: no quotes, no Markdown, no code fences, nothing before or after it."
    )
}

/// What the AI is given about the changes.
pub(super) fn prompt(
    staged: &Staged,
    branch: Option<&str>,
    recent: &[String],
    draft: &str,
) -> String {
    let mut text = String::new();
    if let Some(branch) = branch {
        text.push_str(&format!("Branch: {branch}\n\n"));
    }
    if !recent.is_empty() {
        text.push_str("The repository's recent commit summaries, newest first:\n");
        for summary in recent {
            text.push_str(&format!("- {summary}\n"));
        }
        text.push('\n');
    }
    if !draft.trim().is_empty() {
        text.push_str(&format!(
            "What the person has started writing:\n{}\n\n",
            draft.trim()
        ));
    }
    if !staged.left_out.is_empty() {
        text.push_str("Also staged, not text or in Git LFS (contents not shown):\n");
        for file in &staged.left_out {
            text.push_str(&format!("- {file}\n"));
        }
        text.push('\n');
    }
    if !staged.only_named.is_empty() {
        text.push_str("Also changed (not shown, to keep this short):\n");
        for file in &staged.only_named {
            text.push_str(&format!("- {file}\n"));
        }
        text.push('\n');
    }
    if staged.diff.is_empty() {
        text.push_str("No text changes are shown: write the message from the files' names.\n");
    } else {
        text.push_str("The staged changes:\n");
        text.push_str(&staged.diff);
    }
    text
}

/// The message in what the AI wrote: its summary and description, without fences, quotes
/// or a "Commit message:" before it.
pub(super) fn read_message(text: &str, style: MessageStyle) -> Option<(String, String)> {
    let mut text = text.trim();
    if let Some(fenced) = text.strip_prefix("```") {
        // The fence's first line may name a language.
        let inside = fenced.split_once('\n').map_or("", |(_, rest)| rest);
        text = inside.trim_end().trim_end_matches("```").trim();
    }
    let mut lines = text.lines().skip_while(|line| line.trim().is_empty());
    let mut summary = lines.next()?.trim();
    for lead in ["Commit message:", "Summary:", "Subject:"] {
        if let Some(rest) = summary.strip_prefix(lead) {
            summary = rest.trim();
        }
    }
    let summary = summary.trim_matches(['"', '`', '\'']).trim().to_owned();
    if summary.is_empty() {
        return None;
    }
    let description = match style {
        MessageStyle::Summary => String::new(),
        _ => {
            let rest: Vec<&str> = lines.collect();
            let rest = rest.join("\n");
            let rest = rest.trim();
            rest.strip_prefix("Description:")
                .unwrap_or(rest)
                .trim()
                .trim_end_matches(['"', '`'])
                .trim()
                .to_owned()
        }
    };
    Some((summary, description))
}
