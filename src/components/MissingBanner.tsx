import type { MissingRequest } from "../app/useMissing";
import type { Selectable } from "../lib/picked";
import { CompareIcon } from "./Icons";
import { SelectCommitsLink } from "./SelectCommitsLink";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

interface Props {
  request: MissingRequest;
  /** The missing commits, newest first; null while they're looked for. */
  ids: string[] | null;
  /** How many of them the other side has a cherry-picked copy of already. */
  picked: number;
  truncated: boolean;
  error: string | null;
  /** The listed commits to select together. */
  select: Selectable;
  onSelect: (ids: string[]) => void;
  onClose: () => void;
}

/**
 * While the list shows only the commits one branch has that another doesn't (from
 * Compare): how many, how many of them were cherry-picked across already, and a way to
 * select the rest, or back to the whole history.
 */
export function MissingBanner({ request, ids, picked, truncated, error, select, onSelect, onClose }: Props) {
  const from = <strong>{request.from.label}</strong>;
  const to = <strong>{request.to.label}</strong>;
  return (
    <div className="view-banner missing-banner" role="status">
      <CompareIcon size={14} />
      <span>
        {error
          ? tx("missingBanner.couldntListTheCommits", { to, from, error })
          : ids === null
            ? tx("missingBanner.lookingForTheCommits", { to, from })
            : ids.length === 0
              ? tx("missingBanner.fromHasEveryCommitToHas", { from, to })
              : tx("missingBanner.theCommitsToHasThatFromDoesnt", { count: ids.length, more: truncated ? "+" : "", to, from })}
        {ids !== null && picked > 0 && <> {tx("missingBanner.pickedOntoFromAlready", { count: picked, from })}</>}
      </span>
      <SelectCommitsLink select={select} onSelect={onSelect} />
      <Button kind="link" onClick={onClose}>
        {t("common.closeEsc")}
      </Button>
    </div>
  );
}
