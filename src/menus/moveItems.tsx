// Moving a branch to another commit: dropping its label on the commit, or choosing it from the
// commit's menu. One that isn't checked out just moves (and can be pushed there too); the
// checked-out one is reset, keeping the files or changing them to match.
import type { CommitRow, RepoSnapshot } from "../api";
import { labelledRows } from "../lib/refs";
import { upstreamOf, usualRemote } from "../lib/pushDestinations";
import type { MenuItem } from "../components/ContextMenu";
import { BranchIcon, MoveBranchIcon, PushIcon, ResetIcon } from "../components/Icons";
import { MoveHint } from "../components/MoveHint";
import { canResetTo, splitRemoteBranch, worktreeOf, type MenuContext } from "./context";
import { t } from "../i18n";

/** At most this many branches in "Move a branch here" check how far they'd go. */
const MOST_HINTS = 25;

/** The commit a local branch (or a remote branch, like "origin/testing") is on, among the loaded commits. */
export function tipOf(snapshot: RepoSnapshot, name: string, kind: "branch" | "remote" = "branch"): string | undefined {
  return labelledRows(snapshot).find((row) => row.refs.some((ref) => ref.kind === kind && ref.name === name))?.id;
}

/**
 * "Move testing here", first in the menu of a local branch dropped on a commit, and "Move
 * testing here and push it to origin" for one that goes with a remote branch: a force push
 * when that leaves commits behind there. None when the branch is there already.
 */
export function moveItems(ctx: MenuContext, branch: string, target: CommitRow): MenuItem[] {
  const { snapshot } = ctx;
  const tip = tipOf(snapshot, branch);
  if (tip === target.id || target.kind !== "commit") return [];
  const elsewhere = worktreeOf(ctx, branch);
  const disabled = !ctx.canChange || Boolean(elsewhere);
  const upstream = upstreamOf(snapshot, branch);
  const upstreamTip = upstream ? tipOf(snapshot, upstream, "remote") : undefined;
  // What the answers depend on: where the branch and its remote branch are.
  const at = `${tip ?? ""}:${upstreamTip ?? ""}`;
  const hint = (kind: "move" | "push") => (elsewhere ? t("branchMoves.itsCheckedOutInAnotherWorktree") : disabled ? undefined : <MoveHint repo={snapshot.path} branch={branch} to={target.id} at={at} kind={kind} />);
  const items: MenuItem[] = [
    {
      label: t("branchMoves.moveBranchHere", { branch }),
      icon: <MoveBranchIcon />,
      disabled,
      detail: hint("move"),
      onSelect: () => ctx.moveBranch(branch, target, false),
    },
  ];
  const remote = upstream ? (usualRemote(snapshot, branch) ?? splitRemoteBranch(upstream, snapshot.remotes).remote) : null;
  if (upstream && remote) {
    // Pushing there leaves commits behind on the remote branch unless the commit has them all.
    const forced = upstreamTip ? ctx.reaches(target.id, upstreamTip) === false : false;
    items.push({
      label: forced ? t("branchMoves.moveBranchHereAndForcePushItToRemote", { branch, remote }) : t("branchMoves.moveBranchHereAndPushItToRemote", { branch, remote }),
      icon: <PushIcon />,
      disabled,
      detail: hint("push"),
      onSelect: () => ctx.moveBranch(branch, target, true),
    });
  }
  return items;
}

/**
 * The checked-out branch dropped on a commit: moved back to one in its history keeping the
 * files as they are (a soft reset), or anywhere, changing the files to match (a hard reset,
 * which asks first). None for its own commit.
 */
export function checkedOutItems(ctx: MenuContext, target: CommitRow): MenuItem[] {
  const { snapshot } = ctx;
  const branch = snapshot.headBranch;
  if (!branch || target.id === snapshot.headCommit || target.kind !== "commit") return [];
  const busy = !ctx.canChange || snapshot.operation !== null;
  const items: MenuItem[] = [];
  if (ctx.beforeHead(target)) {
    items.push({
      label: t("branchMoves.moveBranchHereAndKeepYourFiles", { branch }),
      icon: <MoveBranchIcon />,
      disabled: busy,
      detail: busy ? undefined : <MoveHint repo={snapshot.path} branch={branch} to={target.id} at={snapshot.headCommit ?? ""} kind="keep" />,
      onSelect: () => ctx.run({ kind: "resetSoft", id: target.id }),
    });
  }
  // The uncommitted changes a hard reset throws away (new files are kept).
  const changes = [...(snapshot.worktree?.staged ?? []), ...(snapshot.worktree?.unstaged ?? [])];
  const lost = new Set(changes.filter((change) => change.status !== "untracked").map((change) => change.path)).size;
  items.push({
    label: t("branchMoves.moveBranchHereAndChangeYourFiles", { branch }),
    icon: <ResetIcon />,
    danger: true,
    disabled: !ctx.canChange || !canResetTo(snapshot, target),
    detail: lost > 0 ? <span className="bad">{t("branchMoves.uncommittedChangesToFilesWillBeLost", { files: t("count.file", { count: lost }) })}</span> : undefined,
    onSelect: () => ctx.open({ kind: "reset", target }),
  });
  return items;
}

/**
 * "Move a branch here" in a commit's menu: each local branch but the checked-out one (which
 * the menu resets instead), saying how far it would go.
 */
export function moveHereItem(ctx: MenuContext, commit: CommitRow): MenuItem {
  const { snapshot } = ctx;
  const branches = [...ctx.localBranches].filter((branch) => branch !== snapshot.headBranch).sort((a, b) => a.localeCompare(b));
  const submenu = branches.map((branch, index): MenuItem => {
    const tip = tipOf(snapshot, branch);
    const elsewhere = worktreeOf(ctx, branch);
    const here = tip === commit.id;
    const detail = here
      ? t("branchMoves.alreadyHere")
      : elsewhere
        ? t("branchMoves.itsCheckedOutInAnotherWorktree")
        : index < MOST_HINTS && ctx.canChange
          ? <MoveHint repo={snapshot.path} branch={branch} to={commit.id} at={tip ?? ""} kind="move" />
          : undefined;
    return {
      label: branch,
      icon: <BranchIcon />,
      disabled: !ctx.canChange || here || Boolean(elsewhere),
      detail,
      onSelect: () => ctx.moveBranch(branch, commit, false),
    };
  });
  return {
    label: t("branchMoves.moveABranchHere"),
    icon: <MoveBranchIcon />,
    disabled: !ctx.canChange || commit.kind !== "commit" || branches.length === 0,
    onSelect: () => {},
    submenu,
  };
}
