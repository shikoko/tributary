// The repository's other dialogs: stashes, shelves, local history, worktrees, Git LFS locks, a pull request to open, why a file is ignored, the repository's size and setup, and release notes.
import { CreatePullRequestDialog } from "../../components/CreatePullRequestDialog";
import { openInBrowser, webRemote } from "../../lib/weblinks";
import { siteOf } from "../../lib/sites";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PruneLfsDialog } from "../../components/LfsCleanup";
import { NewWorktreeDialog } from "../../components/NewWorktreeDialog";
import { IgnoreReasonDialog } from "../../components/IgnoreReasonDialog";
import { ReleaseNotesDialog } from "../../components/ReleaseNotesDialog";
import { RepoSizeDialog } from "../../components/RepoSizeDialog";
import { ProjectSetupDialog } from "../../components/ProjectSetupDialog";
import { StashDialog } from "../../components/StashDialog";
import { ShelvesDialog } from "../../components/ShelvesDialog";
import { LocalHistoryDialog } from "../../components/LocalHistoryDialog";
import { baseName } from "../../lib/paths";
import { useOpenRepository } from "../OpenRepository";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";
import type { Shown } from "../Dialogs";

export function CreatePullRequest({ dialog }: Shown<"createPullRequest">) {
  const { closeDialog, push, requestCreated, signIn, snapshot } = useOpenRepository();
  return (
    <CreatePullRequestDialog
      repoPath={snapshot.path}
      branch={dialog.branch}
      local={dialog.local}
      checkedOut={dialog.local !== null && dialog.local === snapshot.headBranch}
      browserUrl={dialog.url}
      onCancel={closeDialog}
      onCreated={requestCreated}
      openUrl={openInBrowser}
      push={push}
      signIn={signIn}
    />
  );
}

export function IgnoreReason({ dialog }: Shown<"ignoreReason">) {
  const { act, closeDialog, snapshot } = useOpenRepository();
  return (
    <IgnoreReasonDialog repoPath={snapshot.path} file={dialog.file} canChange={!snapshot.bare} onClose={() => closeDialog()} run={(action) => act(action)} />
  );
}

export function LocalHistory({ dialog }: Shown<"localHistory">) {
  const { act, closeDialog, openSettings, snapshot } = useOpenRepository();
  return (
    <LocalHistoryDialog
      repoPath={snapshot.path}
      file={dialog.file}
      canChange={!snapshot.bare}
      run={(action) => act(action)}
      onOpenSettings={() => openSettings("Local history")}
      onClose={() => closeDialog()}
    />
  );
}

export function Shelves({ dialog }: Shown<"shelves">) {
  const { act, closeDialog, snapshot } = useOpenRepository();
  return (
    <ShelvesDialog
      repoPath={snapshot.path}
      status={snapshot.bare ? null : snapshot.worktree}
      paths={dialog.paths}
      head={snapshot.headCommit}
      canChange={!snapshot.bare}
      run={async (action) => Boolean(await act(action))}
      onClose={() => closeDialog()}
    />
  );
}

export function ProjectSetup(_: Shown<"projectSetup">) {
  const { act, closeDialog, openDialog, snapshot } = useOpenRepository();
  return (
    <ProjectSetupDialog
      repoPath={snapshot.path}
      canChange={!snapshot.bare}
      run={async (action) => act(action, { quiet: true })}
      onOpenSize={() => openDialog({ kind: "repoSize" })}
      onClose={() => closeDialog()}
    />
  );
}

export function RepoSize(_: Shown<"repoSize">) {
  const { act, closeDialog, snapshot } = useOpenRepository();
  return (
    <RepoSizeDialog
      repoPath={snapshot.path}
      canChange={!snapshot.bare}
      branch={snapshot.headBranch}
      onClose={() => closeDialog()}
      run={(action) => act(action)}
    />
  );
}

export function ReleaseNotes({ dialog }: Shown<"releaseNotes">) {
  const { closeDialog, notify, snapshot } = useOpenRepository();
  return (
    <ReleaseNotesDialog
      repoPath={snapshot.path}
      tag={dialog.tag}
      site={(() => {
        const site = siteOf(webRemote(snapshot)?.host);
        return site?.releases ? site.name : null;
      })()}
      onClose={() => closeDialog()}
      notify={notify}
      openUrl={openInBrowser}
    />
  );
}

export function Stash({ dialog }: Shown<"stash">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  if (!(snapshot.worktree)) return null;
  return (
    <StashDialog
      repoPath={snapshot.path}
      status={snapshot.worktree}
      paths={dialog.paths}
      onCancel={() => closeDialog()}
      onDone={(message) => finished(message)}
    />
  );
}

export function StopEditing({ dialog }: Shown<"stopEditing">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <ConfirmDialog
      repoPath={snapshot.path}
      title={t("dialogs.stopEditingThisCommit")}
      confirmLabel={t("dialogs.stopEditing")}
      busyLabel={t("dialogs.stopping")}
      danger
      action={{ kind: "abortOperation" }}
      onCancel={() => closeDialog()}
      onDone={(message) => finished(message)}
    >
      <p>
        {tx("dialogs.summaryGoesBackToHowIt", { summary: <strong>{dialog.summary}</strong> })}
      </p>
    </ConfirmDialog>
  );
}

export function ForceUnlock({ dialog }: Shown<"forceUnlock">) {
  const { closeDialog, finished, locksChanged, snapshot } = useOpenRepository();
  return (
    <ConfirmDialog
      repoPath={snapshot.path}
      title={t("dialogs.unlockBasename", { baseName: baseName(dialog.lock.path) })}
      confirmLabel={t("dialogs.forceUnlock")}
      busyLabel={t("dialogs.unlocking")}
      danger
      action={{ kind: "unlockFiles", locks: [{ id: dialog.lock.id, path: dialog.lock.path }], force: true }}
      onCancel={() => closeDialog()}
      onDone={(message) => {
        finished(message);
        locksChanged();
      }}
    >
      <p>
        {tx("dialogs.boldLockedPathIfTheyreStill", { bold: <strong>{dialog.lock.owner || t("dialogs.someoneElse")}</strong>, path: <strong>{dialog.lock.path}</strong> })}
      </p>
    </ConfirmDialog>
  );
}

export function PruneLfs(_: Shown<"pruneLfs">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <PruneLfsDialog repoPath={snapshot.path} onCancel={() => closeDialog()} onDone={(message) => finished(message)} />
  );
}

export function DropStash({ dialog }: Shown<"dropStash">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <ConfirmDialog
      repoPath={snapshot.path}
      title={t("dialogs.dropDialoglabel", { dialogLabel: dialog.label })}
      confirmLabel={t("dialogs.dropStash")}
      busyLabel={t("dialogs.dropping")}
      danger
      action={{ kind: "stashDrop", index: dialog.index, id: dialog.id }}
      onCancel={() => closeDialog()}
      onDone={(message) => finished(message)}
    >
      <p>{t("dialogs.theChangesSavedInThisStash")}</p>
    </ConfirmDialog>
  );
}

export function NewWorktree({ dialog }: Shown<"newWorktree">) {
  const { closeDialog, finished, localBranches, openTab, snapshot, worktrees } = useOpenRepository();
  return (
    <NewWorktreeDialog
      repoPath={snapshot.path}
      repoName={snapshot.name}
      branches={localBranches}
      worktrees={worktrees}
      branch={dialog.branch}
      start={dialog.start}
      onCancel={closeDialog}
      onDone={(message, path, openIt) => {
        finished(message);
        if (openIt) openTab(path);
      }}
    />
  );
}

export function RemoveWorktree({ dialog }: Shown<"removeWorktree">) {
  const { closeDialog, finished, snapshot } = useOpenRepository();
  return (
    <ConfirmDialog
      repoPath={snapshot.path}
      title={t("dialogs.removeTheWorktreeOfValue", { value: dialog.worktree.branch ?? t("dialogs.aDetachedHead") })}
      confirmLabel={t("dialogs.removeWorktree")}
      busyLabel={t("dialogs.removing")}
      danger
      action={{ kind: "removeWorktree", path: dialog.worktree.path }}
      retryFor={(error) =>
        error.kind?.kind === "worktreeChanged"
          ? { label: t("dialogs.removeAnyway"), action: { kind: "removeWorktree", path: dialog.worktree.path, force: true } }
          : null
      }
      onCancel={closeDialog}
      onDone={(message) => finished(message)}
    >
      <p>
        {tx("dialogs.thisDeletesTheFolderPathValue", { path: <strong>{dialog.worktree.path}</strong>, value: dialog.worktree.branch ? <> {t("dialogs.theBranchBranchAndItsCommits", { branch: dialog.worktree.branch })}</> : null })}
      </p>
    </ConfirmDialog>
  );
}
