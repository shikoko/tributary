// The repository a custom command runs in, and the values it fills in there.
import { type CommandValues, type CustomCommand, folderName, samePath } from "./model";

/** What a command was picked on: a commit, a branch's label, or nothing (the command palette: the checked-out commit and branch). */
export type CommandTarget =
  | { kind: "commit"; sha: string }
  /** `remote`: the remote the branch goes with, if it has one. */
  | { kind: "branch"; branch: string; sha: string; remote: string | null }
  | { kind: "head" };

/** What the values come from in the open repository. */
export interface CommandRepository {
  path: string;
  headCommit: string | null;
  headBranch: string | null;
  /** The remote the checked-out branch pulls from, like "origin/main". */
  upstream: string | null;
  remotes: string[];
}

/**
 * The repository a command's page in Settings shows it on, and tries it in: the open one when
 * the command is offered there (in every repository, or in that one among others), or else the
 * first one it's kept to; null with neither.
 */
export function shownRepository(command: Pick<CustomCommand, "repositories">, open: string | null): string | null {
  if (command.repositories.length === 0) return open;
  if (open !== null && command.repositories.some((path) => samePath(path, open))) return open;
  return command.repositories[0];
}

/**
 * A repository that may not be open, as read from its folder: its checked-out commit and
 * branch, and the branch it pulls from (`summary`, null when it couldn't be read), and its
 * remotes' names.
 */
export function repositoryFrom(
  path: string,
  summary: { head: string | null; branch: string | null; upstream: string | null } | null,
  remotes: { name: string }[],
): CommandRepository {
  return {
    path,
    headCommit: summary?.head ?? null,
    headBranch: summary?.branch ?? null,
    upstream: summary?.upstream ?? null,
    remotes: remotes.map((remote) => remote.name),
  };
}

/** The remote a run uses: the branch's own, the checked-out branch's, origin, or the first. */
export function remoteFor(repository: CommandRepository, target: CommandTarget): string | null {
  const own = target.kind === "branch" ? target.remote : repository.upstream ? remoteOf(repository.upstream, repository.remotes) : null;
  if (own && repository.remotes.includes(own)) return own;
  return repository.remotes.includes("origin") ? "origin" : (repository.remotes[0] ?? null);
}

/** "origin" for "origin/feature/x", knowing the remotes' names (one may have a slash in it). */
function remoteOf(name: string, remotes: string[]): string | null {
  return remotes.filter((remote) => name.startsWith(`${remote}/`)).sort((a, b) => b.length - a.length)[0] ?? null;
}

/** What a run from `target` fills in; `addresses`: each remote's address, by name, as far as they're known. */
export function valuesFor(repository: CommandRepository, target: CommandTarget, addresses: Record<string, string>, asked: Record<string, string> = {}): CommandValues {
  const remote = remoteFor(repository, target);
  return {
    sha: target.kind === "head" ? repository.headCommit : target.sha,
    branch: target.kind === "branch" ? target.branch : repository.headBranch,
    // Its address, or (until that's known) its name.
    remote: remote === null ? null : (addresses[remote] ?? remote),
    folder: repository.path,
    repository: folderName(repository.path),
    asked,
  };
}
