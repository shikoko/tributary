import { isUnityYaml, type Action, type DiffSource, type FileChange, type Lock, type WorktreeStatus } from "../../api";
import { useChoices } from "../../lib/conflictChoices";
import { countConflicts, describeConflict, isKeptOrDeleted, sharedNames, sideHasIt, type ConflictRow } from "../../lib/conflictedFiles";
import { baseName } from "../../lib/paths";
import { FileLine } from "../FileLine";
import { PlusIcon, UndoIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";

interface Props {
  repoPath: string;
  /** The files to list: all of them, or the ones the filter finds. */
  rows: ConflictRow[];
  status: WorktreeStatus;
  /** What the two sides are called, like "main" and "feat/x". */
  mine: string;
  theirs: string;
  busy: boolean;
  lockOf: (path: string) => Lock | undefined;
  onFileMenu: (file: FileChange, x: number, y: number, source: DiffSource) => void;
  onOpen: (file: FileChange, source: DiffSource) => void;
  isShown: (path: string, source: DiffSource) => boolean;
  run: (action: Action, options?: { quiet?: boolean }) => void;
  /** Unity's Smart Merge (UnityYAMLMerge), in a Unity project where it's found. */
  smartMerge?: string | null;
}

const UNFIXED: DiffSource = { kind: "unstaged" };
const FIXED: DiffSource = { kind: "staged" };

/**
 * The files a merge (or a rebase…) left in conflict, with what's wrong in each. A click fixes
 * one; its buttons take a whole side. The fixed ones stay, ticked, with a way to put the
 * conflict back.
 */
export function ConflictList({ repoPath, rows, status, mine, theirs, busy, lockOf, onFileMenu, onOpen, isShown, run, smartMerge }: Props) {
  const { total, left } = countConflicts(status);
  const choices = useChoices(repoPath);
  const toFix = rows.filter((row) => !row.conflict.fixed);
  const resolve = (paths: string[], keep: "mine" | "theirs") => run({ kind: "resolveConflicts", paths, keep });
  const resolveAll = (keep: "mine" | "theirs") => resolve(toFix.map((row) => row.file.path), keep);
  const shared = sharedNames(rows.map((row) => row.file.path));
  /** What taking a side does to a file: for one a side deleted, keeping or deleting it. */
  const taking = (row: ConflictRow, side: "mine" | "theirs") => {
    if (isKeptOrDeleted(row.conflict)) return sideHasIt(row.conflict, side) ? t("conflictList.keepTheFile") : t("conflictList.deleteIt");
    return side === "mine" ? t("conflictList.keepMineSVersion", { mine }) : t("conflictList.takeTheirsSVersion", { theirs });
  };
  return (
    <section className="files conflicts">
      <h3>
        {t("conflictList.conflicts")}
        <span className="hint">{t("conflictList.fixedOfTotalFixed", { fixed: total - left, total })}</span>
        {toFix.length > 0 && (
          <span className="conflict-list-all">
            <Button kind="link" onClick={() => resolveAll("mine")} disabled={busy} title={t("conflictList.keepMineSVersionOfEvery", { mine })}>
              {t("conflictList.allMine")}
            </Button>
            <Button kind="link" onClick={() => resolveAll("theirs")} disabled={busy} title={t("conflictList.takeTheirsSVersionOfEvery", { theirs })}>
              {t("conflictList.allTheirs")}
            </Button>
          </span>
        )}
      </h3>
      <div className="conflict-list-progress" aria-hidden="true">
        <span style={{ width: `${((total - left) / total) * 100}%` }} />
      </div>
      <ul className="file-list">
        {rows.map((row) => {
          const { file, conflict } = row;
          const source = conflict.fixed ? FIXED : UNFIXED;
          const line = {
            file,
            note: describeConflict(conflict, choices(file.path)),
            withFolder: shared.has(baseName(file.path)),
            lock: lockOf(file.path),
            onContextMenu: row.changed ? (file: FileChange, x: number, y: number) => onFileMenu(file, x, y, source) : undefined,
            onOpen: row.changed ? (file: FileChange) => onOpen(file, source) : undefined,
            shown: isShown(file.path, source),
          };
          if (conflict.fixed) {
            return (
              <FileLine
                key={file.path}
                {...line}
                fixed
                action={{
                  label: t("conflictList.putTheConflictBack"),
                  icon: <UndoIcon size={13} />,
                  onClick: () => run({ kind: "recreateConflicts", paths: [file.path] }),
                  disabled: busy,
                }}
              />
            );
          }
          return (
            <FileLine
              key={file.path}
              {...line}
              choices={[
                ...(smartMerge && isUnityYaml(file.path) && !isKeptOrDeleted(conflict)
                  ? [
                      {
                        label: t("conflictList.smartMerge"),
                        title: t("conflictList.mergeBothVersionsWithUnitysSmart"),
                        onClick: () => run({ kind: "unitySmartMerge", file: file.path, tool: smartMerge }),
                        disabled: busy,
                      },
                    ]
                  : []),
                { label: t("conflictList.mine"), title: taking(row, "mine"), onClick: () => resolve([file.path], "mine"), disabled: busy },
                { label: t("conflictList.theirs"), title: taking(row, "theirs"), onClick: () => resolve([file.path], "theirs"), disabled: busy },
              ]}
              // Fixed in an editor: staged to say so. A file a side deleted is kept or deleted instead.
              action={
                isKeptOrDeleted(conflict)
                  ? undefined
                  : {
                      label: t("conflictList.stageMarkAsResolved"),
                      icon: <PlusIcon size={13} />,
                      onClick: () => run({ kind: "stage", paths: [file.path] }, { quiet: true }),
                      disabled: busy,
                    }
              }
            />
          );
        })}
      </ul>
    </section>
  );
}
