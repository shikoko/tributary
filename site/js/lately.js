/* =========================================================
   New lately: a list of what's new, and a clip of the one
   that's chosen, beside the list or, on a narrow screen,
   under it.
   ========================================================= */
import { $, $$ } from "./common.js";

const file = (item) => `assets/img/new/${item.dataset.clip}.webp`;

export function initLately() {
  const nv = $("#nv"), pic = $("#nv-pic");
  if (!nv) return;
  const items = $$(".nv-it", nv);
  let on = 0;
  function show(i) {
    if (i === on) return;
    on = i;
    const item = items[i];
    const before = item.getBoundingClientRect().top;
    items.forEach((b, j) => {
      b.classList.toggle("on", j === i);
      b.setAttribute("aria-selected", j === i);
      b.tabIndex = j === i ? 0 : -1;
    });
    nv.style.setProperty("--on", i);
    // On a narrow screen the clip moves under the chosen one: that one stays under the finger.
    const moved = item.getBoundingClientRect().top - before;
    if (Math.abs(moved) > 1) scrollBy({ top: moved, behavior: "instant" });
    // The clip before stays until this one is here.
    const next = new Image();
    next.alt = item.dataset.alt;
    pic.classList.add("wait");
    const put = () => {
      if (on !== i) return;
      pic.replaceChildren(next);
      pic.classList.remove("wait");
    };
    next.onload = put;
    next.onerror = put;
    next.src = file(item);
  }
  items.forEach((b, i) => {
    b.style.setProperty("--i", i);
    b.tabIndex = i === on ? 0 : -1;
    b.addEventListener("click", () => show(i));
    // Pointing at one fetches its clip, so a click shows it at once.
    b.addEventListener("pointerenter", () => { new Image().src = file(b); }, { once: true });
  });
  nv.addEventListener("keydown", (e) => {
    const to = { ArrowDown: on + 1, ArrowUp: on - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined || !e.target.closest(".nv-it")) return;
    e.preventDefault();
    show((to + items.length) % items.length);
    items[on].focus();
  });
}
