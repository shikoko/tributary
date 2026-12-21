// Icons for git's things and what's done to them: branches, tags, stashes, commits, merges, rebases, pushes and pulls.
import { Icon, type IconProps } from "./Icon";

/** Lines of text with a person beside them: who changed each line. */
export const BlameIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="4" cy="4.5" r="1.75" />
    <path d="M1.75 10.5a2.25 2.25 0 0 1 4.5 0M8.5 3.5h5.5M8.5 7h5.5M8.5 10.5h5.5M2 13.5h12" />
  </Icon>
);

/** An arrow into a commit: folding changes into it (a fixup). */
export const FixupIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="10.25" r="2.5" />
    <path d="M8 1.5v4.5M5.75 3.9 8 6.15l2.25-2.25M8 12.75v1.75" />
  </Icon>
);

/** One commit cut into two: two commits on a line, with a cut between them. */
export const SplitCommitIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="3.75" r="2" />
    <circle cx="8" cy="12.25" r="2" />
    <path d="M8 5.75v1M8 9.25v1M4.25 8h7.5" />
  </Icon>
);

/** Two arrows, one each way: comparing two things (and swapping them). */
export const CompareIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13" />
  </Icon>
);

export const BranchIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="5" cy="3.5" r="1.5" />
    <circle cx="5" cy="12.5" r="1.5" />
    <circle cx="11" cy="5" r="1.5" />
    <path d="M5 5v6M11 6.5c0 2.5-6 2-6 4.5" />
  </Icon>
);

export const TagIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 2.5h5l6 6-5 5-6-6z" />
    <circle cx="5.5" cy="5.5" r="0.75" fill="currentColor" />
  </Icon>
);

export const StashIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="2" y="3" width="12" height="3.5" rx="1" />
    <path d="M3 6.5v5A1.5 1.5 0 0 0 4.5 13h7a1.5 1.5 0 0 0 1.5-1.5v-5M6.5 9h3" />
  </Icon>
);

/** A shelf with a box on it: shelves, unfinished work shared with the team. */
export const ShelfIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4.5" y="3" width="7" height="5.5" rx="1" />
    <path d="M7 5.25h2M2 10.75h12M3.5 10.75v2.5M12.5 10.75v2.5" />
  </Icon>
);

/** A target: finding the commit that broke something (bisect). */
export const TargetIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="5.25" />
    <circle cx="8" cy="8" r="1.75" />
    <path d="M8 1v2M8 13v2M1 8h2M13 8h2" />
  </Icon>
);

/** Two chevrons: skipping ahead, past one. */
export const SkipIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 4l4 4-4 4M9 4l4 4-4 4" />
  </Icon>
);

/** A cloud with an arrow down. */
export const FetchIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 11.5a3 3 0 0 1-.2-6A3.75 3.75 0 0 1 11.6 6a2.75 2.75 0 0 1 .4 5.5" />
    <path d="M8 7.5v6M6 11.5l2 2 2-2" />
  </Icon>
);

export const PullIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 2.5v8M4.5 7l3.5 3.5L11.5 7M3 13.5h10" />
  </Icon>
);

export const PushIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 13.5v-8M4.5 9 8 5.5 11.5 9M3 2.5h10" />
  </Icon>
);

export const BranchPlusIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="5" cy="3.5" r="1.5" />
    <circle cx="5" cy="12.5" r="1.5" />
    <path d="M5 5v6M11.5 2.5v5M9 5h5" />
  </Icon>
);

/** A branch's label and an arrow to a commit: moving a branch there. */
export const MoveBranchIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 10h5.2l1.8 2-1.8 2H2z" />
    <circle cx="11.5" cy="3.5" r="1.5" />
    <path d="M6.5 10V7.5a2 2 0 0 1 2-2H10" />
    <path d="M8.5 3.8 10 5.5 8.5 7.2" />
  </Icon>
);

/** A padlock: a locked file. */
export const LockIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
  </Icon>
);

/** A shield: a protected branch, in place of BranchIcon. */
export const ShieldIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 1.8 13 3.6v4c0 3.1-2 5.3-5 6.6-3-1.3-5-3.5-5-6.6v-4z" />
  </Icon>
);

/** A shield with a tick: the checked-out branch, protected. In place of CheckIcon. */
export const ShieldCheckIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 1.8 13 3.6v4c0 3.1-2 5.3-5 6.6-3-1.3-5-3.5-5-6.6v-4z" />
    <path d="M5.9 8 7.4 9.5l2.8-3" />
  </Icon>
);

/** A clock with an arrow going back: restore an earlier version. */
export const HistoryIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9" />
    <path d="M2.5 2.5v2.5H5" />
    <path d="M8 5v3l2 1.5" />
  </Icon>
);

/** Two lines joining, for merging. */
export const MergeIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="4.5" cy="3.5" r="1.5" />
    <circle cx="4.5" cy="12.5" r="1.5" />
    <circle cx="11.5" cy="9" r="1.5" />
    <path d="M4.5 5v6M4.5 5c0 3 3 4 5.5 4" />
  </Icon>
);

/** A branch moved onto another line, for rebasing. */
export const RebaseIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="4.5" cy="12.5" r="1.5" />
    <circle cx="4.5" cy="3.5" r="1.5" />
    <circle cx="11.5" cy="3.5" r="1.5" />
    <path d="M4.5 5v6M11.5 5v2.5a2 2 0 0 1-2 2H6" />
  </Icon>
);

export const CherryIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="5" cy="11" r="2.5" />
    <circle cx="11" cy="11.5" r="2.5" />
    <path d="M5 8.5C5.5 5 8 3 11.5 2.5M11 9C10.5 6.5 10.5 4.5 11.5 2.5" />
  </Icon>
);

/** An arrow turning back on itself, for reverting. */
export const RevertIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12.5 4.5h-6a3.5 3.5 0 0 0 0 7h4" />
    <path d="M10 2l2.5 2.5L10 7" />
  </Icon>
);

/** An arrow going back, for resetting. */
export const ResetIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5.5 2.5 2.5 5.5l3 3" />
    <path d="M2.5 5.5h7a4 4 0 0 1 0 8H7" />
  </Icon>
);

/** A workflow run: a job, and two that wait for it. */
export const WorkflowIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="3.5" cy="8" r="2" />
    <circle cx="12.5" cy="3.75" r="2" />
    <circle cx="12.5" cy="12.25" r="2" />
    <path d="M5.5 8H7c1.6 0 1.4-4.25 3-4.25h.5M7 8c1.6 0 1.4 4.25 3 4.25h.5" />
  </Icon>
);

export const CommitIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="2.5" />
    <path d="M1.5 8h4M10.5 8h4" />
  </Icon>
);

export const CloneIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 2v7.5M5 6.5l3 3 3-3" />
    <path d="M2.5 10.5v1A1.5 1.5 0 0 0 4 13h8a1.5 1.5 0 0 0 1.5-1.5v-1" />
  </Icon>
);

export const NewRepoIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3H6l1.5 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
    <path d="M8 7v4M6 9h4" />
  </Icon>
);

export const PullRequestIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="4" cy="3.5" r="1.5" />
    <circle cx="4" cy="12.5" r="1.5" />
    <circle cx="12" cy="12.5" r="1.5" />
    <path d="M4 5v6M12 11V6.5A2 2 0 0 0 10 4.5H7.5M9 3l-1.5 1.5L9 6" />
  </Icon>
);

/** A repository forked: two branches from one, as GitHub draws a fork. */
export const ForkIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="4.5" cy="3.5" r="1.5" />
    <circle cx="11.5" cy="3.5" r="1.5" />
    <circle cx="8" cy="12.5" r="1.5" />
    <path d="M4.5 5v1.25c0 1.1.9 2 2 2h3c1.1 0 2-.9 2-2V5M8 8.25V11" />
  </Icon>
);

export const RewriteIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 4h7M2.5 8h5M2.5 12h7" />
    <path d="M12.5 3v10M11 11.5l1.5 1.5 1.5-1.5M11 4.5L12.5 3 14 4.5" />
  </Icon>
);

/** An open padlock. */
export const UnlockIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" />
  </Icon>
);

/** A page with a clock: the history of a file. */
export const FileHistoryIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8.5 14H4.5A1.5 1.5 0 0 1 3 12.5v-9A1.5 1.5 0 0 1 4.5 2h4l3.5 3.5V7" />
    <path d="M8.5 2v3.5H12" />
    <circle cx="11.5" cy="11.5" r="3" />
    <path d="M11.5 10v1.5l1 .8" />
  </Icon>
);

/** A down arrow and an up arrow side by side: pulling, then pushing (Sync). */
export const SyncIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5.5 2.5v10.5M3 10.5L5.5 13 8 10.5M10.5 13.5V3M8 5.5L10.5 3 13 5.5" />
  </Icon>
);

/** A curved arrow going back: undo, recover. */
export const RecoverIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 6.5h6a3.5 3.5 0 0 1 0 7H6" />
    <path d="M6.5 4 4 6.5 6.5 9" />
  </Icon>
);

/** A crossed-out eye-less circle: ignore a file. */
export const IgnoreIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="5.5" />
    <path d="m4.2 11.8 7.6-7.6" />
  </Icon>
);

/** Several lines pressed into one: a squash merge. */
export const SquashIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 2.5 8 6l4-3.5" />
    <path d="M4 13.5 8 10l4 3.5" />
    <path d="M3 8h10" />
  </Icon>
);

/** A file's changes: a page with a plus and a minus. */
export const DiffIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 1.5h5.5L12.5 4.5v10h-8.5z" />
    <path d="M8.5 5v4M6.5 7h4M6.5 11.5h4" />
  </Icon>
);

/** A submodule: a repository inside another, as a box inside a box. */
export const SubmoduleIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="1.75" y="1.75" width="12.5" height="12.5" rx="2" />
    <rect x="5.25" y="5.25" width="5.5" height="5.5" rx="1" />
  </Icon>
);
