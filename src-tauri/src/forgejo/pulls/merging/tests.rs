use super::*;

#[test]
fn offers_the_ways_the_repository_merges() {
    let settings: RawMergeSettings = serde_json::from_value(json!({
        "allow_merge_commits": true, "allow_squash_merge": true, "allow_rebase": false,
        "default_merge_style": "squash"
    }))
    .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        merge_methods(&settings),
        [MergeMethod::Squash, MergeMethod::Merge]
    );
    let every = [MergeMethod::Merge, MergeMethod::Squash, MergeMethod::Rebase];
    assert_eq!(merge_methods(&RawMergeSettings::default()), every);
    let unsaid: RawMergeSettings =
        serde_json::from_value(json!({})).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(merge_methods(&unsaid), every);
}

#[test]
fn merges_as_asked() {
    let options = |method| MergeRequestOptions {
        method,
        title: "Add tags (#12)".into(),
        message: "Tags in the sidebar.".into(),
        delete_branch: true,
    };
    let merge = merge_payload(&options(MergeMethod::Squash));
    assert_eq!(merge["Do"], "squash");
    assert_eq!(merge["MergeTitleField"], "Add tags (#12)");
    assert_eq!(merge["delete_branch_after_merge"], true);
    // Rebasing makes no commit of its own to name.
    let rebase = merge_payload(&options(MergeMethod::Rebase));
    assert_eq!(rebase["Do"], "rebase");
    assert!(rebase.get("MergeTitleField").is_none());
}
