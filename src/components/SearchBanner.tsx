import type { Selectable } from "../lib/picked";
import { SearchIcon } from "./Icons";
import { SelectCommitsLink } from "./SelectCommitsLink";
import { Button } from "./ui/Button";
import { Switch } from "./ui/Switch";
import { list as inWords, t } from "../i18n";
import { tx } from "../i18n/rich";

/** At most this many ids are named among those no commit mentions; the rest are counted. */
const NAMED = 4;

interface Props {
  /** What's searched for. */
  query: string;
  /** How many commits match, loaded or not, or null while git is still looking. */
  found: number | null;
  /** More commits match than were found. */
  more: boolean;
  /** For a list of ids searched for together: the ids, and those no match mentions. */
  list: string[] | null;
  unmatched: string[];
  /** The list shows only some commits (the ones a branch is missing), which the search keeps to. */
  within: boolean;
  /** The switch to list only the matches, and whether they're what's listed. */
  onlyMatches: boolean;
  showingOnly: boolean;
  onOnlyMatches: (on: boolean) => void;
  /** The loaded matches to select together. */
  select: Selectable;
  onSelect: (ids: string[]) => void;
  /** Clear the search. */
  onClose: () => void;
}

/** "PROJ-1, PROJ-2 and PROJ-3", or the first few "and 3 more". */
function named(ids: string[]): string {
  return inWords(ids.length > NAMED ? [...ids.slice(0, NAMED - 1), t("searchBanner.countMore", { count: ids.length - (NAMED - 1) })] : ids);
}

/**
 * While searching: how many commits match, and the switch to list only them, as a file's
 * history has (ViewBanner). For a list of ids: how many of them the matches mention, and
 * which none do.
 */
export function SearchBanner(props: Props) {
  const query = <strong>{props.query.trim()}</strong>;
  const count = props.found ?? 0;
  const more = props.more ? "+" : "";
  const { list, unmatched } = props;
  const total = list?.length ?? 0;
  return (
    <div className="view-banner search-banner" role="status">
      <SearchIcon size={14} />
      <span>
        {list
          ? props.found === null
            ? t("searchBanner.lookingForCommitsThatMentionAnyOf", { count: total })
            : count === 0
              ? t("searchBanner.noCommitsMentionAnyOfThe", { count: total })
              : unmatched.length === 0
                ? t("searchBanner.commitsMentionTheIds", { count, more, total })
                : t("searchBanner.commitsMentionMatchedOfTheIds", { count, more, matched: total - unmatched.length, total })
          : props.found === null
            ? tx("searchBanner.lookingForCommitsThatMatch", { query })
            : count === 0
              ? tx("searchBanner.noCommitsMatch", { query })
              : props.showingOnly
                ? tx("searchBanner.showingTheCommitsThatMatch", { count, more, query })
                : tx("searchBanner.commitsMatch", { count, more, query })}
        {list && count > 0 && unmatched.length > 0 && (
          <> {tx(props.within ? "searchBanner.idsArentInAnyOfTheseCommits" : "searchBanner.idsArentInAnyCommit", { count: unmatched.length, ids: <strong>{named(unmatched)}</strong> })}</>
        )}
      </span>
      <label className="banner-switch">
        <Switch label={t("viewBanner.onlyTheseCommits")} on={props.onlyMatches} onChange={props.onOnlyMatches} />
        <span>{t("viewBanner.onlyTheseCommits")}</span>
      </label>
      <SelectCommitsLink select={props.select} onSelect={props.onSelect} />
      <Button kind="link" onClick={props.onClose}>
        {t("common.closeEsc")}
      </Button>
    </div>
  );
}
