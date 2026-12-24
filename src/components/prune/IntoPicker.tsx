import { useRef, useState } from "react";
import { mergedCounts } from "../../api";
import { t } from "../../i18n";
import { BranchIcon, ChevronDownIcon } from "../Icons";
import { PickerList, type PickerOption } from "../ui/AddPicker";
import { Button } from "../ui/Button";

/** At most this many are listed at once: typing finds the others. */
const LISTED = 50;
/** How many of them say how many branches are merged into them: git is asked for each. */
const COUNTED = 8;

/** Which branch the ones to delete were merged into: a button with its name, opening a list of the others. */
export function IntoPicker({
  repoPath,
  into,
  choices,
  kept,
  onPick,
}: {
  repoPath: string;
  into: string | null;
  /** Every branch it can be, the usual ones first. */
  choices: string[];
  /** The names never offered to delete, so never counted either. */
  kept: string[];
  onPick: (branch: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const asked = useRef(new Set<string>());
  const button = useRef<HTMLButtonElement>(null);
  const matching = (words: string) => choices.filter((name) => name.toLowerCase().includes(words.toLowerCase())).slice(0, LISTED);
  const count = (words: string) => {
    const names = matching(words)
      .slice(0, COUNTED)
      .filter((name) => !asked.current.has(name));
    if (names.length === 0) return;
    names.forEach((name) => asked.current.add(name));
    mergedCounts(repoPath, names, kept).then(
      (found) => setCounts((current) => ({ ...current, ...Object.fromEntries(names.map((name, index) => [name, found[index]])) })),
      // Only a help in choosing: without them, the list is still there.
      () => {},
    );
  };
  const close = (focus: boolean) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  const option = (name: string): PickerOption => ({
    key: name,
    label: name,
    icon: <BranchIcon size={13} />,
    detail: name in counts ? t("pruneDialog.countMerged", { count: counts[name] }) : undefined,
    code: { label: true },
  });
  return (
    <span className="add-picker prune-into-picker">
      <Button
        kind="outline"
        ref={button}
        className={open ? "open" : undefined}
        aria-label={into === null ? t("pruneDialog.chooseABranch") : t("pruneDialog.mergedIntoBranch", { branch: into })}
        aria-haspopup="dialog"
        aria-expanded={open}
        // While the list is open, its box keeps the focus, so this closes it rather than opening it again.
        onMouseDown={(event) => open && event.preventDefault()}
        onClick={() => {
          if (!open) count("");
          setOpen(!open);
        }}
      >
        <BranchIcon size={13} />
        {into === null ? t("pruneDialog.chooseABranch") : <span className="button-label prune-into-name">{into}</span>}
        <ChevronDownIcon size={12} />
      </Button>
      {open && (
        <PickerList
          name={t("pruneDialog.mergedInto")}
          find={t("pruneDialog.findABranch")}
          listName={t("common.branches")}
          options={(words) => matching(words).map(option)}
          none={(words) => t("pruneDialog.noBranchLikeWords", { words })}
          onFind={count}
          onPick={(name) => {
            close(true);
            if (name !== into) onPick(name);
          }}
          onClose={close}
        />
      )}
    </span>
  );
}
