<p align="center">
  <img src="docs/images/hero.png" alt="Tributary: a fast, friendly git client for macOS, Windows and Linux, with first-class Git LFS, locks and art diffs. Beside it, the app showing a repository's commit graph.">
</p>

<p align="center">
  A commit graph that's a pleasure to read, Undo for almost everything, and pull requests in the app,<br>
  with first-class big files too: Git LFS, locks, and art you can actually see in a diff.
</p>

<p align="center">
  <a href="https://shikoko.github.io/tributary/"><b>Website</b></a> ·
  <a href="#download"><b>Download</b></a> ·
  <a href="#see-it-in-action"><b>See it in action</b></a> ·
  <a href="#everything-it-does"><b>Everything it does</b></a> ·
  <a href="docs/features.md"><b>Feature guide</b></a> ·
  <a href="docs/development.md"><b>Build from source</b></a>
</p>

<p align="center">
  <a href="https://github.com/shikoko/tributary/releases/latest"><img src="https://shikoko.github.io/tributary/badges/release.svg" alt="The latest release"></a>
  <a href="#download"><img src="https://shikoko.github.io/tributary/badges/downloads.svg" alt="How many times Tributary was downloaded"></a>
  <a href="https://github.com/shikoko/tributary/stargazers"><img src="https://shikoko.github.io/tributary/badges/stars.svg" alt="Stars on GitHub"></a>
  <a href="https://github.com/shikoko/tributary/commits/develop"><img src="https://shikoko.github.io/tributary/badges/last-commit.svg" alt="When Tributary last changed"></a>
  <a href="LICENSE"><img src="https://shikoko.github.io/tributary/badges/license.svg" alt="Licence: MIT"></a>
</p>

<p align="center">
  <a href="#download"><img src="https://shikoko.github.io/tributary/badges/windows.svg" alt="For Windows, x64 and ARM64"></a>
  <a href="#download"><img src="https://shikoko.github.io/tributary/badges/macos.svg" alt="For macOS, on Apple Silicon and Intel"></a>
  <a href="#download"><img src="https://shikoko.github.io/tributary/badges/linux.svg" alt="For Linux, x64 and ARM64"></a>
  <a href="docs/development.md"><img src="https://shikoko.github.io/tributary/badges/built-with.svg" alt="Built with Rust, Tauri and React"></a>
</p>

<div align="center">
<table>
  <tr>
    <td><b>Sites</b></td>
    <td><img src="docs/images/logos/github.svg" width="14" height="14" alt=""> GitHub &nbsp; <img src="docs/images/logos/gitlab.svg" width="14" height="14" alt=""> GitLab &nbsp; <img src="docs/images/logos/bitbucket.svg" width="14" height="14" alt=""> Bitbucket &nbsp; <img src="docs/images/logos/codeberg.svg" width="14" height="14" alt=""> Codeberg &nbsp; <img src="docs/images/logos/forgejo.svg" width="14" height="14" alt=""> Forgejo &nbsp; <img src="docs/images/logos/gitea.svg" width="14" height="14" alt=""> Gitea &nbsp; <img src="docs/images/logos/git.svg" width="14" height="14" alt=""> any git server</td>
  </tr>
  <tr>
    <td><b>Issues</b></td>
    <td>GitHub, GitLab, Codeberg, Forgejo and Gitea issues &nbsp; <img src="docs/images/logos/jira.svg" width="14" height="14" alt=""> Jira &nbsp; <img src="docs/images/logos/linear.svg" width="14" height="14" alt=""> Linear</td>
  </tr>
  <tr>
    <td><b>Systems</b></td>
    <td><img src="docs/images/logos/windows.svg" width="14" height="14" alt=""> Windows, x64 and ARM64, and WSL &nbsp; <img src="docs/images/logos/apple.svg" width="14" height="14" alt=""> macOS, Apple Silicon and Intel &nbsp; <img src="docs/images/logos/linux.svg" width="14" height="14" alt=""> Linux, x64 and ARM64 &nbsp; <img src="docs/images/logos/fedora.svg" width="14" height="14" alt=""> Fedora with dnf</td>
  </tr>
  <tr>
    <td><b>Languages</b></td>
    <td>English &nbsp; 简体中文 &nbsp; Français &nbsp; Русский</td>
  </tr>
</table>
</div>

<p align="center">
  Tributary is free and open source, with no ads and no tracking, made by one person in their spare time.<br>
  Your support means a lot, and helps keep it going.<br><br>
  <a href="https://github.com/sponsors/shikoko"><img src="docs/images/support.svg" alt="Support Tributary on GitHub Sponsors" height="44"></a>
</p>

## See it in action

<img align="right" width="54%" src="docs/images/clips/graph.webp" alt="The commit graph: feature/export's label dragged onto main and merged, then the merge undone">

### A commit graph that's a pleasure to read

Every branch in its own lane and colour. Drag one onto another to merge it, and if it wasn't what you meant, Undo puts it back.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/art.webp" alt="A Photoshop texture's changes, swiped across, faded over and its changed pixels lit up">

### See what changed in your art

PSD, TGA, DDS, EXR and more, SVGs, Blender and Unreal thumbnails: swipe across them, fade one over the other, or light up the pixels that changed.

<br clear="all"><br>

<img align="right" width="54%" src="docs/images/clips/requests.webp" alt="A pull request on Codeberg with its reviews and checks, merged">

### Pull requests and checks, in the app

Reviews, checks, comments and merging, on GitHub, GitLab, Bitbucket, Codeberg, and other Forgejo or Gitea servers. Bitbucket's tasks and Pipelines too.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/custom-commands.webp" alt="Deploy to staging chosen from a branch's menu, confirmed, and what it printed">

### Your own commands, in the menus

Run your scripts on a branch or a commit from its menu, or from the command palette. Tributary fills in the branch, asks first if you like, and shows what they print.

<br clear="all"><br>

<img align="right" width="54%" src="docs/images/clips/identities.webp" alt="The notebook changed from the Personal identity to Work in the status bar">

### Work and personal, kept apart

An identity keeps your name, email, signing key, SSH key and accounts together. Choose one for a repository from the status bar, and git uses it there. Sign in to a work and a personal account on the same site at once.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/languages.webp" alt="简体中文 chosen on the start screen, and the window shown in Chinese">

### In your language

English, Chinese (Simplified), French and Russian. Tributary follows your computer's language, or choose one in Settings or on the start screen.

<br clear="all"><br>

<img align="right" width="54%" src="docs/images/clips/forks.webp" alt="Your forks: one opened to its original's new commits and synced">

### Every fork in sync

Your forks on GitHub, GitLab, Bitbucket and Codeberg, how far behind its original each one is, and syncing them in one click, or by themselves every hour.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/move-a-branch.webp" alt="A branch's label dragged onto another commit, and the branch moved there">

### Move a branch

Drag a branch's label onto another commit to move it there, or choose it from the commit's menu. Undo puts it back.

<br clear="all"><br>

<img align="right" width="54%" src="docs/images/clips/pick-for-a-release.webp" alt="The commits main is missing, found by their ticket IDs and cherry-picked">

### Pick commits for a release

See the commits a branch is missing, paste a list of ticket IDs to find theirs, and cherry-pick them together.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/wsl.webp" alt="A repository inside WSL, in Ubuntu, fetches a new branch from origin">

### Repositories inside WSL

On Windows, a repository inside WSL uses the git installed there, with its own settings, SSH keys and hooks.

<br clear="all"><br>

<img align="right" width="54%" src="docs/images/clips/passwords.webp" alt="Fetch asks for the SSH key's passphrase in a small window">

### Passwords when git asks

Your SSH key's passphrase, or a user name and password for HTTPS, in a small window. Used for what's running, and never kept.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/simple.webp" alt="Simple mode: Get latest, then Submit">

### Simple mode for artists and designers

Get latest, your changes with their locks, and one Submit button. No branches or graph to learn.

<br clear="all"><br>

<img align="right" width="54%" src="docs/images/clips/checks.webp" alt="A pull request's checks drawn as streams flowing into the verdict">

### Checks at a glance

Every check a stream flowing into the verdict, and a timeline of each workflow run. Re-run the failed or cancelled ones.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/conflicts.webp" alt="The conflicts of a merge fixed one after another: theirs, then both, then their version of a picture, until both files are fixed">

### Conflicts, resolved in the app

Take a side, both, or just the lines you want, and see what you'll get. Pictures show both versions, to pick one.

<br clear="all"><br>

<img align="right" width="54%" src="docs/images/clips/models.webp" alt="A 3D model before and after, turned in both views at once">

### 3D models, sounds and video

Models in two views that turn together, sounds as waveforms, videos side by side.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/team.webp" alt="Team activity over the last week, then the last month">

### Team activity

Who's working on what, the files changed most, and the branches in progress.

<br clear="all"><br>

<img align="right" width="54%" src="docs/images/clips/shelves.webp" alt="Shelving changes with a note, and opening a teammate's shelf">

### Shelves

Share unfinished work for a review without committing it to a branch, as in Perforce.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/local-history.webp" alt="Local history: snapshots of uncommitted work">

### Local history

Your uncommitted work, kept every few minutes, to put back after a crash or an overwrite.

<br clear="all"><br>

<img align="right" width="54%" src="docs/images/clips/what-makes-it-big.webp" alt="A map of the biggest files in the repository's history">

### What makes it big

The biggest files in all of the history, by kind and folder, and moving them into Git LFS.

<br clear="all"><br>

<img align="left" width="54%" src="docs/images/clips/project-setup.webp" alt="The project setup check, with a fix for each problem">

### Project setup check

Finds what's wrong with an Unreal or Unity project's git setup, and fixes it.

<br clear="all"><br>

## Why Tributary

- **Clear and comfortable.** A colourful graph that's easy to follow, diffs coloured by syntax, a command palette for everything, and short guided tours to show you around.
- **Hard to lose work.** Almost everything has Undo, your uncommitted changes are snapshotted every few minutes, and branches are backed up before they're rewritten or deleted.
- **Works wherever your code lives.** Pull requests, checks and issues on GitHub, GitLab (gitlab.com or your own server), Codeberg and other Forgejo or Gitea servers, pull requests, tasks and Pipelines on Bitbucket Cloud, and everything else works with any git server. Your forks on all of them stay in sync with their originals.
- **At home with big files.** Textures, models, sounds and Unreal or Unity files show as what they are, Git LFS downloads are fast and checked for disk space, and locks are part of the everyday flow.
- **Set up your way.** Your own commands in the menus, identities for work and personal projects, several accounts on one site, and the whole app in English, Chinese, French or Russian.
- **Simple mode for artists, designers and writers.** It gives anyone who doesn't live in git just what they need: Get latest, their changes, Submit.
- **Built for big repositories.** History is read directly with [gitoxide](https://github.com/GitoxideLabs/gitoxide), only the rows on screen are drawn, and the changes git makes run through your own git, exactly as on the command line.

## Everything it does

One line each here; the [feature guide](docs/features.md) has the details.

### History and the graph
- A colourful commit graph, with branches, remote branches, tags and stashes labelled.
- Search by message, author, branch, file (`*.psd`) or code, and show only the commits that match.
- Branch and tag labels in their own column, or beside each commit's message.
- Hide, solo or highlight branches; highlight an author's commits.
- Changes made outside the app show up as they happen.
- Smooth on long histories: only the rows on screen are drawn.

→ [More about the graph](docs/features.md#the-commit-graph)

### Changes and committing
- Diffs coloured by syntax, in one column or side by side, stepping to the same file in the older or newer commit.
- Every file a commit changed in one tab, one after another.
- Copy code from a diff without the line numbers or the + and − signs, or copy the changes as a patch.
- Stage, unstage or discard whole files, hunks or single lines.
- Changed files as a list or as a tree of their folders, with a whole folder staged at once.
- The Commit button says which branch you commit to, and can commit to a new branch, named from the summary.
- The branch's Jira or Linear issue in the summary, message templates and co-authors.
- Commit messages written with AI from your staged changes, only when you ask: Claude, OpenAI or Gemini with your own key, or a model on your own computer.
- Amend the last commit from the menu beside Commit, with a warning when it's already pushed.
- Edit an earlier commit's message or contents, fix it up, split it, or squash several into one; signed commits with GPG or SSH.
- Warnings before committing file names that break on Windows or macOS, and missing Unity `.meta` files.

→ [More about changes](docs/features.md#changes-line-by-line) · [committing](docs/features.md#committing)

### Branches and history
- Drag a branch onto another to merge or rebase, and see beforehand whether it would conflict.
- Move a branch to another commit by dragging its label there, or from the commit's menu.
- Update a branch you're not on from its remote, by hand or after every fetch; start a new branch from any label.
- Interactive rebase, cherry-pick, revert, and hard or soft reset.
- Stacked branches, and what changed when a branch was force-pushed; the remote's version of a branch rebased elsewhere, once it's clear none of your commits would be lost.
- Tags with release notes; patches; pruning branches that are merged or gone.
- Push to any of your remotes, or the branches and tags a remote is missing, chosen from a list; moving a repository to a new address copies every branch across.
- Find the commits a branch is missing, search them by ticket IDs, and cherry-pick the ones a release needs.

→ [More about branches](docs/features.md#branches-merging-and-rewriting-history)

### Finding out who, what and why
- Blame, going back through older versions of each line.
- File and folder history, comparing two branches or commits, and bisect.

→ [More about investigating](docs/features.md#who-changed-what-and-why)

### Pull requests, CI and issues
- Pull and merge requests in the app: open, review, comment and merge, and see an open one from its branch's commit. On GitHub, GitLab, Bitbucket, Codeberg, and other Forgejo or Gitea servers.
- Checks drawn as streams flowing into the verdict, over a timeline of each workflow run.
- CI status on every commit (merges show it on their own dot), and re-running failed or cancelled jobs. Bitbucket Pipelines too, with each step's log.
- GitHub, GitLab, Codeberg, Forgejo, Gitea, Jira and Linear issues, with branches named after them.
- Code owners offered as reviewers when you open a pull request.
- Your forks on GitHub, GitLab, Bitbucket and Codeberg: how far behind each is, and syncing them with their originals, by hand or by themselves.

→ [More about pull requests](docs/features.md#pull-requests-and-remotes)

### Working as a team
- Git LFS locks: see who holds what, lock and unlock, and get reminders.
- A warning when a file you're changing was also changed on another branch.
- Fetch latest on a schedule (never merging), so a big update is waiting in the morning.

→ [More about teams](docs/features.md#working-as-a-team)

### Game projects and big files
- Fast Git LFS downloads, with file counts, time left and a disk space check.
- Unreal actors listed by name, and Unity Smart Merge for scenes and prefabs.
- Sparse checkouts, git's speed-ups, and finding what makes a repository big.

→ [More about game projects](docs/features.md#game-projects-big-files-and-git-lfs)

### Safety nets
- Undo for almost everything, and a list of your actions with Undo on each.
- Backups of branches before they're deleted or rewritten, protected branches, and recovering lost commits.
- A fetch keeps a branch the remote no longer has when its work isn't anywhere else here, and asks what to do with it.

→ [More about safety nets](docs/features.md#safety-nets)

### Comfortable every day
- Tabs you can drag into any order, worktrees and submodules; a start screen with every recent repository's state.
- On Windows, repositories inside WSL use the git installed there, with its settings, SSH keys and hooks.
- Workspaces for sets of tabs, with every open repository's branch and state at a glance.
- A command palette and keyboard shortcuts for everything, and your own commands in the menus and the palette, like a script that deploys a branch.
- A View panel over the commits for the theme, the graph's look, and the list's columns and rows, each seen straight away.
- Dark and light themes, the four Catppuccin ones, and themes of your own, with every colour to change, to share as a file or as text; and colour-blind safe palettes.
- Open in your editor or terminal; export your settings and import them on another computer.
- In English, Chinese (Simplified), French and Russian, following your computer's language.
- Identities like Work and Personal, each with its own name, email, signing key and SSH key, and several accounts on the same site.
- A small window for your SSH key's passphrase or an HTTPS password when git asks, never kept.
- Automatic, signed updates, and What's new after each one.

→ [More about the app](docs/features.md#tabs-repositories-and-the-start-screen) · [keyboard shortcuts](docs/features.md#keyboard-shortcuts)

## Download

Get the latest version from the [releases page](https://github.com/shikoko/tributary/releases):

- **macOS:** the `.dmg`, one app for Apple Silicon and Intel.
- **Windows:** the `_x64-setup.exe`, or the `_arm64-setup.exe` for Windows on ARM (like a Snapdragon laptop). **Install** puts Tributary in your user folder, with no administrator needed; **Custom install** installs it for everyone on the PC (in Program Files) or somewhere else. For IT tools it installs silently: `/S` for the person running it, `/S /ALLUSERS` for everyone (from an administrator), and `/D=<folder>` for another folder. Uninstalling (Settings → Apps) opens Tributary's own window, which can remove your settings too.
- **Windows, without installing** (from 0.27.0 on): the `_x64-portable.zip`, or the `_arm64-portable.zip` for Windows on ARM. Unpack it into any folder and open `tributary.exe`. Your settings are kept in the `data` folder beside it, so you can carry them along, on a USB stick say ([more about it](docs/features.md#make-it-yours)).
- **Linux:** the `_amd64.AppImage`, or the `_aarch64.AppImage` for 64-bit ARM (like a Raspberry Pi 4 or 5 with a 64-bit system). Make it executable (`chmod +x Tributary_*.AppImage`, or in the file's Properties) and open it. It runs on most distributions from 2022 on, like Ubuntu 22.04 and newer. It's less tested than the Mac and Windows versions: reports and fixes are welcome.
- **Fedora** (from 0.26.0 on): add Tributary's repository once, then install it with dnf, which keeps it up to date with the rest of your system:

  ```bash
  sudo dnf copr enable shikoko/tributary
  sudo dnf install tributary
  ```

  Each release also has the same package as `.rpm` files (`.x86_64.rpm`, and `.aarch64.rpm` for 64-bit ARM), for other systems that use them. Installed from the file, it isn't updated.

Tributary updates itself after that (on Fedora, dnf does). The portable version tells you when there's a new one, to download and unpack into the same folder. Tributary needs [git](https://git-scm.com) installed (and [Git LFS](https://git-lfs.com) for repositories that use it).

The installers aren't code-signed yet, so the first launch needs one extra step:

- **macOS, "Tributary Not Opened":** click **Done**, then open **System Settings → Privacy & Security**, scroll down to **Security** and click **Open Anyway** next to Tributary. Open it again and choose **Open Anyway**. On macOS 14 and earlier, you can instead Control-click the app in Applications and choose **Open**.
- **macOS, "is damaged" (or it still won't open):** move it to Applications and run `xattr -cr /Applications/Tributary.app` once in Terminal.
- **Windows:** if SmartScreen warns you, choose **More info → Run anyway**.

It's only needed once: the updates Tributary installs itself open straight away.

Windows code signing is being set up: free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org). How the Windows downloads will be signed, and who approves it, is in the [code signing policy](https://shikoko.github.io/tributary/code-signing.html).

To check that a file you downloaded is the one GitHub built from this repository (from 0.17.1 on), with the [GitHub CLI](https://cli.github.com):

```
gh attestation verify Tributary_0.17.1_x64-setup.exe -R shikoko/tributary
```

On Linux, only the AppImage updates itself, and dnf updates the Fedora package: a copy built from source (see below) isn't offered updates.

## Build from source

You need [Node.js](https://nodejs.org) 20 or newer, [Rust](https://rustup.rs) and [Tauri's prerequisites](https://tauri.app/start/prerequisites/) for your system. Then:

```bash
npm install
```

```bash
npm run tauri dev
```

[docs/development.md](docs/development.md) covers trying the interface in a browser, the tests, building installers, releasing, and how the code is laid out.

## Support Tributary

Tributary is made by one person in their spare time, and stays free, with no ads and no tracking. If it's made git a little easier for you or your team, please consider supporting it on GitHub Sponsors: it pays for the time behind every new feature and fix. Bug reports and ideas help a lot too: see [CONTRIBUTING.md](CONTRIBUTING.md).

<p>
  <a href="https://github.com/sponsors/shikoko"><img src="docs/images/support.svg" alt="Support Tributary on GitHub Sponsors" height="44"></a>
</p>

## License

[MIT](LICENSE).

**No warranty.** Tributary is provided as is, without any warranty, as the licence says. It takes care with your work: changes go through your own git, branches are backed up before they're rewritten or deleted, and most things can be undone. But any program can have bugs, so keep your work pushed to a remote, and keep backups of anything you can't afford to lose. If commits do go missing, **Repository → History → Recover Commits** (or `git reflog`) can usually bring them back.

The interface uses [Google Sans](https://fonts.google.com/specimen/Google+Sans) and [JetBrains Mono](https://www.jetbrains.com/lp/mono/), both under the [SIL Open Font License 1.1](https://openfontlicense.org). 3D models are shown with [three.js](https://threejs.org) (MIT), code is coloured with [highlight.js](https://highlightjs.org) (BSD-3-Clause), and four of the themes are [Catppuccin](https://catppuccin.com)'s (MIT). [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) has the licences of everything Tributary is made with.

[Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md) · [Code signing policy](https://shikoko.github.io/tributary/code-signing.html)
