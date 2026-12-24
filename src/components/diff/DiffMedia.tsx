import { lazy, Suspense } from "react";
import type { FileDiff, Media } from "../../api";
import { describeSizes } from "../../lib/media";
import { DiffAudio } from "./DiffAudio";
import { DiffImages } from "./DiffImages";
import { DiffVideo } from "./DiffVideo";
import type { ImageMode } from "./ImageModes";
import type { MediaSides } from "./MediaSides";
import { Loader } from "../Loader";
import { t } from "../../i18n";

/** The 3D viewer brings three.js with it: it's loaded only when a model is shown. */
const ModelViewer = lazy(() => import("./ModelViewer"));

interface Props {
  diff: FileDiff;
  media: Media;
  /** What the two versions are, when they aren't before and after. */
  sides?: MediaSides;
  /** How pictures are compared, when the switch for it is elsewhere. */
  imageMode?: ImageMode;
}

/** A picture, sound, video or 3D model, before and after, shown as what it is. */
export function DiffMedia({ diff, media, sides, imageMode }: Props) {
  return (
    <div className="diff-media-frame">
      {media.kind === "image" ? (
        <DiffImages diff={diff} media={media} sides={sides} imageMode={imageMode} />
      ) : media.kind === "audio" ? (
        <DiffAudio diff={diff} media={media} sides={sides} />
      ) : media.kind === "video" ? (
        <DiffVideo diff={diff} media={media} sides={sides} />
      ) : (
        <Suspense fallback={<Loader size={88} title={t("diffMedia.loadingThe3dViewer")} />}>
          <ModelViewer diff={diff} media={media} sides={sides} />
        </Suspense>
      )}
      {/* The sides of a conflict each say their own. */}
      {!sides && <p className="diff-binary-sizes">{describeSizes(diff)}</p>}
    </div>
  );
}
