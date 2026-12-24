use super::keys::ends;
use super::messages::{prompt, read_message};
use super::models::{gemini_version, pick, writes_chat, writes_gemini};
use super::staged::{Staged, cut, file_of, read_staged};
use super::*;

const LFS_DIFF: &str = "diff --git a/Art/hero.psd b/Art/hero.psd\nindex 1..2 100644\n--- a/Art/hero.psd\n+++ b/Art/hero.psd\n@@ -1,3 +1,3 @@\n version https://git-lfs.github.com/spec/v1\n-oid sha256:aaa\n+oid sha256:bbb\n";

#[test]
fn leaves_out_lfs_and_binary_files() {
    let diff = format!(
        "diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1 +1 @@\n-old\n+new\n{LFS_DIFF}diff --git a/logo.png b/logo.png\nnew file mode 100644\nBinary files /dev/null and b/logo.png differ\n"
    );
    // A new pointer shows its first line added.
    let new_pointer = "diff --git a/a.fbx b/a.fbx\nnew file mode 100644\n--- /dev/null\n+++ b/a.fbx\n@@ -0,0 +1,3 @@\n+version https://git-lfs.github.com/spec/v1\n+oid sha256:ccc\n+size 12\n";
    let staged = read_staged(&format!("{diff}{new_pointer}"));
    assert_eq!(staged.files, 1);
    assert!(staged.diff.contains("+new"));
    assert!(!staged.diff.contains("hero.psd"));
    assert_eq!(staged.left_out, ["Art/hero.psd", "logo.png", "a.fbx"]);
    assert!(!staged.shortened);
}

#[test]
fn a_changed_pointer_is_left_out_too() {
    // Only the oid changed: the pointer's first line is there, unchanged.
    let staged = read_staged(LFS_DIFF);
    assert_eq!(staged.left_out, ["Art/hero.psd"]);
    assert_eq!(staged.files, 0);
}

#[test]
fn cuts_long_changes_short() {
    let long: String = (0..2000).map(|n| format!("+line {n}\n")).collect();
    let part = format!(
        "diff --git a/big.txt b/big.txt\n--- a/big.txt\n+++ b/big.txt\n@@ -0,0 +1,2000 @@\n{long}"
    );
    let staged = read_staged(&part);
    assert!(staged.shortened);
    assert!(staged.diff.len() < MOST_PER_FILE + 100);
    assert!(
        staged
            .diff
            .ends_with("more lines of this file not shown)\n")
    );
    // Past the limit in all, files are only named.
    let many: String = (0..20)
        .map(|n| part.replace("big.txt", &format!("big{n}.txt")))
        .collect();
    let staged = read_staged(&many);
    assert!(staged.diff.len() < MOST_IN_ALL + MOST_PER_FILE + 100);
    assert!(!staged.only_named.is_empty());
    assert_eq!(staged.files as usize + staged.only_named.len(), 20);
}

#[test]
fn cuts_at_a_character_boundary() {
    let (kept, left) = cut("ééé\nééé\n", 9);
    assert_eq!(kept, "ééé\n");
    assert_eq!(left, 1);
}

#[test]
fn names_files_from_their_part() {
    assert_eq!(
        file_of("diff --git a/x y.txt b/x y.txt\n--- a/x y.txt\n+++ b/x y.txt\n"),
        "x y.txt"
    );
    assert_eq!(
        file_of("diff --git a/gone.txt b/gone.txt\n--- a/gone.txt\n+++ /dev/null\n"),
        "gone.txt"
    );
    assert_eq!(
        file_of("diff --git a/old b/new\nrename from old\nrename to new\n"),
        "new"
    );
    assert_eq!(
        file_of("diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n"),
        "run.sh"
    );
}

#[test]
fn reads_the_message_out_of_what_was_written() {
    let style = MessageStyle::Repository;
    assert_eq!(
        read_message("Add a welcome screen\n\nShows a short tour.\n", style),
        Some(("Add a welcome screen".into(), "Shows a short tour.".into()))
    );
    assert_eq!(
        read_message(
            "```text\nFix the login timeout\n\nWaits longer.\n```",
            style
        ),
        Some(("Fix the login timeout".into(), "Waits longer.".into()))
    );
    assert_eq!(
        read_message("Commit message: \"Fix typo\"", style),
        Some(("Fix typo".into(), String::new()))
    );
    assert_eq!(
        read_message("Fix typo\n\nIn the README.", MessageStyle::Summary),
        Some(("Fix typo".into(), String::new()))
    );
    assert_eq!(read_message("  \n ", style), None);
}

#[test]
fn picks_a_quick_model() {
    let models = |ids: &[&str]| -> Vec<AiModel> {
        ids.iter()
            .map(|id| AiModel {
                id: (*id).into(),
                name: (*id).into(),
            })
            .collect()
    };
    assert_eq!(
        pick(
            AiProvider::Anthropic,
            &models(&["big-opus", "mid-sonnet", "small-haiku"])
        )
        .as_deref(),
        Some("small-haiku")
    );
    assert_eq!(
        pick(AiProvider::Anthropic, &models(&["only-one"])).as_deref(),
        Some("only-one")
    );
    assert_eq!(
        pick(
            AiProvider::Openai,
            &models(&["gpt-9", "gpt-9-nano", "gpt-9-mini"])
        )
        .as_deref(),
        Some("gpt-9-mini")
    );
    assert_eq!(
        pick(
            AiProvider::Gemini,
            &models(&[
                "gemini-9-pro",
                "gemini-9-flash-preview",
                "gemini-9-flash-lite",
                "gemini-9-flash"
            ])
        )
        .as_deref(),
        Some("gemini-9-flash")
    );
    assert_eq!(pick(AiProvider::Local, &models(&[])), None);
}

#[test]
fn keeps_models_that_write() {
    assert!(writes_chat("gpt-9-mini"));
    assert!(writes_chat("o7"));
    assert!(!writes_chat("gpt-9-realtime"));
    assert!(!writes_chat("text-embedding-9"));
    assert!(!writes_chat("omni-moderation-latest"));
    assert!(writes_gemini("gemini-9-flash"));
    assert!(!writes_gemini("gemini-embedding-9"));
    assert_eq!(gemini_version("gemini-2.5-flash"), 2.5);
}

#[test]
fn reads_local_addresses() {
    assert_eq!(local_base("").ok().as_deref(), Some(LOCAL));
    assert_eq!(
        local_base("localhost:1234/v1/").ok().as_deref(),
        Some("http://localhost:1234/v1")
    );
    assert!(local_base("ftp://example.com").is_err());
    let endpoint = Endpoint::of(&AiSetup {
        provider: AiProvider::Local,
        model: String::new(),
        address: "http://127.0.0.1:1234/v1".into(),
    })
    .unwrap();
    assert_eq!(endpoint.host().unwrap(), "127.0.0.1:1234");
    assert!(endpoint.on_this_computer());
    let endpoint = Endpoint::of(&AiSetup {
        provider: AiProvider::Anthropic,
        model: String::new(),
        address: String::new(),
    })
    .unwrap();
    assert_eq!(endpoint.host().unwrap(), "api.anthropic.com");
    assert!(!endpoint.on_this_computer());
}

#[test]
fn shows_only_the_last_four_of_a_key() {
    assert_eq!(ends("sk-ant-0123456789abcd"), "abcd");
    assert_eq!(ends("ab"), "ab");
}

#[test]
fn the_prompt_names_what_isnt_shown() {
    let staged = Staged {
        diff: "diff --git a/a b/a\n+x\n".into(),
        files: 1,
        left_out: vec!["hero.psd".into()],
        only_named: vec!["big.json".into()],
        shortened: true,
    };
    let text = prompt(
        &staged,
        Some("feature/login"),
        &["Fix the build".into()],
        "login",
    );
    assert!(text.contains("Branch: feature/login"));
    assert!(text.contains("- Fix the build"));
    assert!(text.contains("started writing:\nlogin"));
    assert!(text.contains("- hero.psd"));
    assert!(text.contains("- big.json"));
    assert!(text.ends_with("+x\n"));
}
