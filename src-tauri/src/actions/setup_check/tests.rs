use super::fixing::with_lockable;
use super::*;

#[test]
fn finds_the_engines_project() {
    assert_eq!(
        find_project(&["Game/Game.uproject", "Game/Content/A.uasset"]),
        Some((Engine::Unreal, "Game".into()))
    );
    assert_eq!(
        find_project(&["Tavern.uproject"]),
        Some((Engine::Unreal, String::new()))
    );
    assert_eq!(
        find_project(&["ProjectSettings/ProjectVersion.txt", "Assets/A.png"]),
        Some((Engine::Unity, String::new()))
    );
    assert_eq!(
        find_project(&["Client/ProjectSettings/ProjectVersion.txt"]),
        Some((Engine::Unity, "Client".into()))
    );
    assert_eq!(
        find_project(&["README.md", "deep/down/x/Thing.uproject"]),
        None
    );
}

#[test]
fn finds_names_that_differ_only_in_capitals() {
    let clashes = case_clashes(&[
        "Content/Props/Chair.uasset",
        "Content/props/Stool.uasset",
        "README.md",
        "readme.md",
    ]);
    assert_eq!(
        clashes,
        vec!["Content/Props and Content/props", "README.md and readme.md"]
    );
    assert!(case_clashes(&["a/b.txt", "a/c.txt"]).is_empty());
}

#[test]
fn makes_patterns_lockable() {
    let text = "* text=auto\n*.uasset filter=lfs diff=lfs merge=lfs -text\n*.png filter=lfs diff=lfs merge=lfs -text lockable\n";
    let result = with_lockable(text, &["*.uasset".into(), "*.png".into(), "*.umap".into()]);
    assert_eq!(
        result,
        "* text=auto\n*.uasset filter=lfs diff=lfs merge=lfs -text lockable\n*.png filter=lfs diff=lfs merge=lfs -text lockable\n*.umap filter=lfs diff=lfs merge=lfs -text lockable\n"
    );
}
