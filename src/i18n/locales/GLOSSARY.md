# Glossary

The words that come up again and again, and what each means in Tributary. Use one word for each of them throughout your file: someone who learns "branch" in the sidebar should find the same word in every menu, dialog and message.

Each language lists the words it uses at the end of this file, in a section of its own. Add yours when you translate, and keep to it.

## Git's words

| English | What it is in Tributary |
| --- | --- |
| Repository | A project under Git: a folder with its whole history. |
| Commit | A saved version of the files, with a message; also the button that makes one. |
| Branch | A named line of work that moves on with each commit. |
| Remote | Another copy of the repository, usually on a site such as GitHub; `origin` is a name and stays as it is. |
| Upstream | The remote branch a branch pulls from and pushes to. |
| Tag | A name fixed to one commit, often a release's version. |
| Stash | Changes put aside without a commit, to be put back later. English uses it as a noun ("a stash") and as a verb ("Stash" on a button); see [The same phrase in two places](README.md#the-same-phrase-in-two-places). |
| Fetch | Download a remote's new commits without changing your branches. |
| Pull | Fetch, then bring the new commits into your branch. |
| Push | Send your commits to a remote. |
| Force-push | Push over the remote's commits, replacing them. |
| Sync | Get the remote's new commits, then push yours: Tributary's own button for both. For a fork, bring in the original's new commits. |
| Merge | Join one branch's commits into another. |
| Rebase | Move a branch's commits so they start from another commit. |
| Cherry-pick | Copy one commit onto another branch. |
| Squash | Join several commits into one. |
| Amend | Change the last commit instead of making a new one. |
| Revert | Make a new commit that undoes an older one. |
| Reset | Move a branch back (or forward) to another commit. |
| Conflict | Two changes to the same lines that Git can't join by itself. |
| Staged, Unstaged | Changes picked for the next commit, and those that aren't (yet). |
| Uncommitted changes | Changes in your files that aren't in a commit yet. |
| Working tree | The files you see and edit, as opposed to the history. |
| Worktree | One more working tree of the same repository, in another folder (`git worktree`). |
| Submodule | A repository kept inside another one, fixed to one of its commits. |
| Detached HEAD | Looking at a commit directly rather than at a branch. |
| Ahead, Behind | How many commits a branch has that its upstream doesn't, and the other way round. |
| Git LFS | Git Large File Storage, for big files such as pictures and models. A name: it stays as it is. |
| Lock | Git LFS's way of saying someone is working on a file, so nobody else changes it meanwhile. |

## The sites' words

| English | What it is in Tributary |
| --- | --- |
| Pull request | A request on a site to merge one branch into another, with its review. |
| Merge request | GitLab's name for a pull request. Keep it apart from "pull request", even if your language uses one word for both elsewhere. |
| Draft | A pull request that isn't ready for review yet. |
| Review, Reviewer | Someone reading a pull request's changes and approving them or asking for changes. |
| Check | One automatic test a site runs on a commit (GitHub's word). |
| Job, Pipeline | GitLab's words for a check, and for the run of them all. Bitbucket calls its jobs steps. |
| Fork | Your own copy of someone else's repository on a site. |
| Issue | A bug report or request on a site or tracker (Jira, Linear). |
| Account, Token | Who you're signed in as on a site, and the key the site gives you for that. |

## Tributary's own words

| English | What it is in Tributary |
| --- | --- |
| History, Graph | The list of commits, and the lines beside it that show how branches join and part. |
| Lane | One of the graph's coloured lines: a branch's path through the history. |
| Changes | What a commit or your working tree changes, file by file. |
| Who changed each line | A file's lines with the commit and person that last changed each (Git calls it blame). |
| Local history | Copies of your uncommitted work that Tributary keeps every few minutes, to put files back from. |
| Snapshot | One of those copies. |
| Shelf | Unfinished work shared with the team without a branch. |
| Identity | A name and email to commit as (for example, Work and Personal), with its keys and accounts. |
| Workspace | A group of repositories you switch between together. |
| Custom command | A program of your own that Tributary runs from its menus. |
| Activity | The panel that lists what you did, and every Git command Tributary ran. |
| Command palette | The box (Ctrl+K) where you type to find any command or branch. |
| Tour | A short guided walk through part of the app (Help → Tours). |

## Each language's words

Add a section for your language here, named by its code, with the word you use for each of the words above (only those that aren't the same as the English). For example:

```markdown
### xx

- Branch: …
- Commit: … (noun), … (verb)
```

### ru

- Repository: репозиторий
- Commit: коммит, создать коммит
- Branch: ветка
- Remote: удалённый репозиторий
- Upstream: вышестоящая ветка
- Tag: метка
- Stash: отложенные изменения, отложить
- Fetch: получение изменений, получить
- Pull: подтянуть изменения
- Push: отправка, отправить
- Force-push: принудительная отправка, отправить принудительно
- Sync: синхронизация, синхронизировать
- Merge: слияние, влить
- Rebase: перебазирование, перебазировать
- Cherry-pick: перенос коммита, перенести
- Squash: объединить в один коммит
- Amend: изменить последний коммит
- Revert: отменить коммит
- Reset: сброс, сбросить
- Conflict: конфликт
- Staged, Unstaged: в индексе, вне индекса
- Uncommitted changes: незакоммиченные изменения
- Working tree: рабочее дерево
- Worktree: рабочее дерево
- Submodule: подмодуль
- Detached HEAD: отсоединённый HEAD
- Ahead, Behind: опережение, отставание
- Lock: блокировка, заблокировать
- Pull request: пул-реквест
- Merge request: запрос на слияние
- Draft: черновик
- Review, Reviewer: ревью, рецензент
- Check: проверка
- Job, Pipeline: задание, конвейер
- Fork: форк
- Issue: задача
- Account, Token: аккаунт, токен
- History, Graph: история, граф
- Lane: линия
- Changes: изменения
- Who changed each line: кто изменил каждую строку
- Local history: локальная история
- Snapshot: снимок
- Shelf: полка
- Identity: профиль
- Workspace: рабочее пространство
- Custom command: пользовательская команда
- Activity: активность
- Command palette: палитра команд
- Tour: обзор
