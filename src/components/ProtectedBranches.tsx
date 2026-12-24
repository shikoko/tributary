import { useRef } from "react";
import { branchesToProtect, protectedRows, type RepositoryBranches } from "../lib/branchesToProtect";
import { t } from "../i18n";
import { BranchIcon, CloseIcon, KeyboardIcon, PlusIcon, ShieldCheckIcon, ShieldIcon, TrashIcon } from "./Icons";
import { AddPicker } from "./ui/AddPicker";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";

/**
 * A repository's protected branches, in its settings: what protecting one does, the branches
 * that are, a row each (with the shield they have in the sidebar), and Add a branch, with
 * the others there are (or a name typed).
 */
export function ProtectedBranches({ names, branches, onChange }: { names: string[]; branches: RepositoryBranches; onChange: (names: string[]) => void }) {
  const addButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const rows = protectedRows(names, branches);
  const unprotect = (name: string, index: number) => {
    // The focus goes on to the row that takes its place, the one before it at the end, or Add.
    const buttons = [...(list.current?.querySelectorAll("button") ?? [])];
    (buttons[index + 1] ?? buttons[index - 1] ?? addButton.current)?.focus();
    onChange(names.filter((other) => other !== name));
  };
  return (
    <>
      <ul className="protected-rules">
        <li>
          <TrashIcon size={14} />
          <span>{t("protectedBranches.theyCantBeDeleted")}</span>
        </li>
        <li>
          <KeyboardIcon size={14} />
          <span>{t("protectedBranches.youreAskedToTypeTheName")}</span>
        </li>
      </ul>
      <div className="protected-head">
        <h4>{t("protectedBranches.countProtected", { count: rows.length })}</h4>
        <AddPicker
          name={t("repoSettingsDialog.addABranch")}
          button={addButton}
          find={t("protectedBranches.findABranchOrTypeAName")}
          listName={t("common.branches")}
          options={(words) => {
            const { found, typed } = branchesToProtect(words, names, branches);
            return [
              ...found.map((name) => ({ key: name, label: name, icon: <BranchIcon size={14} />, code: { label: true } })),
              ...(typed ? [{ key: typed, label: t("labelMenus.protectPillname", { pillName: typed }), icon: <PlusIcon size={14} /> }] : []),
            ];
          }}
          none={(words) => (words ? t("commitBox.branchIsProtected", { branch: words }) : t("protectedBranches.everyBranchIsAlreadyProtected"))}
          onPick={(name) => onChange([...names, name])}
        />
      </div>
      {rows.length === 0 ? (
        <p className="protected-none">{t("protectedBranches.noBranchIsProtected")}</p>
      ) : (
        <ul className="protected-list" ref={list} aria-label={t("repoSettingsDialog.protectedBranches")}>
          {rows.map(({ name, current, missing }, index) => {
            const unprotectName = t("labelMenus.unprotectPillname", { pillName: name });
            return (
              <li key={name} className={missing ? "missing" : undefined}>
                {current ? <ShieldCheckIcon size={13} /> : <ShieldIcon size={13} />}
                <span className="protected-name" title={name}>
                  {name}
                </span>
                {current && <Chip className="protected-current">{t("markHover.checkedOut")}</Chip>}
                {missing && <span className="protected-note">{t("protectedBranches.notInThisRepository")}</span>}
                <Button kind="icon" size="small" onClick={() => unprotect(name, index)} title={unprotectName} aria-label={unprotectName}>
                  <CloseIcon size={11} />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
