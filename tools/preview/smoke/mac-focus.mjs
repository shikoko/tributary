// What a click does to the focus on a Mac, for the page in a browser that isn't on one. In
// Safari and in the Mac app's window (WebKit on macOS), pressing a button, a checkbox, a radio
// button or a list box doesn't focus it, unless it has a tabindex of its own: the focus goes
// to the nearest thing around it that a click can focus (a dialog), or nowhere. Everywhere
// else it goes to the button. So a box that does something when it loses the focus (an empty
// argument that goes) sees the focus leave for its own row's button in Chromium and in WebKit
// on Linux, and leave for the dialog on a Mac. With this, it leaves for the dialog everywhere,
// and a step that only passes on a Mac fails on the other systems too.
//
// Tab too: with the Mac's keyboard navigation off (as it is out of the box, and on GitHub's
// Macs), Tab skips buttons, checkboxes, radio buttons and links that have no tabindex of their
// own, and goes only to text boxes, lists and the like. Option-Tab goes to all of them.

/**
 * The script to put in the page before its own (`page.addInitScript(macFocus)`). A page that
 * keeps the focus where it is by cancelling the press (`preventDefault` on `mousedown`) still
 * does; one that doesn't has the focus moved as a Mac moves it, once its own handlers have run.
 * Tab skips what it skips on a Mac; Alt+Tab (Option-Tab) doesn't.
 */
export function macFocus() {
  const CONTROL = "button, select, input[type='button'], input[type='submit'], input[type='reset'], input[type='checkbox'], input[type='radio'], input[type='color'], input[type='file'], input[type='range'], input[type='image']";
  const FOCUSABLE = `${CONTROL}, input, textarea, a[href], area[href], iframe, [tabindex], [contenteditable]:not([contenteditable='false'])`;
  /** Whether a press focuses `element` on a Mac: not a control, unless its tabindex is its own. */
  const takesFocus = (element) => !element.matches(CONTROL) || element.hasAttribute("tabindex");
  const usable = (element) => !element.matches(":disabled") && element.getClientRects().length > 0;
  const parent = (element) => element.parentElement ?? (element.getRootNode() instanceof ShadowRoot ? element.getRootNode().host : null);

  window.addEventListener(
    "mousedown",
    (event) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      // What a press here focuses everywhere else: the nearest thing that can be focused.
      let nearest = event.target;
      while (nearest && !(nearest.matches(FOCUSABLE) && usable(nearest))) nearest = parent(nearest);
      if (!nearest || takesFocus(nearest)) return;
      // On a Mac: the nearest around it that a press can focus, or nowhere.
      let mac = parent(nearest);
      while (mac && !(mac.matches(FOCUSABLE) && usable(mac) && takesFocus(mac))) mac = parent(mac);
      // The browser doesn't move the focus itself; it's moved here, after the page's own
      // handlers (the last of them, or the one that stops the event going further), unless one
      // of them cancels the press.
      let cancelled = false;
      let done = false;
      const own = { preventDefault: event.preventDefault, stopPropagation: event.stopPropagation, stopImmediatePropagation: event.stopImmediatePropagation };
      own.preventDefault.call(event);
      const move = () => {
        if (done) return;
        done = true;
        window.removeEventListener("mousedown", move);
        if (cancelled) return;
        if (mac) mac.focus({ preventScroll: true });
        else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      };
      event.preventDefault = () => {
        cancelled = true;
      };
      event.stopPropagation = () => {
        own.stopPropagation.call(event);
        queueMicrotask(move);
      };
      event.stopImmediatePropagation = () => {
        own.stopImmediatePropagation.call(event);
        queueMicrotask(move);
      };
      Object.defineProperty(event, "defaultPrevented", { get: () => cancelled });
      window.addEventListener("mousedown", move);
    },
    true,
  );

  // What Tab skips on a Mac (a list box isn't skipped, unlike a press on it).
  const SKIPPED_BY_TAB = `${CONTROL.replace("select, ", "")}, a[href], area[href]`;
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
      // Taken out of the order (tabindex -1) until the browser has moved the focus. A page that
      // moves the focus itself on Tab still can: focus() reaches them.
      const skipped = [...document.querySelectorAll(SKIPPED_BY_TAB)].filter((element) => !element.hasAttribute("tabindex"));
      for (const element of skipped) element.setAttribute("tabindex", "-1");
      setTimeout(() => {
        for (const element of skipped) if (element.getAttribute("tabindex") === "-1") element.removeAttribute("tabindex");
      });
    },
    true,
  );
}
