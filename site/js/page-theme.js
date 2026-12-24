/* This page in one of the app's themes: the page's colours are named after the app's (site.css
   says which is which), so each takes the theme's. */
import { $ } from "./common.js";
import { asText } from "./app-themes.js";

const root = document.documentElement;
/** The page's colours that have the app's own names. */
const SAME = [
  "--border", "--border-strong", "--border-hover", "--text", "--accent", "--accent-2", "--on-accent", "--on-lane",
  "--success", "--success-text", "--danger", "--danger-text", "--warning", "--warning-text", "--purple", "--added", "--removed", "--match",
  "--syntax-keyword", "--syntax-function", "--graph-ring", "--checker-a", "--checker-b", "--kind-code", "--kind-art", "--kind-levels", "--kind-audio",
];
/** The ones named otherwise, and the app's name for each. */
const OTHER = {
  "--page": "--chrome", "--card": "--bg", "--panel": "--bg-panel", "--raised": "--bg-raised", "--hover": "--bg-hover", "--selected": "--bg-selected", "--active": "--bg-active",
  "--text-2": "--text-secondary", "--muted": "--text-muted", "--faint": "--text-faint", "--go": "--accent-fill", "--go-2": "--accent-fill-2", "--on-go": "--on-accent-fill",
};
/** The five colours this page's lanes are drawn in: --l1 to --l5, and --t1 to --t5 for the same as words. */
const LANES = [1, 2, 3, 4, 5];
/** On a light page: softer shadows and glows, darker words on labels, and the logos that are white the other way round. */
const LIGHT = {
  "--shadow-card": "0 24px 60px -24px rgba(40, 44, 70, .28), 0 2px 6px rgba(40, 44, 70, .1)",
  "--shadow-big": "0 50px 120px rgba(40, 44, 70, .24), 0 14px 40px rgba(40, 44, 70, .14)",
  "--glow": "0.5",
  "--vivid": "60%",
  "--white-logo": "invert(1)",
};

function colours({ dark, roles, lanes }) {
  const page = Object.fromEntries([...SAME.map((name) => [name, name]), ...Object.entries(OTHER)].map(([name, role]) => [name, roles[role]]));
  const five = [lanes[0], lanes[1], lanes[3], roles["--success"], lanes[4]];
  LANES.forEach((n, i) => {
    page[`--l${n}`] = five[i];
    page[`--t${n}`] = asText(five[i], page["--page"], page["--text"]);
  });
  page["--logo-ink"] = dark ? "#ffffff" : page["--text"];
  page["--logo-dot"] = page["--page"];
  return page;
}

// Once the browser knows these are colours, it fades from one theme's to the next's.
let fade = "";
try {
  const names = [...SAME, ...Object.keys(OTHER), ...LANES.flatMap((n) => [`--l${n}`, `--t${n}`]), "--logo-ink", "--logo-dot"];
  names.forEach((name) => CSS.registerProperty({ name, syntax: "<color>", inherits: true, initialValue: "#000" }));
  fade = names.map((name) => `${name} .35s`).join(", ");
} catch (e) { /* they change at once */ }

let worn = [];
/** Puts a theme on the page, or with none, the page's own colours back. `now` is for a colour being dragged. */
export function wear(look, now = false) {
  const next = look ? { ...colours(look), ...(look.dark ? {} : LIGHT) } : {};
  root.style.transition = now ? "none" : fade;
  worn.filter((name) => !(name in next)).forEach((name) => root.style.removeProperty(name));
  worn = Object.keys(next);
  worn.forEach((name) => root.style.setProperty(name, next[name]));
  // The browser's own parts: scrollbars, and what a colour's picker looks like.
  root.style.colorScheme = look && !look.dark ? "light" : "";
  $('meta[name="color-scheme"]').content = look && !look.dark ? "light" : "dark";
}
