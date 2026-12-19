import { useLayoutEffect, useRef } from "react";
import { animate } from "../lib/motion";
import { SLIDE_EASE, SLIDE_MS, drawnScale, moved, placeIn, placeStyle, slideFrames, type Place } from "../lib/switchSlide";

/** Where `button` is in its switch. */
function placeOf(button: HTMLElement, around: HTMLElement): Place {
  const box = around.getBoundingClientRect();
  return placeIn(button.getBoundingClientRect(), box, around.clientLeft, around.clientTop, drawnScale(box.width, around.offsetWidth));
}

/** Puts `highlight` over its switch's picked button, if it's placed and not sliding. */
function replace(highlight: HTMLElement) {
  const around = highlight.parentElement;
  const picked = around?.querySelector<HTMLElement>(":scope > button.selected");
  if (!around || !picked || highlight.hidden || highlight.getAnimations().length > 0) return;
  Object.assign(highlight.style, placeStyle(placeOf(picked, around)));
}

/** Where the highlight is drawn now, part way through a slide or not. */
function drawnAt(highlight: HTMLElement): Place {
  const style = getComputedStyle(highlight);
  return { left: parseFloat(style.left), top: parseFloat(style.top), width: parseFloat(style.width), height: parseFloat(style.height) };
}

/**
 * The highlight behind a switch's picked button, for the first thing in a .diff-switch: it
 * slides to the next button picked instead of jumping there, from wherever it is (even part way
 * through a slide). `on` is what's picked: it moves when that changes. When the switch changes
 * size (its words loaded, a count added to a button, another language) it's put over the picked
 * button again, without sliding. With reduced motion it moves at once. Until it's placed, and
 * with no button picked, it's hidden, and the picked button has its own background.
 */
export function SwitchHighlight({ on }: { on: unknown }) {
  const ref = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const highlight = ref.current;
    const around = highlight?.parentElement;
    if (!highlight || !around) return;
    const picked = around.querySelector<HTMLElement>(":scope > button.selected");
    if (!picked) {
      highlight.hidden = true;
      placed.current = false;
      return;
    }
    const to = placeOf(picked, around);
    const from = placed.current ? drawnAt(highlight) : null;
    for (const animation of highlight.getAnimations()) animation.cancel();
    Object.assign(highlight.style, placeStyle(to));
    highlight.hidden = false;
    placed.current = true;
    const slide = from && moved(from, to) ? animate(highlight, slideFrames(from, to), { duration: SLIDE_MS, easing: SLIDE_EASE }) : null;
    // Where the button is by the end, if the switch changed size while it slid.
    slide?.finished.then(() => replace(highlight), () => {});
  }, [on]);

  // Over the picked button again when the switch or one of its buttons changes size.
  useLayoutEffect(() => {
    const highlight = ref.current;
    const around = highlight?.parentElement;
    if (!highlight || !around || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => replace(highlight));
    observer.observe(around);
    for (const button of around.querySelectorAll(":scope > button")) observer.observe(button);
    return () => observer.disconnect();
  });

  return <span ref={ref} className="switch-highlight" aria-hidden="true" hidden />;
}
