//! Why a check failed or was cancelled, without leaving the app: its job's steps, and the
//! end of the log of the step it stopped at, from GitHub Actions, GitLab, Bitbucket
//! Pipelines, Forgejo Actions or Gitea Actions. And running that one job again (on Bitbucket, its whole
//! pipeline).

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use crate::error::Result;
use crate::github::CheckState;
use crate::site::{CheckSite, on_site, site_of};

mod reading;

pub(crate) use reading::{bitbucket_log, forgejo_lines, gitea_lines, github_lines, gitlab_log};

/// At most this many lines of a log are sent: the end of it, where it failed.
const MOST_LINES: usize = 200;

/// A failed (or cancelled) check's job: its steps, and the end of the log of the one it
/// stopped at.
#[derive(Debug, Clone, Default, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CheckLog {
    /// The job's steps, in order (a GitLab job's sections).
    pub steps: Vec<LogStep>,
    /// The step the lines are from: the one that failed, or the one it was on when it was
    /// cancelled.
    pub step: Option<String>,
    /// The end of that step's log (the job's, when the step's can't be told apart).
    pub lines: Vec<LogLine>,
    /// Lines before these were left out.
    pub cut: bool,
    /// Why there's no log, when there isn't one: to sign in, or that it's on another site.
    pub missing: Option<String>,
    /// The job can be run again from here.
    pub can_rerun: bool,
    /// Signed in to its site: when it can't be run again even so, it's up to the site.
    pub signed_in: bool,
}

/// A step of a job.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LogStep {
    pub name: String,
    /// None when it was skipped.
    pub state: Option<CheckState>,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
}

/// A line of a log, without its colours, and what kind of line it is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LogLine {
    pub text: String,
    pub kind: LogLineKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum LogLineKind {
    Plain,
    /// A command the step ran ("Run python check.py").
    Command,
    Error,
    Warning,
}

/// Check `url`'s job: its steps, and the end of the log of the step it stopped at.
pub async fn check_log(path: &Path, url: String) -> Result<CheckLog> {
    let site = site_of(path).await?;
    let log = on_site!(&site, site => site.check_log(&url).await)?;
    Ok(CheckLog {
        signed_in: site.signed_in(),
        ..log
    })
}

/// Run check `url`'s job again.
pub async fn rerun_job(path: &Path, url: String) -> Result<String> {
    let site = site_of(path).await?;
    let said = on_site!(&site, site => site.rerun_job(&url).await)?;
    crate::ci::forget_states(path);
    Ok(said)
}

/// The step a job stopped at: the one that failed, or else the one it was on when it was
/// cancelled (GitHub marks that one cancelled, and skips the ones after it).
pub(crate) fn stopped_at(steps: &[LogStep]) -> Option<&LogStep> {
    let with = |state| steps.iter().find(|step| step.state == Some(state));
    with(CheckState::Failure).or_else(|| with(CheckState::Cancelled))
}

/// A check run by another app: its log is on its own page.
pub(crate) fn elsewhere(what: &str) -> CheckLog {
    CheckLog {
        missing: Some(format!(
            "This check wasn't run by {what}, so its log is on its own page."
        )),
        ..CheckLog::default()
    }
}

/// The id of a GitHub Actions job, from its page's address, if it's one of `full_name`'s
/// (`https://github.com/<full_name>/actions/runs/<run>/job/<job>`).
pub(crate) fn github_job(url: &str, full_name: &str) -> Option<u64> {
    let rest = url.strip_prefix("https://github.com/")?;
    let (repo, rest) = rest.split_at_checked(full_name.len())?;
    if !repo.eq_ignore_ascii_case(full_name) {
        return None;
    }
    let (_, job) = rest.strip_prefix("/actions/runs/")?.split_once("/job/")?;
    number_at_start(job)
}

/// The id of a GitLab job, from its page's address on `host`
/// (`https://<host>/<project>/-/jobs/<job>`).
pub(crate) fn gitlab_job(url: &str, host: &str) -> Option<u64> {
    let rest = url.strip_prefix("https://")?.strip_prefix(host)?;
    let (_, job) = rest.strip_prefix('/')?.split_once("/-/jobs/")?;
    number_at_start(job)
}

fn number_at_start(text: &str) -> Option<u64> {
    let digits: String = text.chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}

/// An RFC 3339 time (`2026-11-15T17:00:07.123Z`, or with an offset) in seconds since 1970.
pub(crate) fn seconds(time: &str) -> Option<i64> {
    let number = |range: std::ops::Range<usize>| time.get(range)?.parse::<i64>().ok();
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    let (hour, minute, second) = (number(11..13)?, number(14..16)?, number(17..19)?);
    if time.get(4..5)? != "-" || !matches!(time.get(10..11)?, "T" | "t" | " ") {
        return None;
    }
    // After the seconds: a fraction, then Z or an offset.
    let zone = time[19..].trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let offset = match zone {
        "Z" | "z" | "" => 0,
        _ => {
            let sign = match zone.get(0..1)? {
                "+" => 1,
                "-" => -1,
                _ => return None,
            };
            let hours: i64 = zone.get(1..3)?.parse().ok()?;
            let minutes: i64 = zone.get(4..6)?.parse().ok()?;
            sign * (hours * 3600 + minutes * 60)
        }
    };
    // Days since 1970 of the date (Howard Hinnant's days_from_civil).
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let of_era = year - era * 400;
    let of_year = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let of_cycle = of_era * 365 + of_era / 4 - of_era / 100 + of_year;
    let days = era * 146_097 + of_cycle - 719_468;
    Some(days * 86_400 + hour * 3600 + minute * 60 + second - offset)
}

#[cfg(test)]
mod tests;
