//! An identity's SSH key: a repository's own SSH command kept, and pushing with the key.

use super::*;

#[test]
fn keeps_an_ssh_command_of_the_repositorys_own() {
    let repo = TempRepo::new("identity-ssh-command");
    let (dir, public, private) = ssh_key("own-command", "keys", "id_ed25519_acme");
    repo.git(&[
        "config",
        "core.sshCommand",
        "ssh -F /home/maya/.ssh/acme_config",
    ]);

    // An identity without an SSH key leaves it be; one with a key replaces it.
    use_identity(&repo, personal()).unwrap();
    assert_eq!(
        local(&repo, "core.sshCommand").as_deref(),
        Some("ssh -F /home/maya/.ssh/acme_config")
    );
    assert_eq!(repo_identity(repo.path()).unwrap().ssh_key, None);
    use_identity(&repo, work(&public)).unwrap();
    assert_eq!(
        repo_identity(repo.path()).unwrap().ssh_key.as_deref(),
        Some(private.as_str())
    );
    use_identity(&repo, personal()).unwrap();
    assert_eq!(local(&repo, "core.sshCommand"), None);
    let _ = std::fs::remove_dir_all(dir.parent().unwrap());
}

/// Git runs the identity's ssh command for SSH remotes, with the key's path whole (spaces
/// and quotes in it): a stand-in ssh on the PATH writes down what it was given.
#[cfg(unix)]
#[test]
fn pushes_over_ssh_with_the_identitys_key() {
    use std::os::unix::fs::PermissionsExt;
    let repo = TempRepo::new("identity-ssh-push");
    let (dir, public, private) = ssh_key("push", "Maya's keys", "work key");
    // Next to the key's folder: the stand-in's own path has no quotes to get wrong.
    let bin = dir.parent().unwrap().join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let said = bin.join("ssh-was-given.txt");
    let ssh = bin.join("ssh");
    std::fs::write(
        &ssh,
        format!(
            "#!/bin/sh\nfor arg in \"$@\"; do printf '%s\\n' \"$arg\"; done > '{}'\nexit 1\n",
            said.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&ssh, std::fs::Permissions::from_mode(0o755)).unwrap();
    use_identity(&repo, work(&public)).unwrap();

    let path = format!(
        "{}:{}",
        bin.display(),
        std::env::var("PATH").unwrap_or_default()
    );
    let output = std::process::Command::new("git")
        .args([
            "-C",
            &repo.path().to_string_lossy(),
            "ls-remote",
            "git@git.example.invalid:acme-studio/notebook.git",
        ])
        .env("PATH", path)
        // Nothing that would rewrite the address to another (url.….insteadOf, say).
        .env("GIT_CONFIG_COUNT", "0")
        .env_remove("GIT_SSH_COMMAND")
        .env_remove("GIT_SSH")
        .output()
        .unwrap();
    assert!(!output.status.success());
    let given = std::fs::read_to_string(&said).expect("git ran the identity's ssh command");
    let args: Vec<&str> = given.lines().collect();
    let key_at = args.iter().position(|arg| *arg == "-i").expect("-i");
    assert_eq!(args[key_at + 1], private, "{args:?}");
    assert!(
        args.windows(2)
            .any(|pair| pair == ["-o", "IdentitiesOnly=yes"]),
        "{args:?}"
    );
    assert!(args.contains(&"git@git.example.invalid"), "{args:?}");
    let _ = std::fs::remove_dir_all(dir.parent().unwrap());
}
