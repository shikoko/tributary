import type { ReactNode } from "react";
import { column, factsOf, tickOf, ticksAfterHeading, type Against, type Place, type PruneRow } from "../../lib/prune";
import { compactTime } from "../../lib/format";
import { t } from "../../i18n";
import { CloudIcon, LaptopIcon } from "../Icons";
import { Chip } from "../ui/Chip";

interface Props {
  rows: PruneRow[];
  against: Against;
  ticks: ReadonlySet<string>;
  onTicks: (ticks: Set<string>) => void;
}

/**
 * The branches that could go, with a column for each place they can be deleted from: here,
 * and the remote. Each column's heading ticks all the safe ones in it.
 */
export function PruneTable({ rows, against, ticks, onTicks }: Props) {
  const { remote } = against;
  const flip = (tick: string) => {
    const next = new Set(ticks);
    if (!next.delete(tick)) next.add(tick);
    onTicks(next);
  };
  const heading = (place: Place, icon: ReactNode, label: string, name: string) => {
    const { all, safe } = column(rows, place);
    const count = all.filter((tick) => ticks.has(tick)).length;
    return (
      <th scope="col" className="prune-place">
        <label title={safe.length === 0 ? t("pruneDialog.noneIsSafeToTickAllAtOnce") : name}>
          {icon}
          <span className="prune-place-name">{label}</span>
          <input
            type="checkbox"
            aria-label={name}
            checked={count > 0 && count === all.length}
            ref={(box) => {
              if (box) box.indeterminate = count > 0 && count < all.length;
            }}
            disabled={safe.length === 0 && count === 0}
            onChange={() => onTicks(ticksAfterHeading(rows, place, ticks))}
          />
        </label>
      </th>
    );
  };
  const cell = ({ candidate }: PruneRow, place: Place) => {
    const { name } = candidate;
    const tick = tickOf(place, name);
    if (candidate[place] === null) {
      const [mark, why] =
        place === "here"
          ? ["–", t("pruneDialog.nameIsntHere", { name })]
          : candidate.gone
            ? [t("pruneDialog.gone"), t("pruneDialog.nameWasDeletedFromRemote", { name, remote })]
            : ["–", t("pruneDialog.nameIsntOnRemote", { name, remote })];
      return (
        <td className="prune-place">
          <span className="prune-none" title={why}>
            {mark}
          </span>
        </td>
      );
    }
    return (
      <td className="prune-place">
        <label>
          <input
            type="checkbox"
            aria-label={place === "here" ? t("pruneDialog.deleteNameHere", { name }) : t("pruneDialog.deleteNameFromRemote", { name, remote })}
            checked={ticks.has(tick)}
            onChange={() => flip(tick)}
          />
        </label>
      </td>
    );
  };
  return (
    <div className="prune-table">
      <table>
        <thead>
          <tr>
            <th scope="col">{t("common.branch")}</th>
            {heading("here", <LaptopIcon size={13} />, t("pruneDialog.here"), t("pruneDialog.tickAllThatAreSafeHere"))}
            {remote !== null && heading("there", <CloudIcon size={13} />, remote, t("pruneDialog.tickAllThatAreSafeOnRemote", { remote }))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const { name, here, there } = row.candidate;
            const chosen = ticks.has(tickOf("here", name)) || ticks.has(tickOf("there", name));
            const { summary } = (here ?? there)!;
            const when = compactTime(Math.max(here?.time ?? 0, there?.time ?? 0));
            return (
              <tr key={name} className={`prune-row${chosen ? " chosen" : ""}`}>
                <td>
                  <div className="prune-main">
                    <div className="prune-top">
                      <span className="prune-name">{name}</span>
                      {factsOf(row, against).map(({ tone, text }) => (
                        <Chip key={text} className={`prune-tag ${tone === "warning" ? "gone" : tone === "unmerged" ? "unmerged" : "idle"}`}>
                          {text}
                        </Chip>
                      ))}
                    </div>
                    <span className="prune-summary" title={summary}>
                      {summary} · {when}
                    </span>
                  </div>
                </td>
                {cell(row, "here")}
                {remote !== null && cell(row, "there")}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
