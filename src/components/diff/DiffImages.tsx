import { useMemo, useState } from "react";
import type { FileDiff, Media } from "../../api";
import { svgSize, svgText } from "../../lib/embeddedPictures";
import { missingSide } from "../../lib/media";
import { tx } from "../../i18n/rich";
import { t } from "../../i18n";
import { ImageModeSwitch, useImageMode, type ImageMode } from "./ImageModes";
import { atLeast, ChangedPixels, Overlay, type Size } from "./ImageOverlays";
import { MEDIA_SIDES, MediaCaption, sideClass, sidesClass, type MediaSides, type Side } from "./MediaSides";

/** Drawings (SVGs) are shown at least this wide, and compared pixel by pixel at least this big. */
const VECTOR_WIDTH = 256;
const VECTOR_PIXELS = 512;

/** Small pictures (icons) are shown bigger, in whole steps, pixel by pixel, to about this size. */
const SMALL_PICTURE = 128;
const ENLARGED = 256;

/** How many times bigger to show a picture of `size` (1 for one that isn't small). */
function enlargement(size: Size | undefined): number {
  const longest = size ? Math.max(size.width, size.height) : 0;
  return longest > 0 && longest < SMALL_PICTURE ? Math.min(8, Math.floor(ENLARGED / longest)) : 1;
}

/** How big an SVG says it is (browsers say 300 × 150 for one that doesn't give a size). */
function vectorSize(url: string | null): Size | null {
  const text = url ? svgText(url) : null;
  const size = text ? svgSize(text) : null;
  return size ? { width: size[0], height: size[1] } : null;
}

interface Props {
  diff: Pick<FileDiff, "path" | "sizeBefore" | "sizeAfter">;
  media: Media;
  /** What the two versions are, when they aren't before and after. */
  sides?: MediaSides;
  /** How they're compared, when the switch for it is elsewhere. */
  imageMode?: ImageMode;
}

/**
 * A picture before and after: side by side, one wiping over the other, faded over each
 * other (onion skin), or with the pixels that changed highlighted.
 */
export function DiffImages({ diff, media, sides, imageMode }: Props) {
  const [stored, setMode] = useImageMode();
  const both = Boolean(media.before && media.after);
  const mode = both ? (imageMode ?? stored) : "side";
  // A drawing has the size it says, and is drawn sharp at any size.
  const vector = media.format === "svg";
  const drawn = useMemo(() => (vector ? { before: vectorSize(media.before), after: vectorSize(media.after) } : null), [vector, media.before, media.after]);
  // How big the pictures shown are (previews of textures can be smaller than the files),
  // kept with the pictures they're of: a small one can load before an effect would run.
  const [sizes, setSizes] = useState<{ before: string | null; after: string | null; of: Partial<Record<Side, Size>> }>({ before: null, after: null, of: {} });
  const shown = sizes.before === media.before && sizes.after === media.after ? sizes.of : {};
  const loaded = (side: Side) => (event: { currentTarget: HTMLImageElement }) => {
    const { naturalWidth, naturalHeight } = event.currentTarget;
    const { width, height } = drawn?.[side] ?? { width: naturalWidth, height: naturalHeight };
    setSizes((current) => {
      const of = current.before === media.before && current.after === media.after ? current.of : {};
      if (of[side]?.width === width && of[side]?.height === height) return current;
      return { before: media.before, after: media.after, of: { ...of, [side]: { width, height } } };
    });
  };

  /** "2048 × 2048", and whether it's shown smaller. */
  const facts = (side: Side): string | null => {
    const file = side === "before" ? media.beforeDimensions : media.afterDimensions;
    const picture = shown[side];
    const [width, height] = file ?? (picture ? [picture.width, picture.height] : []);
    if (!width || !height) return null;
    const times = vector ? 1 : enlargement(picture);
    const shownAs = file && picture && picture.width < file[0] ? t("diffImages.shownSmaller") : times > 1 ? t("diffImages.shownTimesBigger", { times }) : "";
    return `${Math.round(width)} × ${Math.round(height)}${shownAs}`;
  };
  const missing = (side: Side) => (side === "before" ? media.beforeNote : media.afterNote) ?? missingSide(diff, side);

  return (
    <div className="diff-images-frame">
      {both && !imageMode && <ImageModeSwitch mode={mode} onMode={setMode} />}
      {mode === "side" ? (
        <div className={`${sidesClass(sides)} diff-images`}>
          {MEDIA_SIDES.map((side) => (
            <figure key={side} className={`${sideClass(side, sides)} diff-image`}>
              <MediaCaption side={side} sides={sides} facts={facts(side)} />
              <div className="diff-image-frame">
                {media[side] ? (
                  <img
                    src={media[side]!}
                    alt={`${diff.path}, ${sides ? sides[side].name : side}`}
                    onLoad={loaded(side)}
                    // A small drawing (an icon) is shown bigger: it stays sharp. A small picture
                    // is too, in whole steps, its pixels kept square.
                    className={!vector && enlargement(shown[side]) > 1 ? "enlarged" : undefined}
                    style={
                      vector
                        ? { width: Math.max(shown[side]?.width ?? 0, VECTOR_WIDTH) }
                        : enlargement(shown[side]) > 1
                          ? { width: shown[side]!.width * enlargement(shown[side]) }
                          : undefined
                    }
                  />
                ) : (
                  <span className="diff-image-missing">{missing(side)}</span>
                )}
              </div>
            </figure>
          ))}
        </div>
      ) : (
        <>
          {sides ? (
            <div className={sidesClass(sides)}>
              {MEDIA_SIDES.map((side) => (
                <section key={side} className={sideClass(side, sides)}>
                  <MediaCaption side={side} sides={sides} facts={facts(side)} />
                </section>
              ))}
            </div>
          ) : (
            <div className="diff-image-sizes">
              <span>{tx("diffImages.beforeValue", { value: facts("before") && <span className="diff-media-facts">{facts("before")}</span> })}</span>
              <span>{tx("diffImages.afterValue", { value: facts("after") && <span className="diff-media-facts">{facts("after")}</span> })}</span>
            </div>
          )}
          {mode === "pixels" ? (
            <ChangedPixels before={media.before!} after={media.after!} path={diff.path} sides={sides} size={drawn ? atLeast(drawn.after ?? drawn.before, VECTOR_PIXELS) : undefined} />
          ) : (
            <Overlay
              mode={mode}
              before={media.before!}
              after={media.after!}
              path={diff.path}
              sides={sides}
              onLoad={loaded}
              size={shown.after ?? shown.before}
              pixelated={!vector && enlargement(shown.after ?? shown.before) > 1}
            />
          )}
        </>
      )}
    </div>
  );
}
