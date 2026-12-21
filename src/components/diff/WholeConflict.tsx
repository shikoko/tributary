import { useEffect, useRef, useState } from "react";
import { fileDiff, type Action, type FileDiff, type MediaKind, type WholeBecause } from "../../api";
import { SIDES, type Side } from "../../lib/conflicts";
import { formatBytes } from "../../lib/format";
import { whileCurrent } from "../../lib/whileCurrent";
import { Loader } from "../Loader";
import { ConflictSideHead, KeyButton, useConflictCommits, useTakeSide } from "./ConflictSide";
import { DiffMedia } from "./DiffMedia";
import { ImageModeSwitch, useImageMode } from "./ImageModes";
import { SideChanges } from "./SideChanges";
import type { MediaSides } from "./MediaSides";
import { t } from "../../i18n";

interface Props {
  repoPath: string;
  path: string;
  /** Why it isn't fixed line by line. */
  because: WholeBecause;
  /** What the two sides are called, like "main" and "feature/sync". */
  mine: string;
  theirs: string;
  /** Changes when the repository reloads. */
  version: unknown;
  run: (action: Action) => void | Promise<unknown>;
}

const HEADLINES: Record<MediaKind | "file", string> = {
  image: t("wholeConflict.bothSidesChangedThisPicture"),
  audio: t("wholeConflict.bothSidesChangedThisSound"),
  video: t("wholeConflict.bothSidesChangedThisVideo"),
  model: t("wholeConflict.bothSidesChangedThisModel"),
  file: t("wholeConflict.bothSidesChangedThisFile"),
};

const REASONS: Record<WholeBecause, string> = {
  gone: t("wholeConflict.itIsGoneFromYourFolder"),
  tooBig: t("wholeConflict.itIsTooBigToCombine"),
  notText: t("wholeConflict.itIsntText"),
  notUtf8: t("wholeConflict.itIsntUtf8Text"),
  notMerged: t("wholeConflict.gitDidntCombineThem"),
};

/**
 * A file both sides changed that can't be combined line by line, to take one side's whole:
 * a picture, sound, video or 3D model as both have it, or what each side changed in another.
 */
export function WholeConflict({ repoPath, path, because, mine, theirs, version, run }: Props) {
  const view = useRef<HTMLDivElement>(null);
  const commits = useConflictCommits(repoPath, path);
  const { take, saving } = useTakeSide(view, path, run);
  // From mine to theirs; "unread" when that can't be told, which says so in each side.
  const [diff, setDiff] = useState<FileDiff | "unread" | null>(null);
  useEffect(
    () => whileCurrent(fileDiff(repoPath, { kind: "conflict", from: "mine", to: "theirs" }, path), setDiff, () => setDiff("unread")),
    [repoPath, path, version],
  );
  const [mode, setMode] = useImageMode(true);

  const head = (side: Side) => (
    <ConflictSideHead side={side} name={side === "mine" ? mine : theirs} commit={commits[side]}>
      <KeyButton
        label={side === "mine" ? t("conflictEditor.useMine") : t("conflictEditor.useTheirs")}
        keyName={side === "mine" ? "1" : "2"}
        disabled={saving}
        onClick={() => void take(side)}
      />
    </ConflictSideHead>
  );
  const read = diff && diff !== "unread" ? diff : null;
  const media = read?.media ?? null;
  const size = (bytes: number | null | undefined) => (bytes == null ? null : formatBytes(bytes));
  const sides: MediaSides = {
    before: { name: t("conflictList.mine"), head: head("mine"), size: size(read?.sizeBefore) },
    after: { name: t("conflictList.theirs"), head: head("theirs"), size: size(read?.sizeAfter) },
  };
  return (
    <div className="conflict-whole" ref={view}>
      <div className="conflict-bar">
        {/* What it is isn't known until it's read. */}
        <h3 className="conflict-headline">{diff && HEADLINES[media?.kind ?? "file"]}</h3>
        {diff && !media && <span className="conflict-left">{REASONS[because]}</span>}
        <span className="spacer" />
        {media?.kind === "image" && media.before && media.after && <ImageModeSwitch mode={mode} onMode={setMode} conflict />}
      </div>
      {!diff ? (
        <Loader size={88} title={t("conflictEditor.readingTheConflict")} />
      ) : read && media ? (
        <DiffMedia diff={read} media={media} sides={sides} imageMode={mode} />
      ) : (
        <div className="conflict-whole-sides">
          {SIDES.map((side) => (
            <section key={side} className={`conflict-whole-side ${side}`}>
              {head(side)}
              <SideChanges repoPath={repoPath} path={path} side={side} version={version} />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
