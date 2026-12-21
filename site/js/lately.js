/* =========================================================
   New lately: a row of cards, moved a card at a time by the
   buttons beside the heading, or scrolled sideways.
   ========================================================= */
import { RM, $ } from "./common.js";

export function initLately() {
  const row = $("#nl-row"), back = $("#nl-back"), more = $("#nl-more");
  if (!row) return;
  const step = () => {
    const card = $(".nl-card", row);
    return card ? card.offsetWidth + (parseFloat(getComputedStyle(row).columnGap) || 0) : row.clientWidth;
  };
  const update = () => {
    back.disabled = row.scrollLeft <= 4;
    more.disabled = row.scrollLeft + row.clientWidth >= row.scrollWidth - 4;
  };
  back.addEventListener("click", () => row.scrollBy({ left: -step(), behavior: RM ? "auto" : "smooth" }));
  more.addEventListener("click", () => row.scrollBy({ left: step(), behavior: RM ? "auto" : "smooth" }));
  let raf = 0;
  row.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); }, { passive: true });
  addEventListener("resize", update);
  update();
}
