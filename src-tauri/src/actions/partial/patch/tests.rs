use super::*;

fn set(numbers: &[u32]) -> BTreeSet<u32> {
    numbers.iter().copied().collect()
}

const DIFF: &str = "diff --git a/f.txt b/f.txt
index 1111111..2222222 100644
--- a/f.txt
+++ b/f.txt
@@ -1,4 +1,5 @@
 one
-two
+TWO
+two and a half
 three
 four
@@ -10,3 +11,3 @@ fn tail
 ten
-eleven
+ELEVEN
 twelve
";

#[test]
fn stages_chosen_lines_and_leaves_the_rest() {
    let patch = partial_patch(DIFF.as_bytes(), &set(&[2]), &set(&[2]), false).unwrap();
    assert_eq!(
        String::from_utf8(patch).unwrap(),
        "diff --git a/f.txt b/f.txt
--- a/f.txt
+++ b/f.txt
@@ -1,4 +1,4 @@
 one
-two
+TWO
 three
 four
"
    );
}

#[test]
fn numbers_later_hunks_after_the_earlier_ones() {
    // Only the added line in the first hunk: the second hunk moves down by one.
    let patch = partial_patch(DIFF.as_bytes(), &set(&[3, 12]), &set(&[11]), false).unwrap();
    let text = String::from_utf8(patch).unwrap();
    assert!(
        text.contains("@@ -1,4 +1,5 @@\n one\n two\n+two and a half\n three\n four\n"),
        "{text}"
    );
    assert!(
        text.contains("@@ -10,3 +11,3 @@\n ten\n-eleven\n+ELEVEN\n twelve\n"),
        "{text}"
    );
}

#[test]
fn unstages_chosen_lines_in_reverse() {
    // Taking out "two and a half" only: the other added line is context now.
    let patch = partial_patch(DIFF.as_bytes(), &set(&[3]), &set(&[]), true).unwrap();
    assert_eq!(
        String::from_utf8(patch).unwrap(),
        "diff --git a/f.txt b/f.txt
--- a/f.txt
+++ b/f.txt
@@ -1,4 +1,5 @@
 one
 TWO
+two and a half
 three
 four
"
    );
}

#[test]
fn part_of_a_new_file_is_a_change() {
    let diff = "diff --git a/n.txt b/n.txt\nnew file mode 100644\nindex 0000000..3333333\n--- /dev/null\n+++ b/n.txt\n@@ -0,0 +1,3 @@\n+a\n+b\n+c\n";
    let patch = partial_patch(diff.as_bytes(), &set(&[2]), &set(&[]), true).unwrap();
    assert_eq!(
        String::from_utf8(patch).unwrap(),
        "diff --git a/n.txt b/n.txt\n--- a/n.txt\n+++ b/n.txt\n@@ -1,2 +1,3 @@\n a\n+b\n c\n"
    );
    // All of it stays a new file.
    let whole = partial_patch(diff.as_bytes(), &set(&[1, 2, 3]), &set(&[]), true).unwrap();
    assert!(
        String::from_utf8(whole)
            .unwrap()
            .contains("new file mode 100644\n--- /dev/null\n")
    );
}

#[test]
fn keeps_the_no_newline_marker_with_its_line() {
    let diff = "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n x\n-y\n\\ No newline at end of file\n+z\n\\ No newline at end of file\n";
    // Staging nothing but the removal: y goes, z isn't added (nor its marker).
    let patch =
        String::from_utf8(partial_patch(diff.as_bytes(), &set(&[]), &set(&[2]), false).unwrap())
            .unwrap();
    assert!(
        patch.ends_with("@@ -1,2 +1,1 @@\n x\n-y\n\\ No newline at end of file\n"),
        "{patch}"
    );
}

#[test]
fn refuses_lines_that_moved() {
    assert!(partial_patch(DIFF.as_bytes(), &set(&[40]), &set(&[]), false).is_err());
    assert!(partial_patch(DIFF.as_bytes(), &set(&[]), &set(&[]), false).is_err());
}
