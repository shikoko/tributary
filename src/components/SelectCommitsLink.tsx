import type { Selectable } from "../lib/picked";
import { Button } from "./ui/Button";
import { t } from "../i18n";

interface Props {
  select: Selectable;
  onSelect: (ids: string[]) => void;
}

/**
 * Selects the commits a banner lists, to cherry-pick or revert them together: all of them,
 * or the ones that weren't cherry-picked onto the other branch already and aren't merges.
 */
export function SelectCommitsLink({ select, onSelect }: Props) {
  const { ids, notIn, merges } = select;
  if (ids.length < 2) return null;
  const count = ids.length;
  return (
    <Button
      kind="link"
      onClick={() => onSelect(ids)}
      title={merges > 0 ? t("selectCommitsLink.selectThemToCherryPickOrRevertMerges") : t("selectCommitsLink.selectThemToCherryPickOrRevert")}
    >
      {notIn
        ? t("selectCommitsLink.selectTheCountNotInBranch", { count, branch: notIn })
        : merges > 0
          ? t("selectCommitsLink.selectTheCountThatArentMerges", { count })
          : t("selectCommitsLink.selectAllCount", { count })}
    </Button>
  );
}
