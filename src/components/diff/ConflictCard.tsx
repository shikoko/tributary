import { useEffect, useMemo, useRef, useState } from "react";
import type { OneConflictSides } from "../../api";
import {
  chosenLines,
  hasBothSides,
  isBoth,
  linesOf,
  resolveConflict,
  SIDES,
  swapOrder,
  takeBoth,
  toggleLine,
  type Choice,
  type Conflict,
} from "../../lib/conflicts";
import { markDifferences, sharedIndent } from "../../lib/conflictWords";
import { modKey } from "../../lib/platform";
import { CheckIcon } from "../Icons";
import { Button } from "../ui/Button";
import { ConflictCode, SideLines } from "./ConflictCode";
import { ConflictSideHead, KeyButton } from "./ConflictSide";
import { t } from "../../i18n";

interface Props {
  conflict: Conflict;
  number: number;
  count: number;
  /** What the two sides are called, like "main" and "feature/sync". */
  mine: string;
  theirs: string;
  /** Who changed its lines on each side, where that's known. */
  commits: OneConflictSides | undefined;
  language: string | null;
  /** The one the keys are for. */
  current: boolean;
  choice: Choice | undefined;
  /** What's being written for it, while its box is open. */
  draft: string | undefined;
  /** Something was picked. With `done`, that's all there is to do here: on to the next one. */
  onChoose: (choice: Choice | undefined, done: boolean) => void;
  onDraft: (draft: string | null) => void;
  /** It was clicked, or got the focus: it's the one to work on. */
  onCurrent: (card: HTMLElement) => void;
}

/** What it's fixed with, in a few words. */
function describe(conflict: Conflict, choice: Choice, mine: string, theirs: string): string {
  if (choice.kind === "text") return t("conflictEditor.edited");
  if (choice.kind === "side") return choice.side === "mine" ? t("conflictEditor.mineMine", { mine }) : t("conflictEditor.theirsTheirs", { theirs });
  if (!isBoth(conflict, choice)) return t("conflictEditor.theLinesYouTicked");
  return choice.first === "mine" ? t("conflictEditor.bothMineThenTheirs") : t("conflictEditor.bothTheirsThenMine");
}

/** What its box starts with when you write it yourself: what's chosen, or else both sides. */
export const startOfDraft = (conflict: Conflict, choice: Choice | undefined) => resolveConflict(conflict, choice ?? takeBoth(conflict));

/**
 * One conflict: both sides next to each other, to take one whole, tick lines of each, or
 * write it by hand, with what that gives under them. Once it's fixed and you're on another
 * one, only the result shows.
 */
export function ConflictCard(props: Props) {
  const { conflict, number, count, choice, draft, current, language, onChoose, onDraft, onCurrent } = props;
  const [showBase, setShowBase] = useState(false);
  const fixed = choice !== undefined && draft === undefined;
  const open = current || !fixed;
  const names = { mine: props.mine, theirs: props.theirs };
  const sides = useMemo(() => {
    const plain = { mine: linesOf(conflict.mine), theirs: linesOf(conflict.theirs) };
    const strip = (line: string) => line.replace(/\r?\n$/, "");
    const indent = sharedIndent([...plain.mine, ...plain.theirs].map(strip)).length;
    const mine = plain.mine.map((line) => strip(line).slice(indent));
    const theirs = plain.theirs.map((line) => strip(line).slice(indent));
    return { lines: { mine, theirs }, marks: markDifferences(mine, theirs) };
  }, [conflict]);
  const canTakeBoth = SIDES.every((side) => sides.lines[side].length > 0);
  // Its box opens at the bottom of the card, which can be out of view.
  const writing = draft !== undefined;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (writing) box.current?.scrollIntoView({ block: "nearest" });
  }, [writing]);
  const write = () => onDraft(startOfDraft(conflict, choice));
  const takeDraft = () => onChoose({ kind: "text", text: draft ?? "" }, true);

  return (
    <section
      className={`conflict-card${current ? " current" : ""}${fixed ? " fixed" : ""}`}
      aria-label={t("conflictEditor.conflictNumberOfCount", { number, count })}
      aria-current={current || undefined}
      tabIndex={-1}
      // Its buttons say for themselves which one is next.
      onClick={(event) => open && !current && !(event.target as Element).closest("button") && onCurrent(event.currentTarget)}
      onFocus={(event) => !current && open && event.target !== event.currentTarget && event.target.matches(":focus-visible") && onCurrent(event.currentTarget)}
    >
      <header className="conflict-card-head">
        {fixed && <CheckIcon size={14} />}
        <span className="conflict-number">{t("conflictEditor.conflictNumberOfCount", { number, count })}</span>
        {fixed && !current ? (
          <span className="conflict-chosen">{describe(conflict, choice, props.mine, props.theirs)}</span>
        ) : (
          <span className="conflict-hint">{current && !writing && t("conflictEditor.tickTheLinesYouWant")}</span>
        )}
        {!open ? (
          <Button kind="outline" size="small" className="conflict-button" onClick={(event) => onCurrent(event.currentTarget.closest<HTMLElement>(".conflict-card")!)}>
            {t("conflictEditor.change")}
          </Button>
        ) : (
          !writing && (
            <>
              {canTakeBoth && <KeyButton label={t("conflictEditor.useBoth")} keyName="3" pressed={isBoth(conflict, choice)} onClick={() => onChoose(takeBoth(conflict), true)} />}
              <KeyButton label={t("conflictEditor.writeItYourself")} keyName="E" pressed={choice?.kind === "text"} onClick={write} />
            </>
          )
        )}
      </header>
      {!open ? (
        <ConflictCode className="conflict-result" text={resolveConflict(conflict, choice!)} language={language} />
      ) : (
        <>
          <div className="conflict-sides">
            {SIDES.map((side) => (
              <div key={side} className={`conflict-side ${side}`}>
                <ConflictSideHead side={side} name={names[side]} commit={props.commits?.[side] ?? null}>
                  <KeyButton
                    label={side === "mine" ? t("conflictEditor.useMine") : t("conflictEditor.useTheirs")}
                    keyName={side === "mine" ? "1" : "2"}
                    pressed={choice?.kind === "side" && choice.side === side}
                    disabled={writing}
                    onClick={() => onChoose({ kind: "side", side }, true)}
                  />
                </ConflictSideHead>
                <SideLines
                  side={side}
                  lines={sides.lines[side]}
                  marks={sides.marks[side]}
                  language={language}
                  chosen={writing ? [] : chosenLines(conflict, choice, side)}
                  disabled={writing}
                  onToggle={(line) => onChoose(toggleLine(conflict, choice, side, line), false)}
                />
              </div>
            ))}
          </div>
          {conflict.base !== null && (
            <div className="conflict-base">
              <Button kind="link" onClick={() => setShowBase(!showBase)} aria-expanded={showBase}>
                {t("conflictEditor.valueWhatItWasBeforeEither", { value: showBase ? t("conflictEditor.hide") : t("common.show") })}
              </Button>
              {showBase && <ConflictCode className="conflict-before" text={conflict.base} language={language} />}
            </div>
          )}
          {writing ? (
            <div className="conflict-edit" ref={box}>
              <textarea
                className="conflict-textarea"
                value={draft}
                spellCheck={false}
                autoFocus={current}
                rows={Math.min(20, Math.max(4, draft.split("\n").length + 1))}
                onChange={(event) => onDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  takeDraft();
                }}
                aria-label={t("conflictEditor.conflictNumberAsItShouldBe", { number })}
              />
              <div className="conflict-edit-actions">
                <Button kind="outline" onClick={() => onDraft(null)}>
                  {t("common.cancel")}
                </Button>
                <Button kind="primary" onClick={takeDraft} title={`${modKey}Enter`}>
                  {t("conflictEditor.useThis")}
                </Button>
              </div>
            </div>
          ) : (
            choice && (
              <div className="conflict-becomes">
                <div className="conflict-becomes-head">
                  <span>{t("conflictEditor.whatYoullGet")}</span>
                  {hasBothSides(choice) && (
                    <Button kind="link" onClick={() => onChoose(swapOrder(choice), false)}>
                      {t("conflictEditor.swapOrder")}
                    </Button>
                  )}
                </div>
                <ConflictCode className="conflict-result" text={resolveConflict(conflict, choice)} language={language} />
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}
