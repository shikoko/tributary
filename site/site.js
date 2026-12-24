/* Tributary's website: the hero's graph and the live demos. Plain JS, no dependencies. Each part
   of the page is a module in js/, run in the page's order; this starts them once they're all in. */
import { $, at } from "./js/common.js";
import { spy } from "./js/page.js";
import { hero, frame, HG, buildHero, updateHero } from "./js/hero.js";
import { dlMark, buildJourney, updateJourney } from "./js/journey.js";
import { initGraph } from "./js/graph.js";
import { initTheming } from "./js/theming.js";
import { initThemes } from "./js/themes.js";
import { initUndo } from "./js/undo.js";
import { initArt } from "./js/art.js";
import { initModel } from "./js/model.js";
import { initBigFiles } from "./js/big-files.js";
import { initPR } from "./js/pull-request.js";
import { initSearch } from "./js/search.js";
import { initSimple } from "./js/simple.js";
import { initHosts } from "./js/hosts.js";
import { initForks } from "./js/forks.js";
import { initLately } from "./js/lately.js";
import { initCommands } from "./js/commands.js";
import { initIdentities } from "./js/identities.js";
import { initLanguages } from "./js/languages.js";
import { initFedora } from "./js/fedora.js";

/* ---- Start ---- */
function safe(fn) { try { fn(); } catch (e) { console.error(e); } }
safe(initGraph); safe(initTheming); safe(initThemes); safe(initUndo); safe(initArt); safe(initModel); safe(initBigFiles); safe(initPR); safe(initHosts); safe(initForks); safe(initCommands); safe(initIdentities); safe(initSearch); safe(initSimple); safe(initLanguages); safe(initLately); safe(initFedora);

let raf = 0;
addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; updateHero(); updateJourney(); spy(); }); }, { passive: true });
// Rebuilt only when the hero's geometry changes: its width, or where the app's window starts.
const geom = () => hero.clientWidth + ":" + (at(frame).y - at(hero).y);
let rt = 0, lastGeom = "";
const maybeRebuild = () => { const g = geom(); if (g !== lastGeom) { lastGeom = g; buildHero(); journeyLater(); } else updateHero(); };
// The journey follows the page's layout: rebuilt when anything changes its size.
let jt = 0, lastLayout = "";
const journeyLater = () => { clearTimeout(jt); jt = setTimeout(() => {
  const layout = innerWidth + ":" + $("main").offsetHeight + ":" + at(dlMark).y + ":" + (HG ? HG.yh + ":" + HG.mx : "");
  if (layout !== lastLayout) { lastLayout = layout; safe(buildJourney); } else updateJourney();
}, 160); };
new ResizeObserver(journeyLater).observe(document.body);
new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(maybeRebuild, 80); }).observe(hero);
hero.classList.add("hero-in");
maybeRebuild();
spy();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { maybeRebuild(); journeyLater(); });
addEventListener("load", () => { maybeRebuild(); journeyLater(); });
safe(buildJourney);
// Once drawn, later rebuilds (a resize) show the graph at once.
setTimeout(() => hero.classList.remove("hero-in"), 3600);
