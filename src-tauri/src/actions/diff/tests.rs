use super::media::media_type;
use super::parsing::parse_into;
use super::reading::{is_lfs_pointer, pointer_size};
use super::*;

#[test]
fn reads_hunks_and_line_numbers() {
    let output = "diff --git a/a.txt b/a.txt\nindex 1..2 100644\n--- a/a.txt\n+++ b/a.txt\n\
                      @@ -1,3 +1,3 @@ fn main\n one\n-two\n+TWO\n three\n\\ No newline at end of file\n";
    let mut diff = FileDiff::default();
    parse_into(output, &mut diff);
    assert_eq!((diff.additions, diff.deletions), (1, 1));
    assert_eq!(diff.hunks.len(), 1);
    assert_eq!(diff.hunks[0].section, "fn main");
    let numbers: Vec<_> = diff.hunks[0]
        .lines
        .iter()
        .map(|line| (line.old, line.new))
        .collect();
    assert_eq!(
        numbers,
        vec![
            (Some(1), Some(1)),
            (Some(2), None),
            (None, Some(2)),
            (Some(3), Some(3))
        ]
    );
}

#[test]
fn notices_binary_files_and_lfs_pointers() {
    let mut diff = FileDiff::default();
    parse_into("Binary files a/x.png and b/x.png differ\n", &mut diff);
    assert!(diff.binary);
    let pointer = b"version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 12345\n";
    assert!(is_lfs_pointer(pointer));
    assert_eq!(pointer_size(pointer), Some(12345));
    assert_eq!(
        media_type("Textures/Hero.PNG"),
        Some((MediaKind::Image, "image/png"))
    );
    assert_eq!(
        media_type("Audio/Theme.wav").map(|(kind, _)| kind),
        Some(MediaKind::Audio)
    );
    assert_eq!(
        media_type("Meshes/Chair.glb").map(|(kind, _)| kind),
        Some(MediaKind::Model)
    );
    assert_eq!(media_type("notes.txt"), None);
    assert_eq!(media_type("Makefile"), None);
}
