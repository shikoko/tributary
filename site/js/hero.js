/* =========================================================
   Hero: a git graph on each side of the headline. Lanes branch
   off and merge back with the app's rounded bends; the two
   trunks (main and feature/sync) meet in one commit above the
   app, and one line runs on into it. Drawn in as the page
   loads; the lanes drift a little slower than the page.
   ========================================================= */
import { RM, $, clamp, esc, svg, el, at, rounded, PEOPLE, svgInitials } from "./common.js";

export const hero = $("#hero"), hsvg = $("#hero-graph"), hlabels = $("#hero-labels"), frame = $("#frame");
// Rows of each side, one commit per row. col 2 is the lane nearest the headline.
const SIDES = [
  {
    side: -1, shift: 0,
    trunk: { color: "--l1", commits: [0, 2, 6, 8, 9, 10], merges: [2], label: "main", head: true, av: { 0: "MC" } },
    lanes: [
      { col: 1, color: "--l2", from: 2, to: 6, commits: [3, 5], av: { 3: "PN" } },
      { col: 0, color: "--l3", tip: 1, to: 9, commits: [1, 4, 7], label: "art/tavern-sign", av: { 1: "RB" } },
    ],
  },
  {
    side: 1, shift: 0.5,
    trunk: { color: "--l4", commits: [0, 1, 3, 7, 9, 10], merges: [3], label: "feature/sync", av: { 0: "SO" } },
    lanes: [
      { col: 1, color: "--l5", from: 3, to: 7, commits: [4, 6], av: { 4: "DR" } },
      { col: 0, color: "--l2", tip: 2, to: 9, commits: [2, 5, 8], label: "fix/door", av: { 2: "TP" } },
    ],
  },
];
export let HG = null;
/** The line from a commit at (x, y) down to `to`, as wide as the hero's lanes. */
export const stemPath = (x, y, to) => `M${x - 3} ${y}V${to}H${x + 3}V${y}Z`;

export function buildHero() {
  const W = hero.clientWidth, H = hero.clientHeight;
  hsvg.setAttribute("width", W); hsvg.setAttribute("height", H);
  hsvg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  hsvg.innerHTML = ""; hlabels.innerHTML = "";
  const f = at(frame), hp = at(hero);
  const mx = W / 2, fy = f.y - hp.y;
  const wide = W >= 1080;
  const yh = fy - (wide ? 54 : 46);           // where the trunks meet
  const RH = 42, G = 36, Y0 = 124, R = 14, RB = 28, V = 620; // row, lane gap, first row, bends, drawing speed
  const base = clamp(mx - 640, 36, 1e4);
  const defs = svg("defs", null, hsvg);
  const halo = svg("radialGradient", { id: "hero-halo" }, defs);
  svg("stop", { offset: "0", style: "stop-color: var(--l5); stop-opacity: .5" }, halo);
  svg("stop", { offset: "1", style: "stop-color: var(--l5); stop-opacity: 0" }, halo);

  const tails = [], clusters = [], labelBoxes = [];
  let trunkEnd = 0;
  const lanePath = (g, d, color, delay, dur, ease) => {
    const p = svg("path", { d, class: "lane draw glow" + (ease ? " ease" : ""), pathLength: 1 }, g);
    p.style.stroke = `var(${color})`; p.style.color = `var(${color})`;
    p.style.setProperty("--dl", delay.toFixed(2) + "s"); p.style.setProperty("--dur", dur.toFixed(2) + "s");
    return p;
  };
  const commitDot = (g, x, y, color, who, merge) => {
    const d = (0.25 + (y - Y0) / V).toFixed(2) + "s";
    const n = svg("g", { class: "pop" + (who ? " av" : "") }, g);
    n.style.setProperty("--dl", d);
    if (who) {
      svg("circle", { cx: x, cy: y, r: 16, fill: "var(--page)" }, n);
      const c = svg("circle", { cx: x, cy: y, r: 13, fill: PEOPLE[who][1] }, n);
      c.style.stroke = `var(${color})`; c.style.strokeWidth = 2.5;
      svgInitials(n, x, y, 13, who);
    } else if (merge) {
      const c = svg("circle", { cx: x, cy: y, r: 7, class: "ring" }, n); c.style.stroke = `var(${color})`;
    } else {
      const c = svg("circle", { cx: x, cy: y, r: 6.5, class: "c" }, n); c.style.fill = `var(${color})`;
    }
    return d;
  };
  const addLabel = (x, y, color, text, head, side, delay) => {
    const l = el("span", "hl-label" + (head ? " head" : "") + (side > 0 ? " r" : ""), (head ? '<svg viewBox="0 0 24 24"><path d="M20 6 9.5 16.5 4 11"/></svg>' : "") + esc(text));
    l.style.setProperty("--c", `var(${color})`);
    l.style.left = x + "px"; l.style.top = y + "px";
    l.style.setProperty("--dl", delay);
    return l;
  };

  if (wide) {
    SIDES.forEach((S) => {
      const X = (c) => (S.side < 0 ? base + c * G : W - base - c * G);
      const Y = (r) => Y0 + (r + S.shift) * RH;
      const g = svg("g", { class: "cluster" }, hsvg);
      const lanesG = svg("g", null, g), connG = svg("g", null, g), dotsG = svg("g", null, g);
      const labels = el("div", "hl-side", null, hlabels);
      labels.style.position = "absolute"; labels.style.inset = "0";
      const xt = X(2), T = S.trunk;
      const yEnd = Y(10) + RH * 0.6;
      // Branches first, so the trunk is drawn over their joins.
      S.lanes.forEach((L) => {
        const xc = X(L.col);
        let pts, y0;
        if (L.from != null) { y0 = Y(L.from); pts = [[xt, y0], [xc, y0], [xc, Y(L.to)], [xt, Y(L.to)]]; }
        else { y0 = Y(L.tip); pts = [[xc, y0], [xc, Y(L.to)], [xt, Y(L.to)]]; }
        const len = Math.abs(Y(L.to) - y0) + Math.abs(xt - xc) * (L.from != null ? 2 : 1);
        lanePath(lanesG, rounded(pts, R), L.color, 0.25 + (y0 - Y0) / V, len / V);
        L.commits.forEach((r) => commitDot(dotsG, xc, Y(r), L.color, L.av && L.av[r], false));
        if (L.label) {
          const gx = xt + S.side * -26;
          const conn = svg("path", { d: `M${xc} ${Y(L.tip)}H${gx}`, class: "lane draw", pathLength: 1 }, connG);
          conn.style.stroke = `var(${L.color})`; conn.style.strokeWidth = 1.5; conn.style.opacity = 0.55;
          const dl = 0.35 + (Y(L.tip) - Y0) / V;
          conn.style.setProperty("--dl", dl.toFixed(2) + "s"); conn.style.setProperty("--dur", ".3s");
          labels.appendChild(addLabel(gx, Y(L.tip), L.color, L.label, false, S.side, (dl + 0.2).toFixed(2) + "s"));
        }
      });
      lanePath(lanesG, `M${xt} ${Y(0)}V${yEnd}`, T.color, 0.25, (yEnd - Y(0)) / V);
      T.commits.forEach((r) => commitDot(dotsG, xt, Y(r), T.color, T.av && T.av[r], T.merges.includes(r)));
      if (T.label) {
        const gx = xt + S.side * -26;
        const conn = svg("path", { d: `M${xt} ${Y(0)}H${gx}`, class: "lane draw", pathLength: 1 }, connG);
        conn.style.stroke = `var(${T.color})`; conn.style.strokeWidth = 1.5; conn.style.opacity = 0.55;
        conn.style.setProperty("--dl", ".35s"); conn.style.setProperty("--dur", ".25s");
        labels.appendChild(addLabel(gx, Y(0), T.color, T.label, T.head, S.side, ".5s"));
      }
      trunkEnd = Math.max(trunkEnd, 0.25 + (yEnd - Y(0)) / V);
      // The tail: on from the cluster, round the corner and in to the commit they share.
      const tail = lanePath(hsvg, "", T.color, 0, 0.9, true);
      hsvg.insertBefore(tail, hsvg.firstChild.nextSibling);
      tails.push({ p: tail, x: xt, yEnd, side: S.side });
      clusters.push({ g, labels });
      labelBoxes.push(labels);
    });
  } else {
    // Narrow screens: one lane from each edge, meeting in the commit.
    [[-1, "--l1", "MC"], [1, "--l4", "SO"]].forEach(([side, color, who]) => {
      const x0 = side < 0 ? -12 : W + 12;
      const tail = lanePath(hsvg, `M${x0} ${yh}H${mx}`, color, 0.2, 0.9, true);
      const xs = [0.14, 0.32].map((k) => (side < 0 ? W * k : W * (1 - k)));
      commitDot(hsvg, xs[0], yh, color, null, false);
      const g = svg("g", { class: "pop av" }, hsvg); g.style.setProperty("--dl", ".6s");
      svg("circle", { cx: xs[1], cy: yh, r: 16, fill: "var(--page)" }, g);
      const c = svg("circle", { cx: xs[1], cy: yh, r: 13, fill: PEOPLE[who][1] }, g);
      c.style.stroke = `var(${color})`; c.style.strokeWidth = 2.5;
      svgInitials(g, xs[1], yh, 13, who);
      tail.style.setProperty("--dl", ".15s");
    });
    trunkEnd = 0.2;
  }
  tails.forEach((t) => t.p.style.setProperty("--dl", trunkEnd.toFixed(2) + "s"));
  const mergeAt = trunkEnd + 0.85;
  // The commit they meet in, and the line on into the app.
  const stem = svg("path", { class: "stem", d: stemPath(mx, yh, fy + 2) }, hsvg);
  stem.style.setProperty("--dl", (mergeAt + 0.15).toFixed(2) + "s");
  const m = svg("g", { class: "pop" }, hsvg);
  svg("circle", { cx: mx, cy: yh, r: 40, class: "halo" }, m);
  m.style.setProperty("--dl", mergeAt.toFixed(2) + "s");
  svg("circle", { cx: mx, cy: yh, r: 17, class: "merge-c" }, m);
  svg("circle", { cx: mx, cy: yh, r: 6.5, class: "merge-d" }, m);

  HG = { W, mx, yh, fy, RB, tails, clusters, room: wide ? yh - RB - Math.max(...tails.map((t) => t.yEnd)) - 12 : 0 };
  updateHero();
}

export function updateHero() {
  if (!HG) return;
  const y = Math.max(0, scrollY);
  const s = RM ? 0 : Math.min(y * 0.2, HG.room);
  HG.clusters.forEach((c) => {
    c.g.setAttribute("transform", `translate(0 ${s.toFixed(1)})`);
    c.labels.style.transform = `translateY(${s.toFixed(1)}px)`;
  });
  HG.tails.forEach((t) => t.p.setAttribute("d", rounded([[t.x, t.yEnd + s], [t.x, HG.yh], [HG.mx, HG.yh]], HG.RB)));
  const e = RM ? 1 : 1 - Math.pow(1 - clamp(y / (innerHeight * 0.85), 0, 1), 2);
  frame.style.setProperty("--tilt", (20 * (1 - e)).toFixed(2) + "deg");
  frame.style.setProperty("--sc", (0.94 + 0.06 * e).toFixed(3));
}
