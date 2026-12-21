/* =========================================================
   The journey: as you scroll past the hero's commit, two
   branches spawn from it and lead down the page's sides. Each
   feature is a commit in its colour, on a loop that splits off
   and joins again; at the end they meet in a commit over the
   download section, whose line runs on into the app's icon.
   Drawn by scrolling; complete without motion.
   ========================================================= */
import { RM, $, clamp, r2, svg, at } from "./common.js";
import { frame, HG, stemPath } from "./hero.js";

export const jsvg = $("#journey"), dlMark = $("#dl-mark");
/** Where the download mark's commit is, in its own pixels (index.html draws the same, for no script). */
const MARK = { cx: 100, cy: 36 };
const JOURNEY = ["new", "graph", "theming", "undo", "art", "big-files", "reviews", "hosts", "forks", "commands", "identities", "search", "simple", "languages"];
let JY = null;
/** A polyline with each corner rounded by its own radius (radii[i] for pts[i + 1]). */
function roundedEach(pts, radii) {
  let d = `M${r2(pts[0][0])} ${r2(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy);
    if (!l1 || !l2) continue;
    const r = Math.min(radii[i - 1], i === 1 ? l1 : l1 / 2, i === pts.length - 2 ? l2 : l2 / 2);
    const ux = (cx - px) / l1, uy = (cy - py) / l1, vx = (nx - cx) / l2, vy = (ny - cy) / l2;
    const ax = cx - ux * r, ay = cy - uy * r, bx = cx + vx * r, by = cy + vy * r, k = 0.5523 * r;
    d += `L${r2(ax)} ${r2(ay)}C${r2(ax + ux * k)} ${r2(ay + uy * k)} ${r2(bx - vx * k)} ${r2(by - vy * k)} ${r2(bx)} ${r2(by)}`;
  }
  const last = pts[pts.length - 1];
  return d + `L${r2(last[0])} ${r2(last[1])}`;
}
// How far the pen must have come for each point of a lane to be drawn: its depth on the
// page, plus a little for each step across, so a run across is drawn by scrolling too.
const ACROSS = 0.12, STEP = 5;
function sampled(p, startKey, ox = 0, oy = 0) {
  const len = p.getTotalLength(), n = Math.max(1, Math.ceil(len / STEP));
  const keys = new Float32Array(n + 1), xs = new Float32Array(n + 1), ys = new Float32Array(n + 1);
  let prev = p.getPointAtLength(0), k = startKey == null ? prev.y + oy : startKey;
  keys[0] = k; xs[0] = prev.x + ox; ys[0] = prev.y + oy;
  for (let i = 1; i <= n; i++) {
    const pt = p.getPointAtLength(Math.min(len, i * STEP));
    k += Math.abs(pt.y - prev.y) + ACROSS * Math.abs(pt.x - prev.x);
    keys[i] = k; xs[i] = pt.x + ox; ys[i] = pt.y + oy; prev = pt;
  }
  p.style.strokeDasharray = `${len + 2} ${len + 2}`;
  p.style.strokeDashoffset = len + 2;
  return { p, len, n, keys, xs, ys, shown: -1 };
}
function keyNear(t, x, y) {
  let best = 0, bd = Infinity;
  for (let i = 0; i <= t.n; i++) { const dd = Math.abs(t.xs[i] - x) + Math.abs(t.ys[i] - y); if (dd < bd) { bd = dd; best = i; } }
  return t.keys[best];
}
function revealTrack(t, pen) {
  let lo = -1, hi = t.n;
  if (pen >= t.keys[t.n]) lo = t.n;
  else { while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t.keys[m] <= pen) lo = m; else hi = m; } }
  if (lo === t.shown) return;
  t.shown = lo;
  const len = lo < 0 ? 0 : lo === t.n ? t.len + 2 : lo * STEP;
  t.p.style.strokeDashoffset = t.len + 2 - len;
}

export function buildJourney() {
  if (!jsvg || !HG) return;
  const main = $("main");
  const W = main.clientWidth, H = main.offsetHeight;
  jsvg.setAttribute("width", W); jsvg.setAttribute("height", H); jsvg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  jsvg.innerHTML = "";
  const top = at(main).y;
  const Y = (e) => at(e).y - top;
  // The content's left edge, and the hero's window, which the lanes must pass outside.
  const first = $("#graph");
  const contentLeft = Math.min(at(first).x + parseFloat(getComputedStyle(first).paddingLeft), at(frame).x - 6);
  const mode = contentLeft >= 112 ? "full" : contentLeft >= 44 ? "pair" : "single";
  const side = (s) => (s < 0 ? (x) => x : (x) => W - x);
  const trunkX = mode === "full" ? contentLeft - 92 : Math.max(7, Math.round(contentLeft / 2));
  const loopX = trunkX + 30;
  const lanesG = svg("g", null, jsvg), loopsG = svg("g", null, jsvg), nodesG = svg("g", null, jsvg);
  const { mx, yh, fy } = HG;
  const spawn = yh + Math.round((fy - yh) / 2);
  // The mark's commit, in the page: the two branches come in to it from each side, as the
  // hero's trunks do theirs.
  const mk = at(dlMark), mkX = mk.x - at(main).x, mkY = mk.y - top;
  const cX = mkX + MARK.cx, cY = mkY + MARK.cy;
  const trunks = [];
  const sides = mode === "single" ? [-1] : [-1, 1];
  sides.forEach((s) => {
    const X = side(s), x = X(trunkX), color = s < 0 ? "var(--l1)" : "var(--l5)";
    const d = roundedEach([[mx, yh], [mx, spawn], [x, spawn], [x, cY], [cX, cY]], [Math.min(16, spawn - yh - 2), 26, 26]);
    const p = svg("path", { d, class: "jl trunk" }, lanesG);
    p.style.stroke = color;
    trunks.push({ s, x, X, color, t: null, p });
  });
  trunks.forEach((tr) => (tr.t = sampled(tr.p, yh)));
  // A commit by each feature's heading, in its colour: on a loop beside the trunk on the
  // heading's side, or on the trunk itself when there's no room for one.
  const nodes = [], loops = [];
  JOURNEY.forEach((id) => {
    const sec = document.getElementById(id);
    if (!sec) return;
    const head = $(".kicker", sec) || $("h2", sec);
    const hb = at(head);
    const ny = Y(head) + hb.h / 2;
    const color = getComputedStyle(sec).getPropertyValue("--c").trim() || "var(--l1)";
    const headSide = hb.x + hb.w / 2 - at(main).x < W / 2 ? -1 : 1;
    const tr = trunks.find((t) => t.s === headSide) || trunks[0];
    let nx = tr.x, owner = tr.t;
    if (mode === "full") {
      const lx = tr.X(loopX), ys = ny - 70, ye = ny + 128;
      const p = svg("path", { d: roundedEach([[tr.x, ys], [lx, ys], [lx, ye], [tr.x, ye]], [13, 13]), class: "jl loop" }, loopsG);
      p.style.stroke = color;
      const t = sampled(p, keyNear(tr.t, tr.x, ys));
      loops.push(t);
      nx = lx; owner = t;
    }
    const g = svg("g", { class: "jn" }, nodesG);
    const small = nx < 24 || nx > W - 24;
    const halo = svg("circle", { cx: nx, cy: ny, r: small ? 9 : 13, class: "halo" }, g); halo.style.stroke = color;
    const c = svg("circle", { cx: nx, cy: ny, r: small ? 5.5 : 7.5, class: "ring" }, g); c.style.fill = color;
    nodes.push({ g, key: keyNear(owner, nx, ny) });
  });
  // The hero's commit and its line, again, over the lanes leaving it.
  const copy = svg("g", { class: "copy" }, jsvg);
  svg("path", { class: "stem", d: stemPath(mx, yh, fy + 2) }, copy);
  svg("circle", { cx: mx, cy: yh, r: 17, class: "mc" }, copy);
  svg("circle", { cx: mx, cy: yh, r: 6.5, class: "md" }, copy);
  dlMark.classList.add("journey-on");
  const done = Math.max(...trunks.map((tr) => keyNear(tr.t, cX, cY)));
  JY = { trunks, loops, nodes, copy, done, yh };
  updateJourney();
}

export function updateJourney() {
  if (!JY) return;
  const docH = document.documentElement.scrollHeight;
  const atEnd = scrollY + innerHeight >= docH - 4;
  // The pen runs a little ahead of the middle of the screen, further ahead as the page goes on.
  const progress = clamp(scrollY / Math.max(1, docH - innerHeight), 0, 1);
  const pen = RM || atEnd ? Infinity : scrollY + innerHeight * (0.7 + 0.22 * progress) - at($("main")).y;
  JY.trunks.forEach((tr) => revealTrack(tr.t, pen));
  JY.loops.forEach((t) => revealTrack(t, pen));
  JY.nodes.forEach((nd) => nd.g.classList.toggle("on", pen >= nd.key));
  JY.copy.classList.toggle("on", pen >= JY.yh + 2);
  dlMark.classList.toggle("done", pen >= JY.done - 2);
}
