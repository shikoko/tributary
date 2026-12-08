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
  <a href="#highlights"><b>Highlights</b></a> ·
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

<p align="center">
  Tributary is free and open source, with no ads and no tracking, made by one person in their spare time.<br>
  Your support means a lot, and helps keep it going.<br><br>
  <a href="https://github.com/sponsors/shikoko"><img src="docs/images/support.svg" alt="Support Tributary on GitHub Sponsors" height="44"></a>
</p>

## See it in action

<p align="center">
  <img src="docs/images/clips/history.webp" alt="Tributary in use: a commit chosen in the graph, its changes coloured by syntax, then the feature/export branch dragged onto main and merged, and the merge undone with one click" width="100%">
</p>

## Why Tributary

- **Clear and comfortable.** A colourful graph that's easy to follow, diffs coloured by syntax, a command palette for everything, and short guided tours to show you around.
- **Hard to lose work.** Almost everything has Undo, your uncommitted changes are snapshotted every few minutes, and branches are backed up before they're rewritten or deleted.
- **Works wherever your code lives.** Pull requests, checks and issues on GitHub, GitLab (gitlab.com or your own server), Codeberg and other Forgejo servers; commits and branches open on Bitbucket too, and everything else works with any git server. Your forks on GitHub stay in sync with their originals.
- **At home with big files.** Textures, models, sounds and Unreal or Unity files show as what they are, Git LFS downloads are fast and checked for disk space, and locks are part of the everyday flow.
- **Simple mode for artists, designers and writers.** It gives anyone who doesn't live in git just what they need: Get latest, their changes, Submit.
- **Built for big repositories.** History is read directly with [gitoxide](https://github.com/GitoxideLabs/gitoxide), only the rows on screen are drawn, and the changes git makes run through your own git, exactly as on the command line.

## Highlights

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/clips/simple.webp" alt="Simple mode: Get latest brings in a teammate's work, then a message is typed and Submit sends the changes"><br>
      <b>Simple mode</b><br>
      Get latest, your changes with their locks, and one Submit button. No branches or graph to learn.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/art-diff.webp" alt="A Photoshop texture's changes, swiped across, faded over with onion skin, and its changed pixels lit up"><br>
      <b>See what changed in your art</b><br>
      PSD, TGA, DDS, EXR and more, SVGs, Blender and Unreal thumbnails, with swipe, onion skin and changed pixels. Pictures written into text files, like base64 icons in a stylesheet, show as pictures too.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/release-notes/v0.22.0/codeberg.webp" alt="A pull request on Codeberg opened from its badge, with its checks and reviews, and merged"><br>
      <b>Pull requests on GitHub, GitLab and Codeberg</b><br>
      Reviews, checks, comments and merging, in the app, whichever of them your code lives on. Forgejo servers of your own too.
    </td>
    <td width="50%" valign="top">
      <img src="docs/release-notes/v0.16.0/forks.webp" alt="Your forks on GitHub, how far behind their originals each is, and one synced"><br>
      <b>Keep your forks in sync</b><br>
      Every fork you have on GitHub, how far behind its original it is, and syncing it in one click, or by itself.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/clips/checks.webp" alt="A pull request's checks drawn as streams flowing together into one river and the verdict, Failing, above a timeline of the checks"><br>
      <b>Checks at a glance</b><br>
      Every check a stream flowing into the verdict, and a timeline of each workflow run.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/conflicts.webp" alt="A merge conflict in store.ts resolved in the app with Mine, then theirs"><br>
      <b>Conflicts, resolved in the app</b><br>
      Mine, theirs, both or your own edit for text; a whole version for assets.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/release-notes/v0.9.0/drag-cherry-pick.webp" alt="A commit dragged onto a branch's label to cherry-pick it, then Undo"><br>
      <b>Drag and drop, then Undo</b><br>
      Drag a branch to merge or rebase it, or a commit to copy it onto another branch. Almost everything can be undone.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/models.webp" alt="A 3D model before and after, turned in both views at once, and a sound's waveforms"><br>
      <b>3D models, sounds and video</b><br>
      Models in two views that turn together, sounds as waveforms, videos side by side.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/clips/team.webp" alt="Team activity opened from the View menu: the team's commits each day, kinds of work, hotspots and a card for each person"><br>
      <b>Team activity</b><br>
      Who's working on what, the files changed most, and the branches in progress.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/shelves.webp" alt="Shelving changes with a description, and opening a teammate's shelf"><br>
      <b>Shelves</b><br>
      Share unfinished work for a review without committing it to a branch, as in Perforce.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/clips/project-setup.webp" alt="The project setup check, with a fix for each problem it found"><br>
      <b>Project setup check</b><br>
      Finds what's wrong with an Unreal or Unity project's git setup, and fixes it.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/what-makes-it-big.webp" alt="What makes this repository big: a map of the biggest files in all of the history, coloured by kind"><br>
      <b>What makes it big</b><br>
      The biggest files in all of the history, by kind and folder, and moving them into Git LFS.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/clips/local-history.webp" alt="Local history: snapshots of uncommitted work, each with the files it kept and Restore"><br>
      <b>Local history</b><br>
      Your uncommitted work, kept every few minutes, to put back after a crash or an overwrite.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/tour.webp" alt="A guided tour stepping through the graph, your branch, your changes, and Fetch, Pull and Push"><br>
      <b>Guided tours</b><br>
      Short tours that point at the real thing, offered once, and easy to turn off.
    </td>
  </tr>
</table>

## Everything it does

One line each here; the [feature guide](docs/features.md) has the details.

### History and the graph
- A colourful commit graph, with branches, remote branches, tags and stashes labelled.
- Search by message, author, branch, file (`*.psd`) or code.
- Hide, solo or highlight branches; highlight an author's commits.
- Changes made outside the app show up as they happen.
- Smooth on long histories: only the rows on screen are drawn.

→ [More about the graph](docs/features.md#the-commit-graph)

### Changes and committing
- Diffs coloured by syntax, in one column or side by side, stepping to the same file in the older or newer commit.
- Stage, unstage or discard whole files, hunks or single lines.
- Changed files as a list or as a tree of their folders, with a whole folder staged at once.
- The Commit button says which branch you commit to, and can commit to a new branch, named from the summary.
- The branch's Jira or Linear issue in the summary, message templates and co-authors.
- Commit messages written with AI from your staged changes, only when you ask: Claude, OpenAI or Gemini with your own key, or a model on your own computer.
- Edit an earlier commit's message or contents, fix it up or split it; signed commits with GPG or SSH.
- Warnings before committing file names that break on Windows or macOS, and missing Unity `.meta` files.

→ [More about changes](docs/features.md#changes-line-by-line) · [committing](docs/features.md#committing)

### Branches and history
- Drag a branch onto another to merge or rebase, and see beforehand whether it would conflict.
- Interactive rebase, cherry-pick, revert, and hard or soft reset.
- Stacked branches, and what changed when a branch was force-pushed; the remote's version of a branch rebased elsewhere, once it's clear none of your commits would be lost.
- Tags with release notes; patches; pruning branches that are merged or gone.
- Push the branches or tags a remote is missing, chosen from a list; moving a repository to a new address copies every branch across.

→ [More about branches](docs/features.md#branches-merging-and-rewriting-history)

### Finding out who, what and why
- Blame, going back through older versions of each line.
- File and folder history, comparing two branches or commits, and bisect.

→ [More about investigating](docs/features.md#who-changed-what-and-why)

### Pull requests, CI and issues
- Pull and merge requests in the app: open, review, comment and merge, and see an open one from its branch's commit. On Codeberg and other Forgejo servers too.
- Checks drawn as streams flowing into the verdict, over a timeline of each workflow run.
- CI status on every commit (merges show it on their own dot), and re-running failed jobs.
- GitHub, GitLab, Codeberg, Jira and Linear issues, with branches named after them.
- Code owners offered as reviewers when you open a pull request.
- Your forks on GitHub: how far behind each is, and syncing them with their originals, by hand or by themselves.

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
- A command palette and keyboard shortcuts for everything.
- A View panel over the commits for the theme, the graph's look, and the list's columns and rows, each seen straight away.
- Dark and light themes, your own accent and graph colours, and colour-blind safe palettes.
- Open in your editor or terminal; export your settings and import them on another computer.
- Automatic, signed updates, and What's new after each one.

→ [More about the app](docs/features.md#tabs-repositories-and-the-start-screen) · [keyboard shortcuts](docs/features.md#keyboard-shortcuts)

## Download

Get the latest version from the [releases page](https://github.com/shikoko/tributary/releases):

- **macOS:** the `.dmg`, one app for Apple Silicon and Intel.
- **Windows:** the `_x64-setup.exe`, or the `_arm64-setup.exe` for Windows on ARM (like a Snapdragon laptop). **Install** puts Tributary in your user folder, with no administrator needed; **Custom install** installs it for everyone on the PC (in Program Files) or somewhere else. For IT tools it installs silently: `/S` for the person running it, `/S /ALLUSERS` for everyone (from an administrator), and `/D=<folder>` for another folder. Uninstalling (Settings → Apps) opens Tributary's own window, which can remove your settings too.
- **Linux:** the `_amd64.AppImage`, or the `_aarch64.AppImage` for 64-bit ARM (like a Raspberry Pi 4 or 5 with a 64-bit system). Make it executable (`chmod +x Tributary_*.AppImage`, or in the file's Properties) and open it. It runs on most distributions from 2022 on, like Ubuntu 22.04 and newer. It's less tested than the Mac and Windows versions: reports and fixes are welcome.

Tributary updates itself after that. It needs [git](https://git-scm.com) installed (and [Git LFS](https://git-lfs.com) for repositories that use it).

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

On Linux, only the AppImage updates itself: a copy built from source (see below) isn't offered updates.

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

The interface uses [Google Sans](https://fonts.google.com/specimen/Google+Sans) and [JetBrains Mono](https://www.jetbrains.com/lp/mono/), both under the [SIL Open Font License 1.1](https://openfontlicense.org). 3D models are shown with [three.js](https://threejs.org) (MIT), and code is coloured with [highlight.js](https://highlightjs.org) (BSD-3-Clause). [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) has the licences of everything Tributary is made with.

[Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md) · [Code signing policy](https://shikoko.github.io/tributary/code-signing.html)
