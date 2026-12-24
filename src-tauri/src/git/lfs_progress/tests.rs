use super::*;

fn feed(state: &mut State, start: Instant, lines: &[(u64, &str)]) {
    for (ms, line) in lines {
        state.update(line, start + Duration::from_millis(*ms));
    }
}

#[test]
fn formats_sizes_like_git_lfs() {
    assert_eq!(format_bytes(0), "0 B");
    assert_eq!(format_bytes(999), "999 B");
    assert_eq!(format_bytes(1_000), "1.0 KB");
    assert_eq!(format_bytes(56_000_000), "56 MB");
    assert_eq!(format_bytes(1_234_567), "1.2 MB");
    assert_eq!(format_bytes(999_999), "1.0 MB");
    assert_eq!(format_bytes(2_500_000_000), "2.5 GB");
}

#[test]
fn reports_a_batch_by_bytes_across_all_files() {
    let start = Instant::now();
    let mut state = State::default();
    feed(
        &mut state,
        start,
        &[
            (0, "upload 1/3 0/60000000 video.bin"),
            (0, "upload 2/3 0/15000000 assets/one two.bin"),
            (0, "upload 3/3 0/5000000 small.bin"),
            (1000, "upload 3/3 5000000/5000000 small.bin"),
            (1000, "upload 1/3 15000000/60000000 video.bin"),
        ],
    );
    let progress = state.report(start + Duration::from_millis(1000)).unwrap();
    assert_eq!(progress.phase, "Uploading LFS files");
    // 20 MB of 80 MB.
    assert_eq!(progress.percent, Some(25));
    assert_eq!(
        progress.detail.as_deref(),
        Some("1 of 3 files · 20 MB of 80 MB · 20 MB/s")
    );
}

#[test]
fn estimates_the_total_until_every_file_has_started() {
    let start = Instant::now();
    let mut state = State::default();
    // 4 files, 2 started, 10 MB each so far known: about 40 MB in all.
    feed(
        &mut state,
        start,
        &[
            (0, "upload 1/4 5000000/10000000 a.bin"),
            (0, "upload 2/4 5000000/10000000 b.bin"),
        ],
    );
    let progress = state.report(start).unwrap();
    assert_eq!(progress.percent, Some(25));
    assert_eq!(progress.detail.as_deref(), Some("0 of 4 files · 10 MB"));
}

#[test]
fn never_goes_backwards_within_a_batch() {
    let start = Instant::now();
    let mut state = State::default();
    feed(
        &mut state,
        start,
        &[(0, "upload 1/2 9000000/10000000 a.bin")],
    );
    // Half the files have started: about 20 MB in all, so 45%.
    assert_eq!(state.report(start).unwrap().percent, Some(45));
    // The second file turns out to be huge: the share drops to 9%, the bar doesn't.
    feed(&mut state, start, &[(500, "upload 2/2 0/90000000 big.bin")]);
    assert_eq!(
        state
            .report(start + Duration::from_millis(500))
            .unwrap()
            .percent,
        Some(45)
    );
}

#[test]
fn reports_one_file_at_a_time_downloads_by_file() {
    let start = Instant::now();
    let mut state = State::default();
    feed(
        &mut state,
        start,
        &[
            (0, "download 1/1 3000000/3000000 b.bin"),
            (100, "download 1/1 12000000/30000000 media/a.bin"),
        ],
    );
    let progress = state.report(start + Duration::from_millis(100)).unwrap();
    assert_eq!(progress.phase, "Downloading LFS files");
    assert_eq!(progress.percent, Some(40));
    assert_eq!(
        progress.detail.as_deref(),
        Some("media/a.bin · 12 MB of 30 MB")
    );
}

#[test]
fn counts_files_downloaded_one_at_a_time() {
    let start = Instant::now();
    let mut state = State {
        expected: Some(
            [
                ("Content/A.uasset", 3500),
                ("Content/B.uasset", 3500),
                ("Content/C.uasset", 8000),
                ("Content/D.uasset", 90000),
            ]
            .into_iter()
            .map(|(name, size)| (name.to_owned(), size))
            .collect(),
        ),
        ..State::default()
    };
    // git checks out each file in turn, and LFS downloads it: always "1 of 1".
    feed(
        &mut state,
        start,
        &[
            (0, "download 1/1 3500/3500 Content/A.uasset"),
            (50, "download 1/1 3500/3500 Content/B.uasset"),
            (100, "download 1/1 1000/8000 Content/C.uasset"),
        ],
    );
    let progress = state.report(start + Duration::from_millis(100)).unwrap();
    // The bar is still about the file being downloaded; the count is about all of them.
    assert_eq!(progress.percent, Some(12));
    assert_eq!(progress.files, Some(FileCount { done: 2, total: 4 }));
    assert_eq!(
        progress.detail.as_deref(),
        Some("2 of 4 files · Content/C.uasset · 1.0 KB of 8.0 KB")
    );
    assert_eq!(progress.current.as_deref(), Some("Content/C.uasset"));
    assert_eq!(
        progress.biggest_left,
        Some(NamedSize {
            name: "Content/D.uasset".into(),
            size: 90000
        })
    );
}

#[test]
fn says_about_how_long_is_left() {
    let start = Instant::now();
    let mut state = State::default();
    // 1 MB a second, for 4 seconds, of 20 MB in two files.
    let lines: Vec<String> = (0..=4)
        .map(|second| format!("download 1/2 {}/10000000 big.bin", second * 1_000_000))
        .collect();
    let mut fed: Vec<(u64, &str)> = lines
        .iter()
        .enumerate()
        .map(|(second, line)| (second as u64 * 1000, line.as_str()))
        .collect();
    fed.push((4000, "download 2/2 0/10000000 other.bin"));
    feed(&mut state, start, &fed);
    let progress = state.report(start + Duration::from_secs(4)).unwrap();
    // 16 MB to go at 1 MB a second.
    assert_eq!(progress.remaining, Some(16));
    assert!(progress.detail.unwrap().ends_with("about 20 seconds left"));
    assert_eq!(time_left(4), "a few seconds left");
    assert_eq!(time_left(170), "about 3 minutes left");
    assert_eq!(time_left(3 * 3600 + 20 * 60), "about 3 h 20 min left");
}

#[test]
fn starts_again_when_the_direction_changes() {
    let start = Instant::now();
    let mut state = State::default();
    feed(
        &mut state,
        start,
        &[
            (0, "download 1/2 10/10 a.bin"),
            (0, "download 2/2 10/10 b.bin"),
            (10, "checkout 1/1 5/10 a.bin"),
        ],
    );
    let progress = state.report(start).unwrap();
    assert_eq!(progress.phase, "Checking out LFS files");
    assert_eq!(progress.percent, Some(50));
}

#[test]
fn sends_byte_counts_a_few_times_a_second() {
    let start = Instant::now();
    let mut state = State::default();
    feed(
        &mut state,
        start,
        &[
            (0, "upload 1/2 1000/1000000 a.bin"),
            (0, "upload 2/2 0/1000000 b.bin"),
        ],
    );
    assert!(state.report(start).is_some());
    // Same percentage, a few more bytes, too soon: nothing new to show yet.
    feed(&mut state, start, &[(50, "upload 1/2 2000/1000000 a.bin")]);
    assert!(state.report(start + Duration::from_millis(50)).is_none());
    assert!(state.report(start + Duration::from_millis(300)).is_some());
}

#[test]
fn ignores_lines_it_does_not_understand() {
    let start = Instant::now();
    let mut state = State::default();
    feed(&mut state, start, &[(0, "something else entirely")]);
    assert!(state.report(start).is_none());
}
