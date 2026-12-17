// Dropping a label on a commit: the menu of what it can do there, and its "Do this every time I
// drop a branch" tick box, which makes the item picked with it ticked what a drop does straight
// away from then on. Holding Shift as you drop shows the menu again, where unticking the box
// goes back to asking. Settings → General has the same choice.
import type { CommitRow } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import type { MenuContext } from "./context";
import { moveItems } from "./moveItems";
import { mergeItems } from "./shared";
import { t } from "../i18n";

/**
 * What dropping a label on a commit does: show the menu ("ask"), or one of its items straight
 * away: move the branch there (and push it), merge it into the checked-out branch (with a merge
 * commit, or squashed), or rebase the checked-out branch onto it.
 */
export type BranchDrops = "ask" | "move" | "movePush" | "merge" | "mergeCommit" | "squash" | "rebase";
export type DropKind = Exclude<BranchDrops, "ask">;

/** The remembered choice, and what changes it. */
export type DropDefault = { choice: BranchDrops; set: (choice: BranchDrops) => void };

/**
 * The drop menu's items for label `revision` dropped on commit `target`, each with the name it's
 * remembered by: moving it there (a local branch, `local`, that isn't there already), then
 * pushing it there too (one with a remote branch), then merging and rebasing. None for the
 * checked-out branch, whose menu resets it instead.
 */
export function dropChoices(ctx: MenuContext, revision: string, target: CommitRow, local: boolean): { kind: DropKind; item: MenuItem }[] {
  if (local && revision === ctx.snapshot.headBranch) return [];
  const [move, push] = local ? moveItems(ctx, revision, target) : [];
  const [merge, mergeCommit, squash, rebase] = mergeItems(ctx, revision, revision);
  const choices: { kind: DropKind; item: MenuItem }[] = [];
  if (move) choices.push({ kind: "move", item: move });
  if (push) choices.push({ kind: "movePush", item: push });
  choices.push({ kind: "merge", item: merge }, { kind: "mergeCommit", item: mergeCommit }, { kind: "squash", item: squash }, { kind: "rebase", item: rebase });
  return choices;
}

/**
 * The item a drop does straight away for the remembered `choice`, or null when it shows the
 * menu: nothing is remembered, the label is the checked-out branch's, the menu has no such
 * item there (a remote branch or a tag can't be moved, nor a branch onto its own commit), or
 * it's turned off (checked out in another worktree, a merge under way), where the menu says
 * why. "Move it there and push it" just moves a branch with no remote branch to push to.
 */
export function dropChoice(ctx: MenuContext, revision: string, target: CommitRow, local: boolean, choice: BranchDrops): MenuItem | null {
  if (choice === "ask") return null;
  const choices = dropChoices(ctx, revision, target, local);
  const found = choices.find(({ kind }) => kind === choice) ?? (choice === "movePush" ? choices.find(({ kind }) => kind === "move") : undefined);
  return found && !found.item.disabled ? found.item : null;
}

/**
 * The drop menu's items, separated before the merges, with the tick box last when `remember`
 * is given. The box starts ticked when the remembered choice is in this menu (opened with
 * Shift); picking an item with it ticked remembers that item, and unticking it then forgets
 * the remembered choice straight away.
 */
export function dropItems(ctx: MenuContext, revision: string, target: CommitRow, local: boolean, remember?: DropDefault): MenuItem[] {
  const choices = dropChoices(ctx, revision, target, local);
  if (choices.length === 0) return [];
  const remembered = remember !== undefined && choices.some(({ kind }) => kind === remember.choice);
  let ticked = remembered;
  const items = choices.map(({ kind, item }, index): MenuItem => ({
    ...item,
    separated: kind === "merge" && index > 0,
    onSelect: () => {
      if (remember && ticked) remember.set(kind);
      item.onSelect();
    },
  }));
  if (!remember) return items;
  items.push({
    label: t("branchDrops.doThisEveryTimeIDropABranch"),
    separated: true,
    checked: ticked,
    stays: true,
    onSelect: () => {
      ticked = !ticked;
      if (!ticked && remembered) remember.set("ask");
    },
  });
  return items;
}
