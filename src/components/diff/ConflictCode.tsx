import { Fragment, useMemo, useState } from "react";
import { linesOf, type Side } from "../../lib/conflicts";
import type { Segment } from "../../lib/wordDiff";
import { highlightCode, pieces } from "../../lib/syntax";
import { LineText } from "./DiffLines";
import { t } from "../../i18n";

/** Unchanged lines shown on each side of a conflict. */
const CONTEXT = 3;

/** Lines of code, coloured by their syntax. */
function Code({ text, language }: { text: string; language: string | null }) {
  const plain = text.replace(/\r/g, "");
  const tokens = useMemo(() => highlightCode(plain, language), [plain, language]);
  return (
    <>
      {plain.split("\n").map((line, index) => (
        <Fragment key={index}>
          {index > 0 && "\n"}
          <LineText parts={pieces(line, tokens?.[index] ?? null, null)} />
        </Fragment>
      ))}
    </>
  );
}

/** Some lines of the file, or that there are none. */
export function ConflictCode({ text, language, className }: { text: string; language: string | null; className: string }) {
  return <pre className={className}>{text === "" ? <Removed /> : <Code text={text.replace(/\r?\n$/, "")} language={language} />}</pre>;
}

const Removed = () => <span className="conflict-empty">{t("conflictEditor.nothingTheseLinesWereRemoved")}</span>;

interface SideProps {
  side: Side;
  /** Its lines, without the spaces both sides start with, and the words in each that differ. */
  lines: string[];
  marks: (Segment[] | null)[];
  language: string | null;
  chosen: number[];
  /** While it's being written by hand, the lines are only there to read. */
  disabled: boolean;
  onToggle: (line: number) => void;
}

/** One side's lines, each with a box to tick. */
export function SideLines({ side, lines, marks, language, chosen, disabled, onToggle }: SideProps) {
  const tokens = useMemo(() => highlightCode(lines.join("\n"), language), [lines, language]);
  if (lines.length === 0) {
    return (
      <div className={`conflict-lines ${side}`}>
        <p className="conflict-nothing">
          <Removed />
        </p>
      </div>
    );
  }
  return (
    <div className={`conflict-lines ${side}`}>
      {lines.map((line, index) => (
        <label
          key={index}
          className={`conflict-line${chosen.includes(index) ? " on" : ""}`}
          // Lines being selected to copy aren't ticked by it.
          onClick={(event) => {
            if (window.getSelection()?.toString()) event.preventDefault();
          }}
        >
          <input type="checkbox" aria-label={line.trim() || t("conflictEditor.emptyLine")} checked={chosen.includes(index)} disabled={disabled} onChange={() => onToggle(index)} />
          <span className="conflict-line-text">
            <LineText parts={pieces(line, tokens?.[index] ?? null, marks[index])} />
          </span>
        </label>
      ))}
    </div>
  );
}

/** Lines that merged cleanly: a few next to each conflict, the rest folded. */
export function CleanText({ text, first, last, language }: { text: string; first: boolean; last: boolean; language: string | null }) {
  const [open, setOpen] = useState(false);
  const lines = linesOf(text);
  const head = first ? 0 : CONTEXT;
  const tail = last ? 0 : CONTEXT;
  const some = (from: number, to: number) => <ConflictCode className="conflict-clean" text={lines.slice(from, to).join("")} language={language} />;
  if (open || lines.length <= head + tail + 1) return some(0, lines.length);
  return (
    <div className="conflict-clean-group">
      {head > 0 && some(0, head)}
      <button className="conflict-fold" onClick={() => setOpen(true)}>
        <span className="button-label">⋯ {t("count.unchangedLine", { count: lines.length - head - tail })}</span>
      </button>
      {tail > 0 && some(lines.length - tail, lines.length)}
    </div>
  );
}
