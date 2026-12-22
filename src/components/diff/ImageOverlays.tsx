import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { comparePixels, describePixelChanges, type PixelChanges } from "../../lib/pixels";
import { sideName, type MediaSides, type Side } from "./MediaSides";
import { t } from "../../i18n";

export interface Size {
  width: number;
  height: number;
}

/** How tall a picture can be: with a card for each side of a conflict over it, there's less room. */
const tallest = (sides?: MediaSides) => (sides ? "42vh" : "60vh");

/** Changed pixels are painted in this (a vivid pink that stands out on grey). */
const HIGHLIGHT: [number, number, number] = [255, 43, 140];

/** After over before: wiped across with a handle (swipe) or faded (onion skin). */
export function Overlay({
  mode,
  before,
  after,
  path,
  sides,
  onLoad,
  size,
  pixelated,
}: {
  mode: "swipe" | "onion";
  before: string;
  after: string;
  path: string;
  sides?: MediaSides;
  onLoad: (side: Side) => (event: { currentTarget: HTMLImageElement }) => void;
  size: Size | undefined;
  /** A small picture, made bigger: its pixels kept square. */
  pixelated: boolean;
}) {
  const [swipe, setSwipe] = useState(50);
  const [fade, setFade] = useState(50);
  const stage = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const follow = (event: ReactPointerEvent) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    setSwipe(Math.min(100, Math.max(0, ((event.clientX - box.left) / box.width) * 100)));
  };
  const ratio = size ? size.width / size.height : 1;
  return (
    <div className="diff-overlay">
      <div className="diff-image-frame diff-overlay-frame">
        <div
          ref={stage}
          className={`diff-overlay-stage ${mode}${pixelated ? " pixelated" : ""}`}
          style={{ aspectRatio: size ? `${size.width} / ${size.height}` : undefined, width: `min(100%, calc(${tallest(sides)} * ${ratio}))` }}
          onPointerDown={(event) => {
            if (mode !== "swipe") return;
            dragging.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            follow(event);
          }}
          onPointerMove={(event) => dragging.current && follow(event)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
        >
          <img src={before} alt={sides ? `${path}, ${sides.before.name}` : t("diffImages.pathBefore", { path })} onLoad={onLoad("before")} draggable={false} />
          <img
            src={after}
            alt={sides ? `${path}, ${sides.after.name}` : t("diffImages.pathAfter", { path })}
            onLoad={onLoad("after")}
            draggable={false}
            style={mode === "swipe" ? { clipPath: `inset(0 0 0 ${swipe}%)` } : { opacity: fade / 100 }}
          />
          {mode === "swipe" && (
            <div className="diff-swipe-handle" style={{ left: `${swipe}%` }} aria-hidden>
              <span />
            </div>
          )}
        </div>
      </div>
      <label className="diff-overlay-slider">
        <span>{sideName("before", sides)}</span>
        <input
          type="range"
          min={0}
          max={100}
          value={mode === "swipe" ? 100 - swipe : fade}
          onChange={(event) => (mode === "swipe" ? setSwipe(100 - Number(event.target.value)) : setFade(Number(event.target.value)))}
          aria-label={sides ? t("diffImages.howMuchOfTheirsShows") : mode === "swipe" ? t("diffImages.howMuchOfTheAfterPicture") : t("diffImages.howStronglyTheAfterPictureShows")}
        />
        <span>{sideName("after", sides)}</span>
      </label>
    </div>
  );
}

/** `size` made bigger, keeping its shape, until its longer side is `pixels` (a drawing with no size: square). */
export function atLeast(size: Size | null, pixels: number): Size {
  const { width, height } = size ?? { width: pixels, height: pixels };
  const scale = Math.max(1, pixels / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Loads a picture from a data: URL. */
function loadPicture(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const picture = new Image();
    picture.onload = () => resolve(picture);
    picture.onerror = () => reject(new Error(t("diffImages.couldntLoadThePicture")));
    picture.src = url;
  });
}

/** The after picture greyed out, with the pixels that changed since before highlighted. */
export function ChangedPixels({ before, after, path, sides, size }: { before: string; after: string; path: string; sides?: MediaSides; size?: Size }) {
  const [wantedWidth, wantedHeight] = [size?.width, size?.height];
  const canvas = useRef<HTMLCanvasElement>(null);
  const [result, setResult] = useState<{ changes: PixelChanges; size: Size; scaled: boolean } | { error: string } | null>(null);
  useEffect(() => {
    let current = true;
    setResult(null);
    Promise.all([loadPicture(before), loadPicture(after)])
      .then(([first, second]) => {
        const target = canvas.current;
        if (!current || !target) return;
        // Pictures of different sizes are compared at the after picture's size (drawings at `size`).
        const width = wantedWidth ?? second.naturalWidth;
        const height = wantedHeight ?? second.naturalHeight;
        const differentSize = wantedWidth === undefined && (first.naturalWidth !== width || first.naturalHeight !== height);
        const read = (picture: HTMLImageElement) => {
          const scratch = document.createElement("canvas");
          scratch.width = width;
          scratch.height = height;
          const context = scratch.getContext("2d", { willReadFrequently: true });
          if (!context) throw new Error(t("diffImages.couldntCompareThePictures"));
          context.drawImage(picture, 0, 0, width, height);
          return context.getImageData(0, 0, width, height).data;
        };
        target.width = width;
        target.height = height;
        const context = target.getContext("2d");
        if (!context) throw new Error(t("diffImages.couldntCompareThePictures"));
        const out = context.createImageData(width, height);
        const changes = comparePixels(read(first), read(second), width, height, out.data, HIGHLIGHT);
        context.putImageData(out, 0, 0);
        setResult({ changes, size: { width, height }, scaled: differentSize });
      })
      .catch((error: unknown) => current && setResult({ error: error instanceof Error ? error.message : String(error) }));
    return () => {
      current = false;
    };
  }, [before, after, wantedWidth, wantedHeight]);
  return (
    <div className="diff-overlay">
      <div className="diff-image-frame diff-overlay-frame">
        <canvas
          ref={canvas}
          className="diff-pixels"
          // As big as the other views: small textures are scaled up, pixel by pixel.
          style={result && "size" in result ? { width: `min(100%, calc(${tallest(sides)} * ${result.size.width / result.size.height}))` } : undefined}
          aria-label={t("diffImages.pathThePixelsThatChanged", { path })}
        />
      </div>
      <p className="diff-pixels-summary">
        {!result
          ? t("common.comparing")
          : "error" in result
            ? result.error
            : `${describePixelChanges(result.changes)}${result.scaled ? t("diffImages.theSizesDifferComparedAtWidth", { width: result.size.width, height: result.size.height }) : ""}`}
      </p>
    </div>
  );
}
