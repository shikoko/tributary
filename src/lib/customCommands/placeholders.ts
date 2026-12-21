// The values in a custom command ({branch}, {ask:Message}): finding them, filling them in, and suggesting a name for one mistyped.
import { t } from "../../i18n";
import { type CommandValues, type CustomCommand, PLACEHOLDERS, type Placeholder } from "./model";

/** A value in braces, "{branch}" or "{ask:Version}" (or one Tributary doesn't know, like "{repo_path}"), or a brace written twice. */
const BRACED = /\{\{|\}\}|\{([a-zA-Z][\w.-]*)(?::([^{}]*))?\}/g;

/** Each {…} in `text`: its name, or "ask" with its label. "{{" and "}}" are a brace. */
function* braced(text: string): Generator<{ at: number; length: number; name: string; label?: string }> {
  for (const match of text.matchAll(BRACED)) {
    if (match[0] === "{{" || match[0] === "}}") continue;
    yield { at: match.index, length: match[0].length, name: match[1], label: match[2] };
  }
}

/** A value asked for: {ask:Version} → "Version"; {ask} → "Value". */
const askLabel = (label: string | undefined) => label?.trim() || t("customCommandDialog.value");

/** What a command's program and arguments use: the values it needs, what it asks for, and what Tributary doesn't know. */
export function placeholdersOf(command: Pick<CustomCommand, "program" | "args">): { uses: Set<Placeholder>; asks: string[]; unknown: string[] } {
  const uses = new Set<Placeholder>();
  const asks: string[] = [];
  const unknown: string[] = [];
  for (const text of [command.program, ...command.args]) {
    for (const { name, label } of braced(text)) {
      if (name === "ask") {
        const asked = askLabel(label);
        if (!asks.includes(asked)) asks.push(asked);
      } else if ((PLACEHOLDERS as readonly string[]).includes(name) && label === undefined) {
        uses.add(name as Placeholder);
      } else {
        const typed = label === undefined ? `{${name}}` : `{${name}:${label}}`;
        if (!unknown.includes(typed)) unknown.push(typed);
      }
    }
  }
  return { uses, asks, unknown };
}

/** `text` with its values filled in; what's missing (or asked for but not typed yet) is shown as `missing` gives it. */
export function fill(text: string, values: CommandValues, missing: (name: string) => string = (name) => `{${name}}`): string {
  return fillParts(text, values, missing)
    .map((part) => part.text)
    .join("");
}

/** A piece of `text` with its values filled in: as typed, a value filled in, or one that's missing (shown as `missing` gives it). */
export interface FilledPart {
  text: string;
  kind: "typed" | "value" | "missing";
}

/** `text` with its values filled in, in pieces, to show which parts are values. */
export function fillParts(text: string, values: CommandValues, missing: (name: string) => string = (name) => `{${name}}`): FilledPart[] {
  const parts: FilledPart[] = [];
  const add = (piece: string, kind: FilledPart["kind"]) => {
    if (piece === "" && kind === "typed") return;
    const last = parts[parts.length - 1];
    if (last && last.kind === "typed" && kind === "typed") last.text += piece;
    else parts.push({ text: piece, kind });
  };
  let from = 0;
  for (const match of text.matchAll(BRACED)) {
    add(text.slice(from, match.index), "typed");
    from = match.index + match[0].length;
    if (match[0] === "{{") add("{", "typed");
    else if (match[0] === "}}") add("}", "typed");
    else if (match[1] === "ask") {
      const label = askLabel(match[2]);
      if (label in values.asked) add(values.asked[label], "value");
      else add(missing(`ask:${label}`), "missing");
    } else if ((PLACEHOLDERS as readonly string[]).includes(match[1]) && match[2] === undefined) {
      const value = values[match[1] as Placeholder];
      if (value === null) add(missing(match[1]), "missing");
      else add(value, "value");
    } else add(match[0], "typed");
  }
  add(text.slice(from), "typed");
  return parts;
}

/** `text` in pieces: the values Tributary fills in ({folder}, {ask:Version}) apart from what's typed around them, to pick them out. */
export function valueParts(text: string): { text: string; value: boolean }[] {
  const parts: { text: string; value: boolean }[] = [];
  let from = 0;
  for (const found of braced(text)) {
    const known = found.name === "ask" || ((PLACEHOLDERS as readonly string[]).includes(found.name) && found.label === undefined);
    if (!known) continue;
    if (found.at > from) parts.push({ text: text.slice(from, found.at), value: false });
    parts.push({ text: text.slice(found.at, found.at + found.length), value: true });
    from = found.at + found.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), value: false });
  return parts;
}

/** Names people give the values Tributary fills in, from other tools and by guessing, all lower case without "_" or "-". */
const ALIASES: Record<Placeholder, readonly string[]> = {
  sha: ["commit", "commitid", "commitsha", "commithash", "hash", "rev", "revision", "oid", "id"],
  branch: ["branchname", "ref", "refname", "currentbranch", "headbranch", "headref"],
  remote: ["remoteurl", "remoteaddress", "url", "origin", "originurl", "upstream", "upstreamurl"],
  folder: [
    "repopath",
    "repodir",
    "repofolder",
    "repositorypath",
    "repositorydir",
    "repositoryfolder",
    "path",
    "dir",
    "directory",
    "cwd",
    "pwd",
    "workdir",
    "workingdir",
    "workingdirectory",
    "worktree",
    "root",
    "rootdir",
    "toplevel",
    "projectdir",
    "projectpath",
    "projectfolder",
    "folderpath",
  ],
  repository: ["repo", "reponame", "repositoryname", "name", "project", "projectname", "foldername"],
};

/** How many letters are different between `a` and `b` (added, left out or changed). */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The value someone most likely meant by a name Tributary doesn't know: {folder} for {repoPath}, {branch} for {brnach}. */
export function suggestPlaceholder(name: string): Placeholder | null {
  const plain = name.toLowerCase().replace(/[_.\s-]/g, "");
  for (const placeholder of PLACEHOLDERS) if (plain === placeholder || ALIASES[placeholder].includes(plain)) return placeholder;
  // A slip of the keyboard: a letter or two out.
  const close = PLACEHOLDERS.filter((placeholder) => distance(plain, placeholder) <= (placeholder.length > 4 ? 2 : 1));
  return close.length === 1 ? close[0] : null;
}

/** `text` with every {`from`} changed to {`to`}. */
export function renamePlaceholder(text: string, from: string, to: string): string {
  let out = "";
  let at = 0;
  for (const found of braced(text)) {
    if (found.name !== from || found.label !== undefined) continue;
    out += `${text.slice(at, found.at)}{${to}}`;
    at = found.at + found.length;
  }
  return out + text.slice(at);
}

/** Why a command can't run with `values`: a value it needs that isn't there. */
export function missingValue(command: Pick<CustomCommand, "program" | "args">, values: Pick<CommandValues, "sha" | "branch" | "remote">): string | null {
  const { uses } = placeholdersOf(command);
  if (uses.has("branch") && !values.branch) return t("customCommands.needsABranchCheckedOut");
  if (uses.has("remote") && !values.remote) return t("customCommands.needsARemote");
  if (uses.has("sha") && !values.sha) return t("customCommands.needsACommit");
  return null;
}

/** The program and arguments to run, every value filled in. */
export function prepare(command: Pick<CustomCommand, "program" | "args">, values: CommandValues): { program: string; args: string[] } {
  return { program: fill(command.program.trim(), values, () => ""), args: command.args.map((arg) => fill(arg, values, () => "")) };
}
