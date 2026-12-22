import type { ReactNode } from "react";
import { t } from "../../i18n";

export type Side = "before" | "after";
export const MEDIA_SIDES: Side[] = ["before", "after"];

/** What the two versions of a file are, when they aren't before and after: a conflict's sides, mine first. */
export type MediaSides = Record<
  Side,
  {
    /** Like "Mine". */
    name: string;
    /** Over its version: whose it is, and a button to take it. */
    head: ReactNode;
    /** How big the file is, like "2.1 KB". */
    size: string | null;
  }
>;

export const sideName = (side: Side, sides?: MediaSides) => sides?.[side].name ?? (side === "before" ? t("common.before") : t("common.after"));

/** The classes of a version's frame: a card, for a side of a conflict. */
export const sideClass = (side: Side, sides?: MediaSides) => (sides ? `diff-media-side conflict-whole-side ${side === "before" ? "mine" : "theirs"}` : "diff-media-side");

/** The classes of what's around the two versions. */
export const sidesClass = (sides?: MediaSides) => (sides ? "diff-media conflict-media" : "diff-media");

/** Over one version: what it is, and what there is to say of it, like its dimensions. */
export function MediaCaption({ side, sides, facts }: { side: Side; sides?: MediaSides; facts?: string | null }) {
  if (sides) {
    const said = [facts, sides[side].size].filter(Boolean).join(" · ");
    return (
      <>
        {sides[side].head}
        {/* Its room is kept while it's read, so what's under it stays put. */}
        <div className="conflict-side-facts">{said || "\u00a0"}</div>
      </>
    );
  }
  return (
    <figcaption>
      {sideName(side)}
      {facts && <span className="diff-media-facts">{facts}</span>}
    </figcaption>
  );
}
