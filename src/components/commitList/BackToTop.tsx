import type { RefObject } from "react";
import { t } from "../../i18n";
import { lessMotion } from "../../lib/motion";
import { ArrowUpIcon } from "../Icons";
import { Button } from "../ui/Button";

/** How many screens down the list the button shows: nearer the top, scrolling back is as quick. */
const SCREENS_DOWN = 2;
/** How many screens the list glides at most on its way up; from further down, it starts that near. */
const SCREENS_GLIDED = 3;
/** Space between the button and the scrollbar, whose marks stay in the clear. */
const MARGIN = 14;

/** Whether a list `height` tall, scrolled to `scrollTop`, is far enough down for the button. */
export function farDown(scrollTop: number, height: number): boolean {
  return height > 0 && scrollTop > SCREENS_DOWN * height;
}

/**
 * Scrolls the list to its top. It glides there, so it's clear which way it went, but only over
 * the last few screens: from thousands of commits down, every row on the way would be drawn.
 */
export function scrollToTop(list: HTMLElement) {
  const near = SCREENS_GLIDED * list.clientHeight;
  if (list.scrollTop > near) list.scrollTop = near;
  list.scrollTo({ top: 0, behavior: lessMotion() ? "auto" : "smooth" });
}

interface Props {
  scroller: RefObject<HTMLElement | null>;
  scrollTop: number;
  /** The height of the list on screen, and the width its scrollbar takes. */
  height: number;
  scrollbar: number;
}

/**
 * The round button in the list's bottom right corner, once it's scrolled far down: back to the
 * top. It only scrolls, so the commit that's selected stays selected.
 */
export function BackToTop({ scroller, scrollTop, height, scrollbar }: Props) {
  return (
    <Button
      kind="icon"
      className={`back-to-top${farDown(scrollTop, height) ? " shown" : ""}`}
      style={{ right: scrollbar + MARGIN }}
      title={t("commitList.backToTop")}
      aria-label={t("commitList.backToTop")}
      onClick={() => {
        const list = scroller.current;
        if (!list) return;
        // The button goes at the top: the focus goes to the list, for the arrow keys.
        list.focus({ preventScroll: true });
        scrollToTop(list);
      }}
    >
      <ArrowUpIcon size={16} />
    </Button>
  );
}
