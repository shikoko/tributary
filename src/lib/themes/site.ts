// What the website's colour themes use of the app's: `npm run site:themes` writes
// site/js/app-themes.js from this, so a theme looks the same there as it does in the app.
import { parseHex, readable, toHex, type Rgb } from "../colourMath";
import { builtInLook } from "./builtIn";
import { follow } from "./follow";
import type { Look, OwnTheme } from "./types";

export { accentsOf, BUILT_IN, builtIn, builtInLook } from "./builtIn";
export { unusedName } from "./own";
export { MAIN_COLOURS } from "./roles";
export { themeFileName, themeText } from "./text";

/** The colours of a theme made on the website: only its main ones can be changed there. */
export const ownLook = ({ start, main }: OwnTheme): Look => follow(builtInLook(start, main.accent, "green-red"), main, false);

/** `colour` for words on `background`: moved towards `text` by as little as makes it read. */
export function asText(colour: string, background: string, text: string): string {
  const [from, behind, towards] = [colour, background, text].map((hex) => parseHex(hex) as Rgb);
  return toHex(readable(from, behind, towards));
}
