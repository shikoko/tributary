// Menu items that several menus have: hiding and soloing, opening on the website, merging.
import { requestNumber } from "../lib/pullRequests";
import { labelledRows, type RefPill } from "../lib/refs";
import { branchUrl, newPullRequestUrl, siteName, webRemote } from "../lib/weblinks";
import { siteOf } from "../lib/sites";
import type { MenuItem } from "../components/ContextMenu";
import {
  EyeIcon,
  MergeIcon,
  SquashIcon,
  RebaseIcon,
  ExternalLinkIcon,
  EyeOffIcon,
  PinIcon,
  PullRequestIcon } from "../components/Icons";
import { MergeHint } from "../components/MergeHint";
import { pillRefNames, splitRemoteBranch, type MenuContext } from "./context";
import { t } from "../i18n";

/** Hide, solo and pin entries for a label. */
export function visibilityItems(ctx: MenuContext, pill: RefPill): MenuItem[] {
  const names = pillRefNames(pill);
  if (names.length === 0) return [];
  const own = names[0];
  const soloing = ctx.visibility.solo.length > 0;
  const pinned = ctx.pins.includes(own);
  return [
    {
      label: soloing ? t("shared.alsoShowOnlyPillname", { pillName: pill.name }) : t("shared.showOnlyPillname", { pillName: pill.name }),
      icon: <EyeIcon />,
      separated: true,
      disabled: names.every((name) => ctx.visibility.solo.includes(name)),
      onSelect: () => ctx.solo(names),
    },
    {
      label: t("shared.hidePillname", { pillName: pill.name }),
      icon: <EyeOffIcon />,
      disabled: pill.current,
      onSelect: () => ctx.setHidden(names, true),
    },
    {
      label: pinned ? t("shared.unpinPillname", { pillName: pill.name }) : t("shared.pinPillnameInTheSidebar", { pillName: pill.name }),
      icon: <PinIcon />,
      onSelect: () => ctx.togglePin(own),
    },
  ];
}

/** "Open on GitHub" and "Create pull request" for a branch, or "Open on GitHub" for a tag. */
export function webItems(ctx: MenuContext, pill: RefPill): MenuItem[] {
  const { snapshot } = ctx;
  if (pill.kind === "tag") {
    const remote = webRemote(snapshot);
    const url = remote && branchUrl(remote, pill.name);
    return url && remote ? [{ label: t("shared.openPillnameOnSite", { pillName: pill.name, site: siteName(remote) }), icon: <ExternalLinkIcon />, separated: true, url, onSelect: () => ctx.openUrl(url) }] : [];
  }
  if (pill.kind !== "branch") return [];
  // The remote copy of the branch: the one it tracks, or one with the same name.
  let remoteName: string | undefined;
  let branch = pill.name;
  const upstream = pill.local ? labelledRows(snapshot).flatMap((c) => c.refs).find((ref) => ref.kind === "branch" && ref.name === pill.name)?.upstream : undefined;
  if (pill.local) {
    if (upstream) {
      ({ remote: remoteName, branch } = splitRemoteBranch(upstream, snapshot.remotes));
    } else if (pill.remotes.length > 0) {
      remoteName = pill.remotes[0];
    } else {
      // Not pushed yet: a pull request opens it on the remote that pushing would use.
      remoteName = webRemote(snapshot)?.name;
    }
  } else {
    ({ remote: remoteName, branch } = splitRemoteBranch(pill.name, snapshot.remotes));
  }
  // The branch's own remote on a site, or else the repository's site (like a GitHub
  // remote next to an origin elsewhere), for opening pull requests.
  const own = remoteName ? snapshot.webRemotes.find((r) => r.name === remoteName) : undefined;
  const remote = own ?? webRemote(snapshot);
  if (!remote) return [];
  const items: MenuItem[] = [];
  const onRemote = !pill.local || Boolean(upstream) || pill.remotes.length > 0;
  const page = own && onRemote ? branchUrl(own, branch) : null;
  if (page) items.push({ label: t("shared.openBranchOnSite", { branch, site: siteName(remote) }), icon: <ExternalLinkIcon />, separated: true, url: page, onSelect: () => ctx.openUrl(page) });
  const existing = ctx.requests?.find(pill.name, pill.local, pill.remotes, upstream);
  const noun = siteOf(remote.host)?.mergeRequests ? t("shared.mergeRequest") : t("shared.pullRequest");
  if (existing) {
    items.push({
      label: t("shared.showNounRequestnumber", { noun, requestNumber: requestNumber(existing) }),
      icon: <PullRequestIcon />,
      separated: !page,
      onSelect: () => ctx.showRequest(existing),
    });
  } else {
    // On every site with a page for opening one (all but an unknown server), as the
    // Branches menu offers it.
    const url = newPullRequestUrl(remote, branch);
    if (url) {
      items.push({
        label: t("shared.createNoun", { noun }),
        icon: <PullRequestIcon />,
        separated: !page,
        disabled: snapshot.bare,
        onSelect: () => ctx.open({ kind: "createPullRequest", branch, local: pill.local ? pill.name : null, url }),
      });
    }
  }
  return items;
}

/** Whether anything can be merged into the checked-out branch now, or that branch rebased. */
function canMerge({ canChange, snapshot }: MenuContext): boolean {
  return canChange && snapshot.headBranch !== null && snapshot.operation === null;
}

/** Whether merging `revision`, or rebasing onto it, would conflict: checked only where it could be done. */
function mergeHint(ctx: MenuContext, kind: "merge" | "rebase", revision: string, targetId = ""): MenuItem["detail"] {
  const { headCommit, path } = ctx.snapshot;
  if (!canMerge(ctx) || !headCommit) return undefined;
  return <MergeHint repo={path} from={revision} at={`${headCommit}:${targetId}`} kind={kind} />;
}

/**
 * Merge and rebase entries for a branch, tag or commit, relative to the checked-out branch,
 * saying whether they'd conflict. `targetId`: the commit `revision` is at, when known.
 */
export function mergeItems(ctx: MenuContext, revision: string, label: string, targetId?: string): MenuItem[] {
  const branch = ctx.snapshot.headBranch;
  const disabled = !canMerge(ctx);
  return [
    {
      label: t("shared.mergeLabelIntoValue", { label, value: branch ?? "HEAD" }),
      icon: <MergeIcon />,
      separated: true,
      disabled,
      detail: mergeHint(ctx, "merge", revision, targetId),
      onSelect: () => ctx.run({ kind: "merge", target: revision }),
    },
    {
      label: t("shared.mergeLabelWithAMergeCommit", { label }),
      icon: <MergeIcon />,
      disabled,
      onSelect: () => ctx.run({ kind: "merge", target: revision, mode: "noFastForward" }),
    },
    {
      label: t("shared.squashLabelIntoValue", { label, value: branch ?? "HEAD" }),
      icon: <SquashIcon />,
      disabled,
      onSelect: () => ctx.run({ kind: "merge", target: revision, mode: "squash" }),
    },
    rebaseItem(ctx, t("shared.rebaseValueOntoLabel", { value: branch ?? "HEAD", label }), revision, targetId),
  ];
}

/**
 * Rebasing the checked-out branch onto a branch, tag or commit, called `label`, saying whether
 * it would conflict. `targetId`: the commit `revision` is at, when known.
 */
export function rebaseItem(ctx: MenuContext, label: string, revision: string, targetId?: string): MenuItem {
  return {
    label,
    icon: <RebaseIcon />,
    disabled: !canMerge(ctx),
    detail: mergeHint(ctx, "rebase", revision, targetId),
    onSelect: () => ctx.run({ kind: "rebase", onto: revision }),
  };
}

