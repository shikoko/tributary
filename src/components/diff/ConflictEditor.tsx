import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { conflictText, type Action, type ConflictText } from "../../api";
import { changeChoices, conflictKeys, isFixed, useFileChoices } from "../../lib/conflictChoices";
import { conflictsIn, parseConflicts, resolvedText, takeBoth, type Choice, type Segment, type Side } from "../../lib/conflicts";
import { lessMotion } from "../../lib/motion";
import { useViewKeys } from "../../lib/overlays";
import { baseName } from "../../lib/paths";
import { languageFor } from "../../lib/syntax";
import { whileCurrent } from "../../lib/whileCurrent";
import { Loader } from "../Loader";
import { Button } from "../ui/Button";
import { ConflictBar } from "./ConflictBar";
import { ConflictCard, startOfDraft } from "./ConflictCard";
import { CleanText } from "./ConflictCode";
import { useConflictCommits } from "./ConflictSide";
import { WholeConflict } from "./WholeConflict";
import { t } from "../../i18n";

interface Props {
  repoPath: string;
  path: string;
  /** What the two sides are called, like "main" and "feature/sync". */
  mine: string;
  theirs: string;
  /** Changes when the repository reloads: the file is read again. */
  version: unknown;
  run: (action: Action) => void | Promise<unknown>;
  /** The file with conflicts that's shown once this one is saved; null when it's the last one. */
  next: string | null;
}

/**
 * A conflicted text file, conflict by conflict: take a side, tick lines of both, or write it
 * here. Saving writes the file and stages it, which marks it resolved. One that can't be fixed
 * that way is taken whole.
 */
export function ConflictEditor(props: Props) {
  const { repoPath, path, version, run } = props;
  const [loaded, setLoaded] = useState<{ path: string; file: ConflictText } | { path: string; error: string } | null>(null);
  useEffect(
    () =>
      whileCurrent(
        conflictText(repoPath, path),
        // The same text again (another reload) stays as it is.
        (file) => setLoaded((was) => (was && "file" in was && was.path === path && was.file.text === file.text && was.file.whole === file.whole ? was : { path, file })),
        (e) => setLoaded({ path, error: String(e) }),
      ),
    [repoPath, path, version],
  );
  const file = loaded?.path === path && "file" in loaded ? loaded.file : null;
  const segments = useMemo(() => (file?.text != null ? parseConflicts(file.text, file.theirsFirst) : null), [file]);

  if (loaded?.path === path && "error" in loaded) {
    return (
      <div className="diff-message">
        <strong>{t("conflictEditor.couldntReadTheFile")}</strong>
        <span>{loaded.error}</span>
      </div>
    );
  }
  if (!file) return <Loader size={88} title={t("conflictEditor.readingTheConflict")} />;
  if (file.text === null) {
    const { mine, theirs } = props;
    return <WholeConflict key={path} repoPath={repoPath} path={path} because={file.whole ?? "notText"} mine={mine} theirs={theirs} version={version} run={run} />;
  }
  if (!segments) {
    return (
      <div className="diff-message">
        <strong>{t("conflictEditor.theConflictMarkersDontAddUp")}</strong>
        <span className="muted">{t("conflictEditor.fixTheFileInAnEditor")}</span>
      </div>
    );
  }
  if (!segments.some((segment) => segment.kind === "conflict")) {
    return (
      <div className="diff-message">
        <strong>{t("conflictEditor.noConflictsLeftInThisFile")}</strong>
        <span className="muted">{t("conflictEditor.itLooksResolvedStageItTo")}</span>
        <Button kind="primary" onClick={() => void run({ kind: "stage", paths: [path] })}>
          {t("conflictEditor.markAsResolved")}
        </Button>
      </div>
    );
  }
  return <Conflicts key={path} {...props} text={file.text} segments={segments} />;
}

const without = <T,>(record: Readonly<Record<string, T>>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([other]) => other !== key));

/** The file's conflicts, each a card, with the lines that merged cleanly between them. */
function Conflicts({ repoPath, path, mine, theirs, run, next, text, segments }: Props & { text: string; segments: Segment[] }) {
  const view = useRef<HTMLDivElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const language = languageFor(path);
  const conflicts = useMemo(() => conflictsIn(segments), [segments]);
  const keys = useMemo(() => conflictKeys(conflicts), [conflicts]);
  const kept = useFileChoices(repoPath, path);
  const commits = useConflictCommits(repoPath, path, text);
  const choices = keys.map((key): Choice | undefined => kept.choices[key]);
  const fixed = keys.map((key) => isFixed(kept, key));
  const left = fixed.filter((done) => !done).length;
  const result = left === 0 ? resolvedText(segments, choices) : null;

  // The conflict being worked on, from the first that isn't fixed; none once they all are.
  const [at, setAt] = useState<number | null>(() => {
    const first = fixed.indexOf(false);
    return first < 0 ? null : first;
  });
  const current = at !== null && at < conflicts.length ? at : null;
  // Cards fold once they're fixed, which moves the ones after them. One you clicked stays
  // where it was under the pointer; one you were taken to is brought into view.
  const moving = useRef<{ card: Element; top: number } | "show" | "first" | null>("first");
  const cardAt = (index: number) => view.current?.querySelectorAll<HTMLElement>(".conflict-card")[index];
  const goTo = (index: number | null, clicked?: Element) => {
    if (index === current) return;
    moving.current = clicked ? { card: clicked, top: clicked.getBoundingClientRect().top } : "show";
    setAt(index);
  };
  useLayoutEffect(() => {
    const move = moving.current;
    moving.current = null;
    const scroller = view.current?.closest(".diff-body");
    if (!move || !scroller) return;
    if (move === "first") {
      // From the top of the file, unless what's left is further down.
      scroller.scrollTop = 0;
      const card = current !== null && cardAt(current);
      if (card) showCard(scroller, card, "instant");
      return;
    }
    if (move !== "show") {
      scroller.scrollTop += move.card.getBoundingClientRect().top - move.top;
      return;
    }
    if (current === null) {
      saveButton.current?.focus({ preventScroll: true });
      return;
    }
    const card = cardAt(current);
    if (!card) return;
    showCard(scroller, card, lessMotion() ? "instant" : "smooth");
    // The button just pressed may be gone, folded with its card.
    if (!card.contains(document.activeElement)) card.focus({ preventScroll: true });
  }, [current]);

  /** The next conflict that isn't fixed, after `index` and then from the top. */
  const nextLeft = (index: number) => {
    const after = fixed.findIndex((done, other) => !done && other > index);
    const next = after >= 0 ? after : fixed.findIndex((done, other) => !done && other !== index);
    return next < 0 ? null : next;
  };
  const choose = (index: number, choice: Choice | undefined, done: boolean) => {
    const key = keys[index];
    changeChoices(repoPath, path, keys, (file) => ({
      choices: choice ? { ...file.choices, [key]: choice } : without(file.choices, key),
      drafts: without(file.drafts, key),
    }));
    if (done) goTo(nextLeft(index));
    else goTo(index, cardAt(index));
  };
  const write = (index: number, draft: string | null) => {
    changeChoices(repoPath, path, keys, (file) => ({ drafts: draft === null ? without(file.drafts, keys[index]) : { ...file.drafts, [keys[index]]: draft } }));
    goTo(index, cardAt(index));
  };
  const takeRest = (side: Side) => {
    const all = Object.fromEntries(keys.filter((_, index) => left === 0 || !fixed[index]).map((key): [string, Choice] => [key, { kind: "side", side }]));
    changeChoices(repoPath, path, keys, (file) => ({ choices: { ...file.choices, ...all }, drafts: {} }));
    goTo(null);
  };
  const step = (delta: 1 | -1) => {
    const next = current === null ? (delta > 0 ? 0 : conflicts.length - 1) : current + delta;
    if (next >= 0 && next < conflicts.length) goTo(next);
  };

  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (result === null || saving) return;
    setSaving(true);
    try {
      await run({ kind: "resolveWithText", file: path, text: result });
    } finally {
      setSaving(false);
    }
  };

  // The keys are for the current one, unless it's being written: its box has the keys then.
  const picks = current !== null && kept.drafts[keys[current]] === undefined ? current : null;
  const pick = (choice: Choice) => (picks === null ? undefined : () => choose(picks, choice, true));
  const both = picks === null ? null : conflicts[picks];
  useViewKeys(view, {
    1: pick({ kind: "side", side: "mine" }),
    2: pick({ kind: "side", side: "theirs" }),
    3: both && both.mine !== "" && both.theirs !== "" ? pick(takeBoth(both)) : undefined,
    e: picks === null ? undefined : () => write(picks, startOfDraft(conflicts[picks], choices[picks])),
    "alt+arrowup": () => step(-1),
    "alt+arrowdown": () => step(1),
  });

  let conflictIndex = 0;
  return (
    <div className="conflict-editor" ref={view}>
      <ConflictBar fixed={fixed} current={current} mine={mine} theirs={theirs} onStep={step} onRest={takeRest}>
        <Button
          kind="primary"
          ref={saveButton}
          disabled={result === null || saving}
          onClick={() => void save()}
          title={result === null ? t("conflictEditor.fixEveryConflictFirst") : t("conflictEditor.saveTheFileAndStageIt")}
        >
          {saving ? t("conflictEditor.saving") : next ? t("conflictEditor.saveAndGoToFile", { file: baseName(next) }) : t("conflictEditor.saveAndMarkResolved")}
        </Button>
      </ConflictBar>
      <div className="conflict-segments">
        {segments.map((segment, segmentIndex) => {
          if (segment.kind === "text") {
            return <CleanText key={segmentIndex} text={segment.text} first={segmentIndex === 0} last={segmentIndex === segments.length - 1} language={language} />;
          }
          const index = conflictIndex++;
          return (
            <ConflictCard
              key={segmentIndex}
              conflict={segment}
              number={index + 1}
              count={conflicts.length}
              mine={mine}
              theirs={theirs}
              commits={commits.conflicts[index]}
              language={language}
              current={current === index}
              choice={choices[index]}
              draft={kept.drafts[keys[index]]}
              onChoose={(choice, done) => choose(index, choice, done)}
              onDraft={(draft) => write(index, draft)}
              onCurrent={(card) => goTo(index, card)}
            />
          );
        })}
      </div>
    </div>
  );
}

/** Scroll `card` into view under the bar, with a little of what's before it, if some of it is out of view. */
function showCard(scroller: Element, card: Element, behavior: ScrollBehavior) {
  const bar = scroller.querySelector(".conflict-bar")?.getBoundingClientRect().bottom ?? 0;
  const { top, bottom } = card.getBoundingClientRect();
  const room = 24;
  if (top >= bar + room && bottom <= scroller.getBoundingClientRect().bottom - room) return;
  scroller.scrollBy({ top: top - bar - room * 3, behavior });
}
