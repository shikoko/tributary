/* =========================================================
   7. Simple mode: one switch morphs the window.
   ========================================================= */
import { RM, $, $$, esc, svg, el, rounded, autoplay, wait, ICON } from "./common.js";

export function initSimple() {
  const sm = $("#sm"), sw = $("#sm-switch"), files = $("#sm-files"), commits = $("#sm-commits"), gsvg = $("#sm-graph-svg");
  const FILES = [
    { n: "Barber.uasset", p: "Content/Characters", st: "M", k: "var(--kind-art)", ic: ICON.cube, pills: ["also", "lock"] },
    { n: "Theme.wav", p: "Content/Audio", st: "M", k: "var(--kind-audio)", ic: ICON.music, pills: ["big"] },
    { n: "Intro.mp4", p: "Content/Cinematics", st: "A", k: "var(--l5)", ic: ICON.film, pills: ["big"] },
    { n: "Chair.uasset", p: "Content/Props", st: "M", k: "var(--kind-art)", ic: ICON.cube, pills: [] },
  ];
  const PILL = { big: "Big file", lock: `${ICON.lock}Locked by you`, also: "Rosa changed it too" };
  el("li", "grp sm-tech", "Not staged · 1", files);
  FILES.forEach((f, i) => {
    if (i === 1) el("li", "grp sm-tech", "Staged · 3", files);
    const li = el("li", null, `<span class="ck sm-simple">${ICON.check}</span><span class="st ${f.st} sm-tech">${f.st}</span><span class="fic">${f.ic}</span><span class="fn">${f.n}</span><span class="fp">${f.p}</span><span class="tags sm-simple">${f.pills.map((p) => `<span class="pill ${p}">${PILL[p]}</span>`).join("")}</span>`, files);
    li.style.setProperty("--k", f.k);
    li.dataset.flip = "f" + i;
  });
  // The technical view's graph.
  const ROWS = [
    ["Hang a lantern by the door", "RB", 0, "main"], ["Add a tavern chair", "RB", 0], ["Pad the stool's seat", "RB", 1, "art/barber-v2"],
    ["Give the stool a back", "TP", 0], ["Stop the stool wobbling", "TP", 2, "fix/door"], ["Make the door creak", "TP", 1],
    ["Import the level instances", "DR", 0], ["Record the tavern door", "TP", 2], ["Light the tavern", "RB", 0], ["Furnish the tavern", "TP", 0], ["Set up the studio", "MC", 0],
  ];
  const LC = ["--l1", "--l2", "--l3"];
  const RH = 34, X = (c) => 18 + c * 20, Y = (r) => r * RH + RH / 2;
  const H = ROWS.length * RH;
  gsvg.setAttribute("width", 84); gsvg.setAttribute("height", H); gsvg.setAttribute("viewBox", `0 0 84 ${H}`);
  const lane = (d, c) => { const p = svg("path", { d, class: "e" }, gsvg); p.style.stroke = `var(${LC[c]})`; };
  lane(`M${X(0)} ${Y(0)}V${H}`, 0);
  lane(rounded([[X(1), Y(2)], [X(1), Y(6)], [X(0), Y(6)]], 9), 1);
  lane(rounded([[X(2), Y(4)], [X(2), Y(9)], [X(0), Y(9)]], 9), 2);
  ROWS.forEach(([m, w, c, label], r) => {
    const n = svg("circle", { cx: X(c), cy: Y(r), r: 6, class: "n" }, gsvg); n.style.fill = `var(${LC[c]})`;
    el("li", null, `${label ? `<span class="chip${label === "main" ? " head" : ""}" style="--c: var(${LC[c]})">${label === "main" ? ICON.check : ""}<span class="t">${label}</span></span>` : ""}<span>${esc(m)}</span><small>${w}</small>`, commits);
  });

  let busy = false, simple = false;
  function setMode(on, animate) {
    if (busy || on === simple) return;
    simple = on;
    sw.setAttribute("aria-checked", on);
    const going = $$(on ? ".sm-tech" : ".sm-simple", sm), coming = $$(on ? ".sm-simple" : ".sm-tech", sm);
    if (!animate || RM || !Element.prototype.animate) { sm.dataset.mode = on ? "simple" : "tech"; return; }
    busy = true;
    going.forEach((e) => e.classList.add("sm-going"));
    sm.classList.add("fade-out");
    setTimeout(() => {
      const flips = $$("[data-flip]", sm);
      const first = new Map(flips.map((e) => [e, e.getBoundingClientRect()]));
      sm.dataset.mode = on ? "simple" : "tech";
      sm.classList.remove("fade-out");
      going.forEach((e) => e.classList.remove("sm-going"));
      coming.forEach((e) => { e.classList.remove("sm-coming"); void e.offsetWidth; e.classList.add("sm-coming"); });
      flips.forEach((e) => {
        const f = first.get(e), l = e.getBoundingClientRect();
        if (!f.width || !l.width) return;
        const dx = f.left - l.left, dy = f.top - l.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 650, easing: "cubic-bezier(.2,.7,.2,1)" });
      });
      setTimeout(() => { busy = false; coming.forEach((e) => e.classList.remove("sm-coming")); }, 800);
    }, 210);
  }
  sw.addEventListener("click", () => { auto.stop(); setMode(!simple, true); });
  sm.dataset.mode = "tech";
  const auto = autoplay(sm, async (t) => {
    for (;;) {
      await wait(simple ? 4200 : 2200, t);
      sw.classList.remove("nudge"); void sw.offsetWidth; sw.classList.add("nudge");
      await wait(350, t);
      setMode(!simple, true);
    }
  }, 0.45);
}
