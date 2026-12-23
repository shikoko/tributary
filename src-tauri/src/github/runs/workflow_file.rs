//! A workflow file's jobs, as it was at the commit, and a run's jobs grouped by the job of
//! the file each ran for (a matrix job's together).

use std::collections::HashSet;

use yaml_rust2::{Yaml, YamlLoader};

use crate::ci::{Job, JobGroup};

/// A job of a workflow file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FileJob {
    /// Its id, the key under `jobs:`.
    pub id: String,
    /// Its `name:` as written, with any `${{ }}` expressions in it.
    pub name: Option<String>,
    /// The ids of the jobs it waits for.
    pub needs: Vec<String>,
    /// It runs once for each combination of a matrix.
    pub matrix: bool,
    /// It calls another workflow (`uses:`), whose jobs GitHub names "This / that".
    pub calls: bool,
}

/// A workflow file's `name:`, when it has one.
pub(crate) fn file_name(text: &str) -> Option<String> {
    let documents = YamlLoader::load_from_str(text).ok()?;
    let name = documents.first()?["name"].as_str()?.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

/// The jobs of a workflow file, in its order (none when it can't be read).
pub(crate) fn file_jobs(text: &str) -> Vec<FileJob> {
    let Ok(documents) = YamlLoader::load_from_str(text) else {
        return Vec::new();
    };
    let Some(jobs) = documents
        .first()
        .and_then(|document| document["jobs"].as_hash())
    else {
        return Vec::new();
    };
    jobs.iter()
        .filter_map(|(key, job)| {
            let needs = match &job["needs"] {
                Yaml::String(one) => vec![one.clone()],
                Yaml::Array(many) => many
                    .iter()
                    .filter_map(|need| need.as_str().map(str::to_owned))
                    .collect(),
                _ => Vec::new(),
            };
            Some(FileJob {
                id: key.as_str()?.to_owned(),
                name: job["name"].as_str().map(str::to_owned),
                needs,
                matrix: !job["strategy"]["matrix"].is_badvalue(),
                calls: job["uses"].as_str().is_some(),
            })
        })
        .collect()
}

/// The text of `name` between its `${{ }}` expressions: "Analyze (${{ matrix.language }})"
/// is "Analyze (" and ")".
pub(super) fn literal_parts(name: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut rest = name;
    while let Some(start) = rest.find("${{") {
        parts.push(&rest[..start]);
        rest = match rest[start..].find("}}") {
            Some(end) => &rest[start + end + 2..],
            None => "",
        };
    }
    parts.push(rest);
    parts
}

/// Whether `text` is `parts` with something put between each: the first part at its start,
/// the last at its end, and the others in order between.
pub(super) fn fits(parts: &[&str], text: &str) -> bool {
    let (Some(first), Some(last)) = (parts.first(), parts.last()) else {
        return false;
    };
    let Some(mut rest) = text.strip_prefix(first) else {
        return false;
    };
    if parts.len() == 1 {
        return rest.is_empty();
    }
    for part in &parts[1..parts.len() - 1] {
        match rest.get(1..).and_then(|after| after.find(part)) {
            Some(at) => rest = &rest[1 + at + part.len()..],
            None => return false,
        }
    }
    rest.len() > last.len() && rest.ends_with(last)
}

/// Whether `rest` is a number after a dash, like "-1": Forgejo numbers a matrix's jobs after
/// the first when their `name:` says nothing of the matrix.
fn numbered(rest: &str) -> bool {
    rest.strip_prefix('-')
        .is_some_and(|number| !number.is_empty() && number.bytes().all(|c| c.is_ascii_digit()))
}

/// How closely the site's name for a job, `job`, matches a job of the workflow file (None: not
/// at all). A name written out matches best, then one with more of its text written out:
/// a name that's all expression ("${{ matrix.name }}") matches any job, so it's the last
/// one asked.
fn matches(file: &FileJob, job: &str) -> Option<usize> {
    let written = file.name.as_deref().unwrap_or(&file.id);
    if written.contains("${{") {
        let parts = literal_parts(written);
        return fits(&parts, job).then(|| parts.iter().map(|part| part.len()).sum());
    }
    let matrix = || {
        file.matrix
            && job.strip_prefix(written).is_some_and(|rest| {
                (rest.starts_with(" (") && rest.ends_with(')')) || numbered(rest)
            })
    };
    let called = || file.calls && job.starts_with(&format!("{written} / "));
    if job == written {
        Some(usize::MAX)
    } else if matrix() || called() {
        Some(written.len())
    } else {
        None
    }
}

/// What to call a job of the workflow file: its name without its expressions (and the
/// brackets left empty), or its id.
fn shown_name(file: &FileJob) -> String {
    let Some(name) = &file.name else {
        return file.id.clone();
    };
    let plain = literal_parts(name)
        .concat()
        .replace("()", "")
        .replace("[]", "");
    let plain = plain.trim().trim_end_matches([' ', '-', ':', '/']).trim();
    if plain.is_empty() {
        file.id.clone()
    } else {
        plain.to_owned()
    }
}

/// The run's jobs in groups, one for each job of its workflow file (in the file's order, a
/// matrix job's jobs together, none while it waits), with the groups each waits for.
/// Jobs the file doesn't name (no file, or a dynamic workflow) group by the name before
/// their brackets ("Analyze (rust)" with "Analyze (python)").
pub(crate) fn groups(file: &[FileJob], jobs: Vec<Job>) -> Vec<JobGroup> {
    let mut groups: Vec<JobGroup> = file
        .iter()
        .map(|job| JobGroup {
            key: job.id.clone(),
            name: shown_name(job),
            needs: job.needs.clone(),
            matrix: job.matrix,
            jobs: Vec::new(),
        })
        .collect();
    for job in jobs {
        let best = file
            .iter()
            .enumerate()
            .filter_map(|(index, file_job)| matches(file_job, &job.name).map(|how| (how, index)))
            // The closest match, and of those the first in the file.
            .max_by(|(a, i), (b, j)| a.cmp(b).then(j.cmp(i)));
        if let Some((_, index)) = best {
            groups[index].jobs.push(job);
            continue;
        }
        let family = job
            .name
            .split_once(" (")
            .filter(|(_, rest)| rest.ends_with(')'))
            .map(|(name, _)| name.to_owned());
        let key = format!("job:{}", family.as_deref().unwrap_or(&job.name));
        match groups.iter_mut().find(|group| group.key == key) {
            Some(group) => {
                group.matrix = true;
                group.jobs.push(job);
            }
            None => groups.push(JobGroup {
                key,
                name: family.unwrap_or_else(|| job.name.clone()),
                needs: Vec::new(),
                matrix: false,
                jobs: vec![job],
            }),
        }
    }
    let keys: HashSet<String> = groups.iter().map(|group| group.key.clone()).collect();
    for group in &mut groups {
        // Several jobs show together, a matrix or not.
        group.matrix |= group.jobs.len() > 1;
        // Needs that name no job of the file (a typo) aren't drawn.
        group.needs.retain(|need| keys.contains(need));
    }
    groups
}
