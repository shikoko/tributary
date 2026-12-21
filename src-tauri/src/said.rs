//! Words for the person using the app, as a phrase's key in the interface's
//! `src/i18n/locales/en.json` and the values of its placeholders, so the interface can show
//! them in the language in use. Their English (for the messages Rust gives back, the logs and
//! the tests) comes from the same file.

use std::collections::{BTreeMap, HashMap};
use std::fmt;
use std::sync::LazyLock;

use serde::Serialize;
use ts_rs::TS;

/// English's phrases, by key (none if en.json can't be read, which a test rules out).
static ENGLISH: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../src/i18n/locales/en.json")).unwrap_or_default()
});

/// What fills a placeholder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(untagged)]
pub enum SaidValue {
    /// Words as they are: a branch's name, a commit's summary.
    Text(String),
    /// A number. `count` also picks the phrase's plural form.
    Number(u64),
    /// Another phrase, shown in the same language: "3 files" in "Staged 3 files".
    Phrase(Box<Said>),
}

/// A phrase from en.json, with its placeholders' values.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct Said {
    /// Its key (for a phrase with plural forms, the part before `_one`).
    pub key: String,
    /// Its placeholders' values, by name.
    pub values: BTreeMap<String, SaidValue>,
}

impl Said {
    /// The phrase `key`, before its placeholders are given.
    pub fn new(key: &str) -> Self {
        Said {
            key: key.to_owned(),
            values: BTreeMap::new(),
        }
    }

    /// The same, with `value` for its placeholder `name`.
    pub fn with(mut self, name: &str, value: impl Into<SaidValue>) -> Self {
        self.values.insert(name.to_owned(), value.into());
        self
    }

    /// Its words in English, as the interface writes them: the plural form for `count`
    /// (English's "one" for 1, "other" for any other number), each placeholder filled in.
    pub fn english(&self) -> String {
        let text = self.text();
        debug_assert!(
            text.is_some(),
            "en.json has no phrase {}: add it, or fix the key",
            self.key
        );
        let Some(text) = text else {
            return self.key.clone();
        };
        fill(text, |name| {
            self.values.get(name).map(|value| value.english(name))
        })
    }

    /// The phrase's English before its placeholders are filled in.
    fn text(&self) -> Option<&'static str> {
        let form = match self.values.get("count") {
            Some(SaidValue::Number(1)) => Some("one"),
            Some(SaidValue::Number(_)) => Some("other"),
            _ => None,
        };
        form.and_then(|form| ENGLISH.get(&format!("{}_{form}", self.key)))
            .or_else(|| ENGLISH.get(&self.key))
            .map(String::as_str)
    }
}

impl fmt::Display for Said {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.english())
    }
}

impl SaidValue {
    /// Its English, as placeholder `name`: the interface groups the thousands of a count only.
    fn english(&self, name: &str) -> String {
        match self {
            SaidValue::Text(text) => text.clone(),
            SaidValue::Number(number) if name == "count" => grouped(*number),
            SaidValue::Number(number) => number.to_string(),
            SaidValue::Phrase(said) => said.english(),
        }
    }
}

impl From<String> for SaidValue {
    fn from(text: String) -> Self {
        SaidValue::Text(text)
    }
}

impl From<&str> for SaidValue {
    fn from(text: &str) -> Self {
        SaidValue::Text(text.to_owned())
    }
}

impl From<usize> for SaidValue {
    fn from(number: usize) -> Self {
        SaidValue::Number(number as u64)
    }
}

impl From<u32> for SaidValue {
    fn from(number: u32) -> Self {
        SaidValue::Number(u64::from(number))
    }
}

impl From<u64> for SaidValue {
    fn from(number: u64) -> Self {
        SaidValue::Number(number)
    }
}

impl From<Said> for SaidValue {
    fn from(said: Said) -> Self {
        SaidValue::Phrase(Box::new(said))
    }
}

/// A phrase from en.json with its placeholders' values: `said!("done.pulledBranch", branch)`
/// takes `branch` for `{branch}`, `said!("done.pulledBranch", branch = name)` takes `name`.
macro_rules! said {
    ($key:literal $(, $name:ident $(= $value:expr)?)* $(,)?) => {
        $crate::said::Said::new($key)$(.with(stringify!($name), $crate::said::said!(@value $name $($value)?)))*
    };
    (@value $name:ident $value:expr) => {
        $value
    };
    (@value $name:ident) => {
        $name.to_owned()
    };
}
pub(crate) use said;

/// `text` with each `{name}` that `value` has a value for filled in.
fn fill(text: &str, value: impl Fn(&str) -> Option<String>) -> String {
    let mut filled = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('{') {
        filled.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let name_end = after
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
            .unwrap_or(after.len());
        match (
            after[name_end..].starts_with('}'),
            value(&after[..name_end]),
        ) {
            (true, Some(words)) => {
                filled.push_str(&words);
                rest = &after[name_end + 1..];
            }
            _ => {
                filled.push('{');
                rest = after;
            }
        }
    }
    filled.push_str(rest);
    filled
}

/// A number with its thousands apart, as the interface writes a count in English: "3,000".
fn grouped(number: u64) -> String {
    let digits = number.to_string();
    let mut grouped = String::with_capacity(digits.len() + digits.len() / 3);
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            grouped.push(',');
        }
        grouped.push(digit);
    }
    grouped
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_its_english_from_the_interfaces_phrases() {
        assert!(ENGLISH.len() > 100, "en.json didn't read as phrases by key");
        let name = "main";
        assert_eq!(
            said!("done.checkedOutName", name).english(),
            "Checked out main"
        );
        assert_eq!(
            said!("done.checkedOutName", name = "release/1.2").to_string(),
            "Checked out release/1.2"
        );
    }

    #[test]
    fn picks_the_plural_form_by_count_and_groups_the_thousands() {
        assert_eq!(said!("count.file", count = 1usize).english(), "1 file");
        assert_eq!(
            said!("count.file", count = 3000usize).english(),
            "3,000 files"
        );
        assert_eq!(said!("count.file", count = 0usize).english(), "0 files");
    }

    #[test]
    fn fills_a_placeholder_with_another_phrase() {
        let files = said!("count.file", count = 2usize);
        assert_eq!(said!("done.stagedFiles", files).english(), "Staged 2 files");
    }

    #[test]
    fn leaves_braces_without_a_value_as_they_are() {
        assert_eq!(
            fill("{a} and {b}", |name| (name == "a").then(|| "x".to_owned())),
            "x and {b}"
        );
        assert_eq!(
            fill("{ not a name } {", |_| Some("x".to_owned())),
            "{ not a name } {"
        );
    }

    #[test]
    fn reaches_the_interface_as_its_key_and_values() {
        let files = said!("count.file", count = 2usize);
        let json = serde_json::to_value(said!("done.stagedFiles", files)).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "key": "done.stagedFiles",
                "values": { "files": { "key": "count.file", "values": { "count": 2 } } }
            })
        );
    }

    /// Every key the code gives `said!` is a phrase en.json has, so none shows as its key.
    #[test]
    fn every_key_the_code_says_is_in_english() {
        let mut missing = Vec::new();
        let mut found = 0;
        let mut folders = vec![std::path::PathBuf::from(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/src"
        ))];
        while let Some(folder) = folders.pop() {
            for entry in std::fs::read_dir(&folder).unwrap().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    folders.push(path);
                    continue;
                }
                if path.extension().is_none_or(|extension| extension != "rs") {
                    continue;
                }
                let text = std::fs::read_to_string(&path).unwrap();
                for (at, _) in text.match_indices("said!(\"") {
                    let rest = &text[at + "said!(\"".len()..];
                    let key = &rest[..rest.find('"').unwrap()];
                    found += 1;
                    if !ENGLISH.contains_key(key) && !ENGLISH.contains_key(&format!("{key}_other"))
                    {
                        missing.push(format!("{}: {key}", path.display()));
                    }
                }
            }
        }
        assert!(found > 10, "found only {found} phrases");
        assert!(missing.is_empty(), "not in en.json: {missing:#?}");
    }
}
