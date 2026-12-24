// Protected branches, as the interface shows them: a shield wherever a branch has its icon.
// What protection stops is in menus/labelMenus.tsx (deleting) and useActions (rewriting).
import { createContext, useContext } from "react";
import { t } from "../i18n";

/** A branch, or a tag or stash, which can't be protected: a label's pill or a sidebar entry. */
interface Named {
  kind: string;
  name: string;
  /** For a pill, which is a "branch" on a remote too: whether it's a local one. */
  local?: boolean;
}

/**
 * The protected branch a label stands for: its name, or null when it isn't one. A remote's
 * copy goes by the branch's own name ("main" for "origin/main"), as deleting it does.
 */
export function protectedName(label: Named, names: readonly string[], remotes: readonly string[]): string | null {
  const onRemote = label.kind === "remote" || (label.kind === "branch" && label.local === false);
  if (label.kind !== "branch" && !onRemote) return null;
  // The longest remote that fits, as one can be named like the start of another ("team", "team/fork").
  const remote = onRemote ? remotes.filter((name) => label.name.startsWith(`${name}/`)).sort((a, b) => b.length - a.length)[0] : undefined;
  if (onRemote && remote === undefined) return null;
  const branch = remote === undefined ? label.name : label.name.slice(remote.length + 1);
  return names.includes(branch) ? branch : null;
}

/** The protected branch a label stands for, or null (see protectedName). */
export type ProtectedAs = (label: Named) => string | null;

/** The open repository's protected branches, for the shield on labels (its contexts give it). */
export const ProtectedBranchesContext = createContext<ProtectedAs>(() => null);

/** Whether a local branch (like the checked-out one, if there is one) is protected. */
export function useProtected(branch: string | null): boolean {
  const protectedAs = useContext(ProtectedBranchesContext);
  return branch !== null && protectedAs({ kind: "branch", name: branch, local: true }) !== null;
}

/** What the shield says when it's pointed at. */
export const describeProtected = (branch: string) => t("refItem.entrynameIsProtectedItCantBe", { entryName: branch });
