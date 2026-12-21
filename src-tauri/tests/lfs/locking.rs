//! File locks, against a small fake Git LFS server: locking, unlocking, and checking changed
//! files for size and locks before a commit.

use super::*;

/// A Git LFS server that only does locking, as `rosa` sees it from her side: every
/// request comes from `maya`. Without `verify`, it can't tell whose locks are whose.
struct LockServer {
    url: String,
}

type ServerLocks = std::sync::Arc<std::sync::Mutex<Vec<(String, String, String)>>>;

fn lock_server(verify: bool) -> LockServer {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/lfs", listener.local_addr().unwrap());
    let locks: ServerLocks = std::sync::Arc::new(std::sync::Mutex::new(vec![(
        "1".into(),
        "Content/Map.umap".into(),
        "rosa".into(),
    )]));
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let locks = locks.clone();
            std::thread::spawn(move || serve_locks(stream, &locks, verify));
        }
    });
    LockServer { url }
}

fn serve_locks(stream: std::net::TcpStream, locks: &ServerLocks, verify: bool) {
    use std::io::{BufRead, Read, Write};
    let mut writer = stream.try_clone().unwrap();
    let mut reader = std::io::BufReader::new(stream);
    loop {
        let mut request = String::new();
        if reader.read_line(&mut request).unwrap_or(0) == 0 {
            return;
        }
        let mut length = 0;
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            let line = line.trim_end().to_ascii_lowercase();
            if line.is_empty() {
                break;
            }
            if let Some(value) = line.strip_prefix("content-length:") {
                length = value.trim().parse().unwrap();
            }
        }
        let mut body = vec![0; length];
        reader.read_exact(&mut body).unwrap();
        let body: serde_json::Value = serde_json::from_slice(&body).unwrap_or_default();
        let mut words = request.split_whitespace();
        let method = words.next().unwrap_or_default().to_owned();
        let target = words.next().unwrap_or_default().to_owned();
        let (path, query) = target.split_once('?').unwrap_or((&target, ""));
        let path = path.to_owned();
        // Listing can be narrowed to one path or id.
        let filter: Vec<(String, String)> = query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .filter(|(key, value)| (*key == "path" || *key == "id") && !value.is_empty())
            .map(|(key, value)| {
                (
                    key.to_owned(),
                    value.replace("%2F", "/").replace("%2f", "/"),
                )
            })
            .collect();

        let json = |(id, path, owner): &(String, String, String)| serde_json::json!({ "id": id, "path": path, "owner": { "name": owner }, "locked_at": "2026-03-01T10:00:00Z" });
        let mut list = locks.lock().unwrap();
        let (status, reply) = if method == "GET" && path.ends_with("/locks") {
            let all: Vec<_> = list
                .iter()
                .filter(|l| {
                    filter.iter().all(|(key, value)| {
                        if key == "path" {
                            &l.1 == value
                        } else {
                            &l.0 == value
                        }
                    })
                })
                .map(json)
                .collect();
            (
                "200 OK",
                serde_json::json!({ "locks": all, "next_cursor": "" }),
            )
        } else if method == "POST" && path.ends_with("/locks/verify") {
            if verify {
                let ours: Vec<_> = list.iter().filter(|l| l.2 == "maya").map(json).collect();
                let theirs: Vec<_> = list.iter().filter(|l| l.2 != "maya").map(json).collect();
                (
                    "200 OK",
                    serde_json::json!({ "ours": ours, "theirs": theirs, "next_cursor": "" }),
                )
            } else {
                (
                    "404 Not Found",
                    serde_json::json!({ "message": "Not found" }),
                )
            }
        } else if method == "POST" && path.ends_with("/locks") {
            let file = body["path"].as_str().unwrap_or_default().to_owned();
            if let Some(existing) = list.iter().find(|l| l.1 == file) {
                let existing = json(existing);
                (
                    "409 Conflict",
                    serde_json::json!({ "lock": existing, "message": "already created lock" }),
                )
            } else {
                let lock = ((list.len() + 10).to_string(), file, "maya".to_owned());
                let reply = serde_json::json!({ "lock": json(&lock) });
                list.push(lock);
                ("201 Created", reply)
            }
        } else if method == "POST" && path.ends_with("/unlock") {
            let id = path
                .trim_end_matches("/unlock")
                .rsplit('/')
                .next()
                .unwrap()
                .to_owned();
            let force = body["force"].as_bool().unwrap_or(false);
            match list.iter().position(|l| l.0 == id) {
                Some(index) if list[index].2 == "maya" || force => {
                    let lock = list.remove(index);
                    ("200 OK", serde_json::json!({ "lock": json(&lock) }))
                }
                Some(_) => (
                    "403 Forbidden",
                    serde_json::json!({ "message": "You must have admin access to force delete a lock" }),
                ),
                None => (
                    "404 Not Found",
                    serde_json::json!({ "message": "unable to find lock" }),
                ),
            }
        } else {
            (
                "404 Not Found",
                serde_json::json!({ "message": "Not found" }),
            )
        };
        drop(list);
        let reply = reply.to_string();
        write!(
            writer,
            "HTTP/1.1 {status}\r\nContent-Type: application/vnd.git-lfs+json\r\nContent-Length: {}\r\n\r\n{reply}",
            reply.len()
        )
        .unwrap();
    }
}

#[test]
fn locks_and_unlocks_files_with_git_lfs() {
    if !lfs_installed() {
        eprintln!("Git LFS isn't installed: skipped");
        return;
    }
    // Without LFS, no server is asked.
    let mut plain = TempRepo::new("locks-plain");
    plain.commit("a.txt", "First");
    let none = locks::locks(plain.path()).unwrap();
    assert!(!none.supported);

    for verify in [true, false] {
        let server = lock_server(verify);
        let mut repo = TempRepo::new(if verify { "locks" } else { "locks-noverify" });
        with_identity(&repo);
        repo.git(&["config", "lfs.url", &server.url]);
        std::fs::create_dir_all(repo.path().join("Content")).unwrap();
        repo.commit(".gitattributes", "*.uasset lockable\n*.umap lockable\n");
        repo.commit("Content/Hero.uasset", "hero");

        let listed = locks::locks(repo.path()).unwrap();
        assert!(listed.supported, "{listed:?}");
        assert_eq!(listed.error, None);
        assert_eq!(listed.locks.len(), 1);
        assert_eq!(listed.locks[0].path, "Content/Map.umap");
        assert_eq!(listed.locks[0].owner, "rosa");
        assert!(!listed.locks[0].mine);

        assert_eq!(
            run(
                &repo,
                Action::LockFiles {
                    paths: vec!["Content/Hero.uasset".into()]
                }
            )
            .unwrap(),
            "Locked Hero.uasset"
        );
        let listed = locks::locks(repo.path()).unwrap();
        let paths: Vec<_> = listed
            .locks
            .iter()
            .map(|lock| (lock.path.as_str(), lock.mine))
            .collect();
        // Yours first.
        assert_eq!(
            paths,
            vec![("Content/Hero.uasset", true), ("Content/Map.umap", false)],
            "verify: {verify}"
        );

        // Someone else's lock can't be taken, or removed without forcing.
        let error = run(
            &repo,
            Action::LockFiles {
                paths: vec!["Content/Map.umap".into()],
            },
        )
        .unwrap_err();
        assert!(error.starts_with("Couldn't lock Map.umap"), "{error}");
        let lock_of = |path: &str| {
            let lock = locks::locks(repo.path())
                .unwrap()
                .locks
                .into_iter()
                .find(|lock| lock.path == path)
                .unwrap();
            vec![LockRef {
                id: lock.id,
                path: lock.path,
            }]
        };
        assert!(
            run(
                &repo,
                Action::UnlockFiles {
                    locks: lock_of("Content/Map.umap"),
                    force: false
                }
            )
            .is_err()
        );

        assert_eq!(
            run(
                &repo,
                Action::UnlockFiles {
                    locks: lock_of("Content/Hero.uasset"),
                    force: false
                }
            )
            .unwrap(),
            "Unlocked Hero.uasset"
        );
        assert_eq!(locks::locks(repo.path()).unwrap().locks.len(), 1);
        // Map.umap isn't even in this working tree: locks are released by id.
        let forced = run(
            &repo,
            Action::UnlockFiles {
                locks: lock_of("Content/Map.umap"),
                force: true,
            },
        );
        assert_eq!(forced, Ok("Unlocked Map.umap".to_owned()));
        assert!(locks::locks(repo.path()).unwrap().locks.is_empty());
    }
}

#[test]
fn checks_changed_files_for_size_and_locking() {
    let mut repo = TempRepo::new("file-checks");
    repo.commit(
        ".gitattributes",
        "*.uasset lockable\n*.psd filter=lfs diff=lfs merge=lfs -text\n",
    );
    std::fs::write(repo.path().join("big.wav"), vec![1u8; 3000]).unwrap();
    std::fs::write(repo.path().join("art.psd"), vec![1u8; 3000]).unwrap();
    std::fs::write(repo.path().join("hero.uasset"), vec![1u8; 100]).unwrap();
    std::fs::write(repo.path().join("small.txt"), "small").unwrap();
    // A new folder is one entry in the status: the files in it are looked at.
    std::fs::create_dir_all(repo.path().join("Cinematics/Intro")).unwrap();
    std::fs::write(
        repo.path().join("Cinematics/Intro/intro.mp4"),
        vec![1u8; 4000],
    )
    .unwrap();
    let files: Vec<String> = [
        "big.wav",
        "art.psd",
        "hero.uasset",
        "small.txt",
        "gone/",
        "Cinematics/",
    ]
    .iter()
    .map(|f| (*f).to_owned())
    .collect();
    let checks = actions::file_checks(repo.path(), &files, &[], 1000).unwrap();
    // art.psd is big too, but it goes to Git LFS.
    let large: Vec<_> = checks
        .large
        .iter()
        .map(|f| (f.path.as_str(), f.size))
        .collect();
    assert_eq!(
        large,
        vec![("big.wav", 3000), ("Cinematics/Intro/intro.mp4", 4000)]
    );
    assert_eq!(checks.lockable, vec!["hero.uasset"]);
    assert!(checks.uses_lfs);
}
