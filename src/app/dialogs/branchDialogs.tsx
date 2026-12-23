// The repository's dialogs about branches and tags: making, moving, renaming, deleting and pushing them, and what they push to.
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { DeleteBranchDialog, DeleteRemoteBranchDialog } from "../../components/DeleteBranchDialogs";
import { ForcePushDialog } from "../../components/ForcePushDialog";
import { MoveBranchDialog } from "../../components/MoveBranchDialog";
import { ChooseUpstreamDialog } from "../../components/ChooseUpstreamDialog";
import { PushBranchesDialog } from "../../components/PushBranchesDialog";
import { KeepRememberedDialog } from "../../components/KeepRememberedDialog";
import { PushTagsDialog } from "../../components/PushTagsDialog";
import { NewBranchDialog } from "../../components/NewBranchDialog";
import { PruneDialog } from "../../components/PruneDialog";
import { RenameBranchDialog } from "../../components/RenameBranchDialog";
import { ProtectedActionDialog } from "../../components/Safety";
import { TagDialog } from "../../components/TagDialog";
import { labelledRows } from "../../lib/refs";
import { deleteAnyway, splitRemoteBranch } from "../../menus";
import { useOpenRepository } from "../OpenRepository";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";
import type { Shown } from "../Dialogs";

export function NewBranch({ dialog }: Shown<"newBranch">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <NewBranchDialog
      repoPath={snapshot.path}
      target={dialog.target}
      from={dialog.from}
      canCheckout={!snapshot.bare}
      onCancel={() => closeDialog()}
      onDone={(message) => finished(message)}
    />
  );
}

export function Tag({ dialog }: Shown<"tag">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <TagDialog
      repoPath={snapshot.path}
      target={dialog.target}
      remote={snapshot.remotes.includes("origin") ? "origin" : (snapshot.remotes[0] ?? null)}
      onCancel={() => closeDialog()}
      onDone={(message, name) => finished(message, { kind: "deleteTag", name })}
    />
  );
}

export function Prune({ dialog }: Shown<"prune">) {
  const { act, closeDialog, pins, protectedBranches, snapshot } = useOpenRepository();
  return (
    <PruneDialog
      repoPath={snapshot.path}
      fetchFirst={snapshot.remotes.length > 0}
      into={dialog.into}
      remotes={snapshot.remotes}
      pinned={pins}
      protectedNames={protectedBranches}
      onCancel={() => closeDialog()}
      onDelete={(branches) => {
        closeDialog();
        act({ kind: "deleteBranches", branches });
      }}
    />
  );
}

export function PushTags(_: Shown<"pushTags">) {
  const { act, closeDialog, snapshot } = useOpenRepository();
  return (
    <PushTagsDialog
      repoPath={snapshot.path}
      onCancel={() => closeDialog()}
      onPush={(names, remote) => {
        closeDialog();
        act({ kind: "pushTags", names, remote });
      }}
    />
  );
}

export function PushBranches(_: Shown<"pushBranches">) {
  const { act, closeDialog, snapshot } = useOpenRepository();
  return (
    <PushBranchesDialog
      repoPath={snapshot.path}
      onCancel={() => closeDialog()}
      onPush={(names, remote, remembered) => {
        closeDialog();
        act({ kind: "pushBranches", names, remote, remembered });
      }}
    />
  );
}

export function KeepRemembered(_: Shown<"keepRemembered">) {
  const { act, closeDialog, snapshot } = useOpenRepository();
  return (
    <KeepRememberedDialog
      repoPath={snapshot.path}
      onCancel={() => closeDialog()}
      onKeep={(references) => {
        closeDialog();
        act({ kind: "keepRemembered", references });
      }}
      onForget={(references) => {
        closeDialog();
        act({ kind: "forgetRemembered", references });
      }}
    />
  );
}

export function ProtectedAction({ dialog }: Shown<"protectedAction">) {
  const { act, closeDialog } = useOpenRepository();
  return (
    <ProtectedActionDialog
      branch={dialog.branch}
      title={t("dialogs.rewriteBranch", { branch: dialog.branch })}
      explanation={
        // Amending replaces one commit, which the general words, about commits, don't fit.
        dialog.action.kind === "commit"
          ? t("dialogs.amendingRewritesBranch", { branch: dialog.branch })
          : t("dialogs.whatRewritesBranchSHistoryHow", { what: dialog.rewrite.what, branch: dialog.branch, how: dialog.rewrite.how })
      }
      confirmLabel={dialog.rewrite.confirm}
      onCancel={() => closeDialog()}
      onConfirm={() => {
        closeDialog();
        act(dialog.action, { confirmed: true });
      }}
    />
  );
}

export function ChooseUpstream({ dialog }: Shown<"chooseUpstream">) {
  const { act, closeDialog, localBranches, snapshot } = useOpenRepository();
  return (
    <ChooseUpstreamDialog
      repoPath={snapshot.path}
      branch={dialog.branch}
      localBranches={localBranches}
      onCancel={() => closeDialog()}
      onChoose={(action) => {
        closeDialog();
        act(action);
      }}
    />
  );
}

export function ForcePush({ dialog }: Shown<"forcePush">) {
  const { act, closeDialog, protectedHead, snapshot } = useOpenRepository();
  return (
    <ForcePushDialog
      snapshot={snapshot}
      reason={dialog.reason}
      overwrite={dialog.overwrite}
      protectedName={protectedHead}
      onCancel={() => closeDialog()}
      onPush={(overwrite) => {
        closeDialog();
        act({ kind: "push", force: true, overwrite });
      }}
    />
  );
}

export function MoveBranch({ dialog }: Shown<"moveBranch">) {
  const { act, byId, closeDialog, protectedBranches } = useOpenRepository();
  const { branch, target, push, check } = dialog;
  return (
    <MoveBranchDialog
      branch={branch}
      target={target}
      from={byId.get(check.from)}
      push={push}
      check={check}
      protectedBranch={protectedBranches.includes(branch)}
      onCancel={() => closeDialog()}
      onMove={() => {
        closeDialog();
        void act({ kind: "moveBranchTo", branch, from: check.from, to: target.id, push }, { confirmed: true });
      }}
    />
  );
}

export function Rename({ dialog }: Shown<"rename">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <RenameBranchDialog
      repoPath={snapshot.path}
      branch={dialog.branch}
      onCancel={() => closeDialog()}
      onDone={(message, newName) =>
        finished(message, { kind: "renameBranch", name: newName, newName: dialog.branch })
      }
    />
  );
}

export function DeleteBranch({ dialog }: Shown<"deleteBranch">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <DeleteBranchDialog
      repoPath={snapshot.path}
      branch={dialog.branch}
      retryFor={deleteAnyway(dialog.branch)}
      onCancel={() => closeDialog()}
      onDone={(message) => {
        // Undo puts it back as it was, tracking the same remote branch.
        const label = labelledRows(snapshot)
          .find((commit) => commit.id === dialog.commitId)
          ?.refs.find((ref) => ref.kind === "branch" && ref.name === dialog.branch);
        const upstream = label?.upstream ? splitRemoteBranch(label.upstream, snapshot.remotes) : null;
        finished(message, {
          kind: "restoreBranches",
          branches: [
            {
              name: dialog.branch,
              id: dialog.commitId,
              remote: upstream?.remote ?? null,
              merge: upstream ? `refs/heads/${upstream.branch}` : null,
            },
          ],
        });
      }}
    />
  );
}

export function DeleteRemoteBranch({ dialog }: Shown<"deleteRemoteBranch">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <DeleteRemoteBranchDialog
      repoPath={snapshot.path}
      name={dialog.name}
      remote={splitRemoteBranch(dialog.name, snapshot.remotes).remote}
      branch={splitRemoteBranch(dialog.name, snapshot.remotes).branch}
      onCancel={() => closeDialog()}
      onDone={(message) => {
        const commit = labelledRows(snapshot).find((c) => c.refs.some((ref) => ref.kind === "remote" && ref.name === dialog.name));
        finished(message, commit ? { kind: "restoreRemoteBranch", name: dialog.name, id: commit.id } : undefined);
      }}
    />
  );
}

export function DeleteTag({ dialog }: Shown<"deleteTag">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <ConfirmDialog
      repoPath={snapshot.path}
      title={t("dialogs.deleteTagDialogname", { dialogName: dialog.name })}
      confirmLabel={t("dialogs.deleteTag")}
      busyLabel={t("dialogs.deleting")}
      danger
      action={{ kind: "deleteTag", name: dialog.name }}
      onCancel={() => closeDialog()}
      onDone={(message) => finished(message, { kind: "restoreTag", name: dialog.name, id: dialog.restoreId })}
    >
      <p>{t("dialogs.theTagIsRemovedFromThis")}</p>
    </ConfirmDialog>
  );
}

export function DeleteRemoteTag({ dialog }: Shown<"deleteRemoteTag">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <ConfirmDialog
      repoPath={snapshot.path}
      title={t("dialogs.deleteDialognameFromRemote", { dialogName: dialog.name, remote: dialog.remote })}
      confirmLabel={t("dialogs.deleteFromRemote")}
      busyLabel={t("dialogs.deleting")}
      danger
      action={{ kind: "deleteRemoteTag", name: dialog.name, remote: dialog.remote }}
      onCancel={() => closeDialog()}
      onDone={(message) => finished(message)}
    >
      <p>
        {tx("dialogs.theTagWillBeRemovedFrom", { remote: <strong>{dialog.remote}</strong> })}
      </p>
    </ConfirmDialog>
  );
}
