# Translations

Every word the interface shows is in `en.json`, by key. Each other language has a file of its own next to it, named by its language code (`zh-CN.json`, `ru.json`, `pt-BR.json`), with the same keys and the words in that language. A phrase a language doesn't have yet shows in English.

Git's own messages (errors it prints, its progress) stay in English: the app reads them, so it runs git in English whatever the language.

## Adding a language

1. Copy `en.json` to `<code>.json`, with the code as [BCP 47](https://www.rfc-editor.org/info/bcp47) writes it: `zh-CN` for Simplified Chinese, `zh-TW` for Traditional, `ru`, `de`, `pt-BR`.
2. List it in `../languages.ts`: its code, its name in itself (`简体中文`, `Русский`) and its name in English (`Chinese (Simplified)`, `Russian`). The pickers show both.
3. Translate the values. Never change a key.
4. Run `npm run i18n:check` until it passes.

The language pickers (Settings → General, and the globe under the start screen's buttons) appear once there's a language besides English. People choose one there, or get their system's language when there's a file for it (by language and script: a Traditional Chinese system isn't given Simplified).

## Keys

Keys are an area and a name, like `welcome.openRepositoryKey`: the area is the part of the app the phrase is in. They're names, not the words: a key stays the same when its English changes.

Phrases in the `done.` area say what an action has just done ("Pushed main to origin"), in the message shown after it. Phrases in the `failed.` area say why one couldn't be done ("Write a commit message first."), in the message shown instead.

## Placeholders

`{name}` in a phrase is filled in by the app: a branch, a file, a number, or another phrase. Keep every placeholder the English has, spelled the same, and put each where your language needs it. Don't add any.

```json
"shared.mergeLabelIntoValue": "Merge {label} into {value}",
```

```json
"shared.mergeLabelIntoValue": "将 {label} 合并到 {value}",
```

Some placeholders are filled with another phrase that's translated on its own, like `{commits}` with "3 commits" (from `count.commit`), and some with something drawn: a name in bold, a link or a button. Either way the words around it are yours to order.

A phrase that starts or ends with a space is joined to something else by the app. Keep that space where your language has one between words, and leave it out where it doesn't (Chinese and Japanese).

## Numbers

A phrase that depends on a number has a form for each plural category, with the key's ending saying which: English has `_one` and `_other`.

```json
"count.file_one": "{count} file",
"count.file_other": "{count} files",
```

Your file has the forms your language has, from [Unicode's plural rules](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html): Chinese, Japanese and Korean only `_other`; Russian, Ukrainian and Polish `_one`, `_few`, `_many` and `_other`; French and Spanish `_one`, `_many` and `_other`; Arabic all six. `npm run i18n:check` lists any missing, and any your language doesn't use.

```json
"count.file_one": "{count} файл",
"count.file_few": "{count} файла",
"count.file_many": "{count} файлов",
"count.file_other": "{count} файла",
```

The app picks the form by the number, so `_one` is also used for 21 and 31 in Russian: write `{count}` in it rather than "one".

Any other number in a phrase can choose its words too, with a plural block around it, as ICU messages are written. `#` is the number, and `=0`, `=1` and so on match an exact one first:

```json
"checkSummary.someOfAllFailed": "{some, plural, one {# из {all} не прошла} other {# из {all} не прошли}}",
```

Use them only where your language needs them; English rarely does.

## Words

- **Plain and everyday**, as the English is: short sentences, no jargon beyond git's. Say what happens, as you'd tell a colleague.
- **Git's words** stay as git users in your language say them. Where they keep the English (commit, branch, merge, rebase, push, pull, fetch, stash, tag, HEAD, cherry-pick are often left as they are), keep it; where there's a usual word, use it. Be consistent across the file: [GLOSSARY.md](GLOSSARY.md) lists the words that come up most, what each means here, and the words each language chose.
- **Names stay as they are**: Tributary, GitHub, GitLab, Bitbucket, Codeberg, Forgejo, Git LFS, Unity, Unreal, Jira, Linear, and commands in code like `git reflog`.
- **Keys on the keyboard** (Ctrl, Shift, Enter, Esc) stay as the keyboard shows them.
- **Punctuation** is your language's: full-width in Chinese, « » in Russian and French if that's usual.
- Menus and buttons are short: keep them about as long as the English where you can, as space is tight.

## The same phrase in two places

Some English phrases are under more than one key, like "Uncommitted changes" in the list and in a working tree's details. Word them the same under each key, so the same thing reads the same everywhere.

Where your language can't, because English uses one phrase for two things (a noun on a label and a verb on a button, like "Stash") or because the words agree with something around them that English doesn't mark, list the phrase under your language in `../twoWays.json`, with the reason:

```json
"xx": {
  "Stash": "A noun on the commit's label, a verb on the dialog's button"
}
```

A phrase listed with `null` was worded two ways when this check came in and hasn't been looked at yet: make it read the same, or put the reason in place of `null`. Take a phrase out of the list once it reads the same everywhere.

## Checking

```bash
npm run i18n:check
```

It runs the translation tests (`src/i18n/*.test.ts`), which `npm test` and the checks on every pull request run too. For each language's file they list:

- **missing** phrases, plural forms among them (an empty one counts as missing);
- **extra** ones: keys English doesn't have, or plural forms your language doesn't use;
- **placeholders** lost or made up, and plural blocks that aren't closed or have no `other` form;
- **phrases worded two ways**: an English phrase under several keys that reads differently under some of them, unless `../twoWays.json` lists it (see above).

They also check `languages.ts` lists each file. When English gains a phrase, every language needs it before the checks pass: add it in the same pull request, or in English for now if there's nobody to translate it.

Send one language per pull request.
