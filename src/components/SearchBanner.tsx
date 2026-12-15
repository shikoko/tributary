import { SearchIcon } from "./Icons";
import { Button } from "./ui/Button";
import { Switch } from "./ui/Switch";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

interface Props {
  /** What's searched for. */
  query: string;
  /** How many commits match, loaded or not, or null while git is still looking. */
  found: number | null;
  /** More commits match than were found. */
  more: boolean;
  /** The switch to list only the matches, and whether they're what's listed. */
  onlyMatches: boolean;
  showingOnly: boolean;
  onOnlyMatches: (on: boolean) => void;
  /** Clear the search. */
  onClose: () => void;
}

/**
 * While searching: how many commits match, and the switch to list only them, as a file's
 * history has (ViewBanner).
 */
export function SearchBanner(props: Props) {
  const query = <strong>{props.query.trim()}</strong>;
  const count = props.found ?? 0;
  const more = props.more ? "+" : "";
  return (
    <div className="view-banner search-banner" role="status">
      <SearchIcon size={14} />
      <span>
        {props.found === null
          ? tx("searchBanner.lookingForCommitsThatMatch", { query })
          : count === 0
            ? tx("searchBanner.noCommitsMatch", { query })
            : props.showingOnly
              ? tx("searchBanner.showingTheCommitsThatMatch", { count, more, query })
              : tx("searchBanner.commitsMatch", { count, more, query })}
      </span>
      <label className="banner-switch">
        <Switch label={t("viewBanner.onlyTheseCommits")} on={props.onlyMatches} onChange={props.onOnlyMatches} />
        <span>{t("viewBanner.onlyTheseCommits")}</span>
      </label>
      <Button kind="link" onClick={props.onClose}>
        {t("common.closeEsc")}
      </Button>
    </div>
  );
}
