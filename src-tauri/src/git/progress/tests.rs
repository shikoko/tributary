use super::*;

#[test]
fn reads_progress_lines() {
    let progress = |phase: &str, percent: u8, detail: Option<&str>| Progress {
        phase: phase.into(),
        percent: Some(percent),
        detail: detail.map(Into::into),
        ..Progress::default()
    };
    assert_eq!(
        parse_progress("Receiving objects:  45% (450/1000), 1.2 MiB | 2.0 MiB/s"),
        Some(progress(
            "Receiving objects",
            45,
            Some("1.2 MiB · 2.0 MiB/s")
        ))
    );
    assert_eq!(
        parse_progress("remote: Compressing objects: 100% (3/3), done."),
        Some(progress("Compressing objects", 100, None))
    );
    assert_eq!(
        parse_progress("Writing objects: 100% (6/6), 916 bytes | 916.00 KiB/s, done."),
        Some(progress(
            "Writing objects",
            100,
            Some("916 bytes · 916.00 KiB/s")
        ))
    );
    // Git LFS, with its progress forced on.
    assert_eq!(
        parse_progress("Uploading LFS objects:  67% (2/3), 56 MB | 30 MB/s          "),
        Some(Progress {
            files: Some(FileCount { done: 2, total: 3 }),
            ..progress(
                "Uploading LFS files",
                67,
                Some("2 of 3 files · 56 MB · 30 MB/s"),
            )
        })
    );
    assert_eq!(
        parse_progress("Uploading LFS objects: 100% (2/2), 0 B | 0 B/s, done."),
        Some(Progress {
            files: Some(FileCount { done: 2, total: 2 }),
            ..progress("Uploading LFS files", 100, Some("2 of 2 files"))
        })
    );
    assert_eq!(
        parse_progress("Filtering content:  50% (1/2), 15 MB | 7.5 MB/s"),
        Some(progress(
            "Checking out LFS files",
            50,
            Some("1 of 2 files · 15 MB · 7.5 MB/s")
        ))
    );
    assert_eq!(
        parse_progress("Updating files:  37% (148/400)"),
        Some(progress("Updating files", 37, Some("148 of 400 files")))
    );
    assert_eq!(parse_progress("To github.com:someone/repo.git"), None);
    assert_eq!(
        parse_progress(" ! [rejected]        main -> main (fetch first)"),
        None
    );
    assert_eq!(parse_progress("error: failed to push some refs"), None);
}

#[test]
fn leaves_progress_chatter_out_of_error_messages() {
    assert!(is_progress_noise("remote: Enumerating objects: 5, done."));
    assert!(is_progress_noise(
        "remote: Total 3 (delta 0), reused 0 (delta 0)"
    ));
    assert!(is_progress_noise(
        "Writing objects: 100% (3/3), 280 bytes | 280.00 KiB/s, done."
    ));
    assert!(!is_progress_noise(
        "error: failed to push some refs to 'origin'"
    ));
    assert!(!is_progress_noise(
        "hint: Updates were rejected because the remote contains work"
    ));
}

#[test]
fn keeps_what_a_hook_reports() {
    assert!(is_progress_noise("remote: Enumerating objects: 12"));
    assert!(is_progress_noise("Counting objects: 4, done."));
    assert!(!is_progress_noise("lint: 2 problems in TEAM.md"));
    assert!(!is_progress_noise("Tests: 3 failed, 41 passed"));
    assert!(!is_progress_noise("Found: 2 files over 50 MB"));
    assert!(!is_progress_noise("Total 2 problems (1 error, 1 warning)"));
}
