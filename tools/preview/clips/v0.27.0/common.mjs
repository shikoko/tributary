// What 0.27.0's scenes (clips/v0.27.0.mjs) share: the pointer's moves, and keys pressed.

/** The pace for the pointer: brisk, as someone who knows where they're going. */
export const BRISK = 40;

/** Where the pointer waits, before and after: outside what's recorded. */
export async function rest(page, at) {
  page.pointerAt = at;
  await page.mouse.move(at.x, at.y);
}

/** Points at `target`, then clicks it, and waits `ms`. */
export async function press(page, point, pause, target, ms) {
  await point(page, target, { pace: BRISK });
  await pause(page, 250);
  await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
  await pause(page, ms);
}

/**
 * Shows a picture of `key` by the pointer for `ms`: nothing else in the recording would say
 * that a key was pressed, or is held.
 */
export async function showKey(page, key, ms = 1100) {
  await page.evaluate(
    ({ key, x, y, ms }) => {
      const cap = document.createElement("div");
      cap.setAttribute("aria-hidden", "true");
      cap.textContent = key;
      cap.style.cssText = `position: fixed; left: ${x + 22}px; top: ${y + 14}px; z-index: 2147483646; pointer-events: none; display: grid; place-items: center; min-width: 34px; height: 34px; padding: 0 ${key.length > 1 ? 10 : 0}px; border: 1px solid #8b93a7; border-bottom-width: 3px; border-radius: 7px; background: #f4f5f8; color: #14161b; font: 600 17px/1 system-ui, sans-serif; box-shadow: 0 6px 18px rgb(0 0 0 / 0.45);`;
      document.body.append(cap);
      setTimeout(() => cap.remove(), ms);
    },
    { key, ms, ...page.pointerAt },
  );
}

/** Presses `key`, with a picture of it by the pointer for a moment. */
export async function pressKey(page, pause, key) {
  await showKey(page, key.toUpperCase());
  await pause(page, 450);
  await page.keyboard.press(key);
}

/** Points at `target`, then clicks it with `key` held ("Shift" or "Control"), pictured, and waits `ms`. */
export async function clickWith(page, point, pause, key, target, ms) {
  await point(page, target, { pace: BRISK });
  await showKey(page, key === "Control" ? "Ctrl" : key);
  await pause(page, 550);
  await page.keyboard.down(key);
  await page.mouse.click(page.pointerAt.x, page.pointerAt.y);
  await page.keyboard.up(key);
  await pause(page, ms);
}
