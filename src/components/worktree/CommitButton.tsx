// The Commit button's parts: its menu (where the commit goes), its words with the branch,
// and the note above it while amending. Used by CommitBox.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type MenuItem } from "../ContextMenu";
import { PencilIcon, WarningIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";

/**
 * The Commit button's menu: where the commit goes (the branch you're on, or a new branch),
 * or into the last commit instead. `pushed`: the remote branch that already has the last
 * commit, when one does.
 */
export function commitChoices(
  state: { branch: string | null; newBranch: boolean; amend: boolean; canBranch: boolean; canAmend: boolean; pushed?: string | null },
  on: { here: () => void; newBranch: () => void; amend: () => void },
): MenuItem[] {
  const { branch, pushed } = state;
  return [
    {
      label: branch ? t("commitBox.commitToBranch", { branch }) : t("commitBox.commitHereWithoutABranch"),
      detail: branch ? t("commitBox.theBranchYoureOn") : undefined,
      checked: !state.newBranch && !state.amend,
      onSelect: on.here,
    },
    {
      label: t("commitBox.commitToANewBranch2"),
      detail: branch ? t("commitBox.yourChangesMoveToItBranch", { branch }) : t("commitBox.yourChangesMoveToIt"),
      checked: state.newBranch && !state.amend,
      disabled: !state.canBranch,
      onSelect: on.newBranch,
    },
    {
      label: t("commitBox.amendTheLastCommit"),
      detail: pushed ? <span className="bad">{t("commitBox.alreadyPushedToRemote", { remote: pushed })}</span> : t("commitBox.addTheseChangesToTheLastCommit"),
      checked: state.amend,
      disabled: !state.canAmend,
      separated: true,
      onSelect: on.amend,
    },
  ];
}

/**
 * Above the Commit button while amending: says so, with Cancel to make a new commit instead,
 * and warns when the commit is already on a remote (`pushed`), as it then needs a force push.
 */
export function AmendNote({ pushed, onCancel }: { pushed: string | null | undefined; onCancel: () => void }) {
  return (
    <div className={`commit-amend${pushed ? " pushed" : ""}`} role="status">
      <span className="commit-amend-title">
        {pushed ? <WarningIcon size={13} /> : <PencilIcon size={13} />}
        <span className="commit-amend-words">{t("commitBox.amendingTheLastCommit")}</span>
        <Button kind="link" onClick={onCancel} title={t("commitBox.makeANewCommitInstead")}>
          {t("common.cancel")}
        </Button>
      </span>
      <span className="commit-amend-hint">{pushed ? t("commitBox.itsAlreadyPushedToRemote", { remote: pushed }) : t("commitBox.yourStagedChangesGoIntoIt")}</span>
    </div>
  );
}

/**
 * The Commit button's words, with the branch the commit goes to. When there isn't room for
 * all of its name, the folders go first, as on the history's labels: "…/welcome-tour", not
 * "feature/welc…". The button's tooltip has the whole name.
 */
export function CommitLabel({ start, branch }: { start: string; branch: string | null }) {
  const element = useRef<HTMLSpanElement>(null);
  const [short, setShort] = useState(false);
  const [measured, setMeasured] = useState(0);
  // Shown in full, does it fit? Checked before it's painted.
  useLayoutEffect(() => {
    const span = element.current;
    if (span && !short && span.scrollWidth > span.clientWidth + 1) setShort(true);
  }, [short, measured]);
  // The panel resized: try the whole name again.
  useEffect(() => {
    const box = element.current?.closest(".commit-box");
    if (!box) return;
    let width = box.clientWidth;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      setShort(false);
      setMeasured((count) => count + 1);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const slash = branch?.lastIndexOf("/") ?? -1;
  return (
    <span ref={element} className="button-label">
      {start}
      {branch && (
        <>
          {tx("commitBox.toPart", { part: <span className="commit-branch">
            {short && slash > 0 && slash < branch.length - 1 ? (
              <>
                <span className="commit-branch-folder">…/</span>
                {branch.slice(slash + 1)}
              </>
            ) : (
              branch
            )}
          </span> })}
        </>
      )}
    </span>
  );
}
