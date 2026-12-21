// What 0.24.0's scenes (clips/v0.24.0.mjs) share: the window, the pointer's moves and typing.

/** Clicks what the pointer is on. */
const click = (page, options) => page.mouse.click(page.pointerAt.x, page.pointerAt.y, options);

/**
 * Points at `target`, then clicks it (with `options`: modifiers, the button, or the pointer's
 * pace), and waits `ms`.
 */
export async function press(page, point, pause, target, ms, options = {}) {
  await point(page, target, { pace: options.pace });
  await pause(page, 250);
  if (options.modifiers) for (const key of options.modifiers) await page.keyboard.down(key);
  await click(page, { button: options.button });
  if (options.modifiers) for (const key of options.modifiers) await page.keyboard.up(key);
  await pause(page, ms);
}

/** Types `text` a key at a time, as someone would. */
export const type = (page, text) => page.keyboard.type(text, { delay: 70 });

/** Where the pointer waits, before and after: outside what's recorded. */
export async function rest(page, at) {
  page.pointerAt = at;
  await page.mouse.move(at.x, at.y);
}

/** The window for the clips, without the sidebar: 16:10. */
export const WINDOW = { width: 1280, height: 800, storage: { "tributary.sidebar.open": false } };

/** The bottom right corner of the window: where the pointer waits. */
export const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** The pace for the pointer: brisk, as someone who knows where they're going. */
export const BRISK = 40;
