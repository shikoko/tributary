// The repository's dialogs about its history: going to a commit, bisecting, resetting, rewriting, splitting a commit, recovering commits, restoring, applying a patch and taking a rebased upstream.
import { BisectDialog } from "../../components/BisectDialog";
import { ancestors, countMissing, goodChoices } from "../../lib/graph";
import { shortId } from "../../lib/format";
import { TakeUpstreamDialog } from "../../components/TakeUpstreamDialog";
import { InteractiveRebaseDialog } from "../../components/InteractiveRebaseDialog";
import { ApplyPatchDialog } from "../../components/ApplyPatchDialog";
import { RecoverDialog } from "../../components/RecoverDialog";
import { ResetDialog } from "../../components/ResetDialog";
import { RestoreDialog } from "../../components/RestoreDialog";
import { SplitCommitDialog } from "../../components/SplitCommitDialog";
import { GoToCommitDialog } from "../../components/GoToCommitDialog";
import type { CommitRow } from "../../api";
import { useOpenRepository } from "../OpenRepository";
import type { Shown } from "../Dialogs";

export function GoToCommit(_: Shown<"goToCommit">) {
  const { closeDialog, goTo, snapshot } = useOpenRepository();
  return (
    <GoToCommitDialog
      repoPath={snapshot.path}
      onCancel={() => closeDialog()}
      onFound={(id) => {
        closeDialog();
        goTo(id);
      }}
    />
  );
}

export function Bisect({ dialog }: Shown<"bisect">) {
  const { act, byId, closeDialog, snapshot } = useOpenRepository();
  const head = snapshot.headCommit;
  if (!head) return null;
  const before = ancestors(head, byId);
  return (
    <BisectDialog
      good={dialog.good ?? goodChoices(head, byId)}
      bad={{ id: head, label: snapshot.headBranch ?? shortId(head), summary: byId.get(head)?.summary ?? "" }}
      between={(good) => countMissing(before, ancestors(good.id, byId))}
      onCancel={closeDialog}
      onStart={(good) => {
        closeDialog();
        act({ kind: "bisectStart", bad: head, good: good.id });
      }}
    />
  );
}

export function Reset({ dialog }: Shown<"reset">) {
  const { act, closeDialog, finished, protectedHead, select, snapshot } = useOpenRepository();
  return (
    <ResetDialog
      snapshot={snapshot}
      target={dialog.target}
      protectedName={dialog.target.id === snapshot.headCommit ? null : protectedHead}
      onCancel={() => closeDialog()}
      onDiscardAll={() => {
        closeDialog();
        act({ kind: "discardAll" });
      }}
      onDone={(message) => {
        const before = snapshot.headCommit;
        if (dialog.target.id !== before) select(dialog.target.id);
        finished(message, before && dialog.target.id !== before ? { kind: "resetHard", id: before } : undefined);
      }}
    />
  );
}

export function InteractiveRebase({ dialog }: Shown<"interactiveRebase">) {
  const { act, branchLabel, closeDialog, loadDetails } = useOpenRepository();
  return (
    <InteractiveRebaseDialog
      branch={branchLabel}
      onto={dialog.onto}
      commits={dialog.commits}
      loadDetails={loadDetails}
      onCancel={() => closeDialog()}
      onStart={(steps) => {
        closeDialog();
        act({ kind: "interactiveRebase", onto: dialog.onto.id, steps });
      }}
    />
  );
}

export function SplitCommit({ dialog }: Shown<"splitCommit">) {
  const { act, closeDialog, loadDetails } = useOpenRepository();
  return (
    <SplitCommitDialog
      commit={dialog.commit}
      later={dialog.later}
      loadDetails={loadDetails}
      onCancel={() => closeDialog()}
      onSplit={(paths, first, second) => {
        closeDialog();
        act({ kind: "splitCommit", id: dialog.commit.id, paths, first, second });
      }}
    />
  );
}

export function TakeUpstream({ dialog }: Shown<"takeUpstream">) {
  const { act, closeDialog, showRewrite } = useOpenRepository();
  const { found, checkout } = dialog;
  return (
    <TakeUpstreamDialog
      found={found}
      onCancel={closeDialog}
      onKeepMine={() => {
        closeDialog();
        // Opened by a double-click on the remote branch: check the branch out, as it is.
        if (checkout && !found.current) act({ kind: "checkoutBranch", name: found.branch });
      }}
      onTake={(keep) => {
        closeDialog();
        act({ kind: "takeUpstream", branch: found.branch, from: found.from, to: found.to, keep, checkout: checkout && !found.current });
      }}
      onShowChanges={() => {
        closeDialog();
        showRewrite(found.upstream);
      }}
    />
  );
}

export function Restore(_: Shown<"restore">) {
  const { act, closeDialog, snapshot } = useOpenRepository();
  return (
    <RestoreDialog
      repoPath={snapshot.path}
      onCancel={() => closeDialog()}
      onRestore={(backup) => {
        closeDialog();
        act({ kind: "restoreBackup", reference: backup.reference }, { quiet: false });
      }}
    />
  );
}

export function ApplyPatch({ dialog }: Shown<"applyPatch">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <ApplyPatchDialog repoPath={snapshot.path} file={dialog.file} branch={snapshot.headBranch} onCancel={() => closeDialog()} onDone={(message) => finished(message)} />
  );
}

export function Recover(_: Shown<"recover">) {
  const { byId, closeDialog, openDialog, select, snapshot } = useOpenRepository();
  return (
    <RecoverDialog
      repoPath={snapshot.path}
      isLoaded={(id) => byId.has(id)}
      truncated={snapshot.truncated}
      onCancel={() => closeDialog()}
      onShow={(id) => {
        closeDialog();
        select(id);
      }}
      onCreateBranch={(entry) =>
        openDialog({
          kind: "newBranch",
          target: { id: entry.id, summary: entry.summary, kind: "commit", refs: [], parents: [] } as unknown as CommitRow,
        })
      }
    />
  );
}
