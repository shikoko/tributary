import { useRef, useState } from "react";
import type { FileDiff, Media } from "../../api";
import { formatDuration, missingSide } from "../../lib/media";
import { Button } from "../ui/Button";
import { MEDIA_SIDES, MediaCaption, sideClass, sidesClass, type MediaSides } from "./MediaSides";
import { t } from "../../i18n";

/** Both versions of a video side by side, with a button to play them together. */
export function DiffVideo({ diff, media, sides }: { diff: FileDiff; media: Media; sides?: MediaSides }) {
  const players = { before: useRef<HTMLVideoElement>(null), after: useRef<HTMLVideoElement>(null) };
  const [facts, setFacts] = useState<Record<"before" | "after", string>>({ before: "", after: "" });
  const both = Boolean(media.before && media.after);

  const playBoth = () => {
    const videos = [players.before.current, players.after.current].filter((video): video is HTMLVideoElement => Boolean(video));
    const playing = videos.some((video) => !video.paused);
    for (const video of videos) {
      if (playing) video.pause();
      else {
        video.currentTime = 0;
        video.play().catch(() => {});
      }
    }
  };

  return (
    <div className={`${sidesClass(sides)} diff-video`}>
      {MEDIA_SIDES.map((side) => (
        <figure key={side} className={sideClass(side, sides)}>
          <MediaCaption side={side} sides={sides} facts={facts[side]} />
          {media[side] ? (
            <video
              ref={players[side]}
              src={media[side]!}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={(event) => {
                const video = event.currentTarget;
                setFacts((current) => ({ ...current, [side]: `${formatDuration(video.duration)} · ${video.videoWidth}×${video.videoHeight}` }));
              }}
            />
          ) : (
            <div className="diff-media-missing">{missingSide(diff, side)}</div>
          )}
        </figure>
      ))}
      {both && (
        <div className="diff-media-actions">
          <Button kind="outline" onClick={playBoth}>
            <span className="button-label">{t("diffVideo.playBoth")}</span>
          </Button>
        </div>
      )}
    </div>
  );
}
