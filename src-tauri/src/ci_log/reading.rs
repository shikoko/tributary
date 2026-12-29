//! Reading the sites' logs: GitHub Actions', Forgejo's and Gitea's Actions', GitLab Runner's and Bitbucket
//! Pipelines', and what each of their lines is.

use crate::github::CheckState;

use super::{LogLine, LogLineKind, LogStep, MOST_LINES, seconds};

/// What a terminal shows of a line that redraws itself with carriage returns: its last part.
pub(super) fn last_drawn(line: &str) -> &str {
    line.trim_end_matches('\r')
        .rsplit('\r')
        .find(|part| !part.is_empty())
        .unwrap_or("")
}

/// `text` without its terminal escapes (colours, clearing the line).
pub(super) fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            } else {
                chars.next();
            }
        } else if c != '\r' {
            out.push(c);
        }
    }
    out
}

/// Whether `text` starts with `word` as a word of its own (not "errors").
fn starts_with_word(text: &str, word: &str) -> bool {
    text.get(..word.len())
        .is_some_and(|start| start.eq_ignore_ascii_case(word))
        && !text[word.len()..]
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// Errors and warnings, as compilers and test runners write them.
pub(super) fn kind_of(text: &str) -> LogLineKind {
    let start = text.trim_start();
    if starts_with_word(start, "error")
        || starts_with_word(start, "fatal")
        || text.contains(": error:")
        || text.contains(": error ")
        || text.contains(": error[")
    {
        LogLineKind::Error
    } else if starts_with_word(start, "warning")
        || text.contains(": warning:")
        || text.contains(": warning ")
    {
        LogLineKind::Warning
    } else {
        LogLineKind::Plain
    }
}

/// The last [`MOST_LINES`] of `lines`, and whether any were left out.
fn tail(mut lines: Vec<LogLine>) -> (Vec<LogLine>, bool) {
    // Blank lines at the end say nothing.
    while lines.last().is_some_and(|line| line.text.trim().is_empty()) {
        lines.pop();
    }
    let cut = lines.len() > MOST_LINES;
    if cut {
        lines.drain(..lines.len() - MOST_LINES);
    }
    (lines, cut)
}

/// When a line was written, in seconds, and the line, where each starts with that.
fn stamped(raw: &str) -> (Option<i64>, &str) {
    let raw = raw.trim_start_matches('\u{feff}');
    match raw.split_once(' ') {
        Some((stamp, text)) if stamp.len() >= 20 && stamp.ends_with('Z') => (seconds(stamp), text),
        _ => (None, raw),
    }
}

/// The lines of a GitHub Actions job's log written between `window`'s seconds (its failed
/// step's start and end), or all of them; the end of them.
///
/// Each line starts with when it was written; GitHub marks errors with `##[error]`, and
/// each command a step runs with `##[group]Run …` (its lines inside, up to `##[endgroup]`).
pub(crate) fn github_lines(log: &str, window: Option<(i64, i64)>) -> (Vec<LogLine>, bool) {
    lines_within(log, window, github_line)
}

/// The lines of `log` written between `window`'s seconds, or all of them, as `read` reads
/// each; the end of them.
fn lines_within(
    log: &str,
    window: Option<(i64, i64)>,
    read: fn(&str) -> Option<LogLine>,
) -> (Vec<LogLine>, bool) {
    let mut lines = Vec::new();
    let mut inside = window.is_none();
    for raw in log.lines() {
        let (stamp, text) = stamped(raw);
        if let (Some(at), Some((from, to))) = (stamp, window) {
            inside = at >= from && at <= to;
        }
        if inside && let Some(line) = read(text) {
            lines.push(line);
        }
    }
    // Nothing in the step's time (its times and the log's don't agree): the whole log.
    if lines.is_empty() && window.is_some() {
        return lines_within(log, None, read);
    }
    tail(lines)
}

fn github_line(text: &str) -> Option<LogLine> {
    let text = last_drawn(text);
    if let Some(rest) = text.strip_prefix("##[") {
        let (tag, rest) = rest.split_once(']')?;
        let rest = plain(rest);
        let kind = match tag {
            "group" => LogLineKind::Command,
            "error" => LogLineKind::Error,
            "warning" => LogLineKind::Warning,
            "endgroup" | "debug" => return None,
            _ => kind_of(&rest),
        };
        return Some(LogLine { text: rest, kind });
    }
    if let Some(rest) = text.strip_prefix("[command]") {
        return Some(LogLine {
            text: plain(rest),
            kind: LogLineKind::Command,
        });
    }
    let text = plain(text);
    Some(LogLine {
        kind: kind_of(&text),
        text,
    })
}

/// The lines of a Forgejo Actions job's log, or of one step's part of it; the end of them.
///
/// Its runner writes them as GitHub's does (see [`github_lines`]), except that an error or a
/// warning stays as its step wrote it (`::error file=app.ts,line=3::It broke`), as a group
/// does (`::group::Install`), and that the runner marks its own errors (`⚙️ [runner]: RUN exit status 3`).
pub(crate) fn forgejo_lines(log: &str) -> (Vec<LogLine>, bool) {
    tail(
        log.lines()
            .filter_map(|raw| forgejo_line(stamped(raw).1))
            .collect(),
    )
}

/// How Forgejo's runner starts an error of its own.
const RUNNERS_ERROR: &str = "\u{2699}\u{fe0f} [runner]:";

fn forgejo_line(text: &str) -> Option<LogLine> {
    let shown = last_drawn(text);
    if let Some((command, said)) = shown
        .strip_prefix("::")
        .and_then(|rest| rest.split_once("::"))
    {
        let kind = match command.split(' ').next().unwrap_or_default() {
            "error" => LogLineKind::Error,
            "warning" => LogLineKind::Warning,
            "notice" => LogLineKind::Plain,
            // A command and its lines, as Gitea's runner writes them.
            "group" => LogLineKind::Command,
            "endgroup" | "debug" => return None,
            _ => return github_line(text),
        };
        return Some(LogLine {
            text: plain(said),
            kind,
        });
    }
    let mut line = github_line(text)?;
    if line.text.starts_with(RUNNERS_ERROR) {
        line.kind = LogLineKind::Error;
    }
    Some(line)
}

/// The lines of a Gitea Actions job's log written between `window`'s seconds (its failed
/// step's start and end), or all of them; the end of them.
///
/// Its runner writes them as Forgejo's does, except that it says a step failed with a cross
/// (`❌  Failure - Main Compile`).
pub(crate) fn gitea_lines(log: &str, window: Option<(i64, i64)>) -> (Vec<LogLine>, bool) {
    lines_within(log, window, |text| {
        let mut line = forgejo_line(text)?;
        if line.text.trim_start().starts_with('\u{274c}') {
            line.kind = LogLineKind::Error;
        }
        Some(line)
    })
}

/// What to call a GitLab job section, by its name (GitLab Runner's own), or its heading.
fn section_name(name: &str, heading: &str) -> String {
    let known = match name {
        "prepare_executor" => "Prepare the executor",
        "prepare_script" => "Prepare the environment",
        "get_sources" => "Get the sources",
        "restore_cache" => "Restore the cache",
        "download_artifacts" => "Download artifacts",
        "step_script" => "Script",
        "after_script" => "After script",
        "archive_cache" | "archive_cache_on_failure" => "Save the cache",
        "upload_artifacts_on_success" | "upload_artifacts_on_failure" => "Upload artifacts",
        "cleanup_file_variables" => "Clean up",
        _ => "",
    };
    if !known.is_empty() {
        known.to_owned()
    } else if !heading.trim().is_empty() {
        heading.trim().to_owned()
    } else {
        let words = name.replace('_', " ");
        let mut chars = words.chars();
        chars
            .next()
            .map(|first| first.to_uppercase().chain(chars).collect())
            .unwrap_or_default()
    }
}

/// A failed GitLab job's sections as its steps (the one with the first error, or the last,
/// as the failed one), that step's name, and the end of its log.
///
/// GitLab Runner marks each section with `section_start:<time>:<name>` and
/// `section_end:<time>:<name>`, followed by a carriage return and its heading.
pub(crate) fn gitlab_log(trace: &str) -> (Vec<LogStep>, Option<String>, Vec<LogLine>, bool) {
    let mut steps: Vec<LogStep> = Vec::new();
    let mut lines = Vec::new();
    let mut failed: Option<usize> = None;
    for raw in trace.lines() {
        if let Some(at) = raw.find("section_start:") {
            let marker = &raw[at + "section_start:".len()..];
            let (_, rest) = marker.split_once(':').unwrap_or(("", marker));
            let name: String = rest
                .chars()
                .take_while(|c| !matches!(c, '[' | '\r' | '\u{1b}'))
                .collect();
            let heading = plain(last_drawn(rest));
            steps.push(LogStep {
                name: section_name(&name, &heading),
                state: Some(CheckState::Success),
                started_at: None,
                finished_at: None,
            });
            continue;
        }
        // A section's end, maybe with what was written after it on the same line.
        let text = plain(last_drawn(raw));
        if raw.contains("section_end:") && (text.is_empty() || text.contains("section_end:")) {
            continue;
        }
        let kind = kind_of(&text);
        if kind == LogLineKind::Error && failed.is_none() && !steps.is_empty() {
            failed = Some(steps.len() - 1);
        }
        lines.push(LogLine { text, kind });
    }
    let failed = failed.or(steps.len().checked_sub(1));
    if let Some(index) = failed {
        steps[index].state = Some(CheckState::Failure);
    }
    let step = failed.map(|index| steps[index].name.clone());
    let (lines, cut) = tail(lines);
    (steps, step, lines, cut)
}

/// A Bitbucket Pipelines step's commands as its steps (after "Build setup", which clones the
/// repository), the one it stopped at when the step failed or was stopped (`ended`: the last
/// one it got to, marked as the step was), that step's name, and the end of the log from
/// where that command started.
///
/// Pipelines writes each command it runs as `+ <command>`, as `bash -x` does, then what the
/// command wrote; the commands are the step's `script`, in order.
pub(crate) fn bitbucket_log(
    log: &str,
    commands: &[String],
    ended: Option<CheckState>,
) -> (Vec<LogStep>, Option<String>, Vec<LogLine>, bool) {
    let failed = matches!(ended, Some(CheckState::Failure | CheckState::Cancelled));
    let first_line = |command: &str| command.lines().next().unwrap_or_default().trim().to_owned();
    let names: Vec<String> = commands.iter().map(|command| first_line(command)).collect();
    let mut steps: Vec<LogStep> = std::iter::once("Build setup".to_owned())
        .chain(names.iter().cloned())
        .map(|name| LogStep {
            name,
            state: None,
            started_at: None,
            finished_at: None,
        })
        .collect();
    let mut lines = Vec::new();
    // Where each command's lines start, once it has.
    let mut starts: Vec<Option<usize>> = vec![None; names.len()];
    let mut next = 0;
    for raw in log.lines() {
        let text = plain(last_drawn(raw));
        // A pipe is written as its `pipe: …` line, without the `+ `.
        let traced = text
            .strip_prefix("+ ")
            .or_else(|| text.starts_with("pipe: ").then_some(text.as_str()));
        if let Some(traced) = traced {
            let traced = traced.trim();
            if let Some(found) = (next..names.len()).find(|&index| names[index] == traced) {
                starts[found] = Some(lines.len());
                next = found + 1;
            }
            lines.push(LogLine {
                text,
                kind: LogLineKind::Command,
            });
            continue;
        }
        let kind = kind_of(&text);
        lines.push(LogLine { text, kind });
    }
    // The last command it got to (its index in `steps`): "Build setup" (0) when it got to
    // none, or the last command when none can be told apart in the log.
    let last = match starts.iter().rposition(Option::is_some) {
        Some(index) => index + 1,
        None if failed && !log.contains("\n+ ") && !log.starts_with("+ ") => names.len(),
        None => 0,
    };
    for (index, step) in steps.iter_mut().enumerate() {
        step.state = match index.cmp(&last) {
            _ if !failed => Some(CheckState::Success),
            std::cmp::Ordering::Less => Some(CheckState::Success),
            std::cmp::Ordering::Equal => ended,
            std::cmp::Ordering::Greater => None,
        };
    }
    let step = failed.then(|| steps[last].name.clone());
    let from = match last.checked_sub(1) {
        Some(index) if failed => starts[index].unwrap_or(0),
        _ => 0,
    };
    let (lines, cut) = tail(lines.split_off(from));
    (steps, step, lines, cut)
}
