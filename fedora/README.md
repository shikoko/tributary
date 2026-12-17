# Tributary for Fedora

Tributary's package for Fedora is in its COPR repository, [shikoko/tributary](https://copr.fedorainfracloud.org/coprs/shikoko/tributary/). dnf installs it from there and updates it with the rest of the system:

```bash
sudo dnf copr enable shikoko/tributary
sudo dnf install tributary
```

It's the `.rpm` the Build workflow makes for each release (`Tributary-<version>-1.x86_64.rpm` and `.aarch64.rpm`, attached to the release too), repackaged so COPR can build and sign it:

- **`tributary.spec`:** takes the files out of the release's `.rpm` for the processor it's built for, unchanged. rpm finds the libraries the program needs, like WebKitGTK, as it builds, so dnf installs them too; it needs git, and recommends Git LFS.
- **`srpm.sh`:** makes the source package COPR builds from the two `.rpm` files, with their version written in.
- **`starts.sh`:** starts the installed Tributary in a virtual display and checks it keeps running.

## How a release gets there

- **Every Build run** (betas, releases, and builds started by hand) has a **Fedora package** job, on x64 and on ARM, in a container of the latest Fedora. It makes the source package, installs the release's own `.rpm` with dnf and starts it, then builds the source package again as COPR does, installs that and starts it too. The source package is kept as the run's `fedora-srpm` artifact.
- **A release** (a build of `main`) then has a **COPR** job, once the release is published: it sends that source package to COPR (`copr-cli build shikoko/tributary`), which builds it for each Fedora version and processor the project has, and signs it. dnf offers it as an update from then on, usually within the hour. Betas aren't sent.

The COPR project's settings (on COPR, under **Settings**): Fedora's current versions and rawhide, for x86_64 and aarch64, with **Follow Fedora branching** on, so each new Fedora version is added by itself.

## The COPR_CONFIG secret

The COPR job signs in with the `COPR_CONFIG` secret (the repository's **Settings → Secrets and variables → Actions**): the `[copr-cli]` settings that COPR's [API page](https://copr.fedorainfracloud.org/api/) shows, signed in as `shikoko`, pasted whole. Its token lasts about six months. In its last month, the COPR job warns; once it has run out, the job fails and nothing reaches Fedora. To renew it, open the API page, choose **Generate a new token**, and put the new settings in the secret. Then **Re-run failed jobs** on the release's Build run sends the release again.

## Updates in the app

Tributary doesn't update itself when it's installed from an `.rpm` (only the AppImage, the Mac app and the Windows setup do: `src-tauri/src/updates.rs`). dnf does that, from the COPR repository. An `.rpm` installed by hand from a release's files isn't updated until the repository is added (`sudo dnf copr enable shikoko/tributary`).
