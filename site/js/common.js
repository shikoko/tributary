/* What the website's parts share: finding and making elements, SVG, positions, rounded paths,
   running a demo when it's on screen, the demo team's people and avatars, and icons. */
const NS = "http://www.w3.org/2000/svg";
const motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
export let RM = motionQuery.matches;
export const $ = (s, c = document) => c.querySelector(s);
export const $$ = (s, c = document) => [...c.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const r2 = (n) => Math.round(n * 100) / 100;
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export function svg(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  if (attrs) for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
export function el(tag, cls, html, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}
/** Position in the page, ignoring transforms. */
export function at(e) {
  let x = 0, y = 0, n = e;
  while (n) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
  return { x, y, w: e.offsetWidth, h: e.offsetHeight, b: y + e.offsetHeight };
}
/** A polyline with its corners rounded like the app's graph: straight runs, quarter-circle bends. */
export function rounded(pts, R) {
  pts = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
  let d = `M${r2(pts[0][0])} ${r2(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(R, i === 1 ? l1 : l1 / 2, i === pts.length - 2 ? l2 : l2 / 2);
    const ux = (cx - px) / l1, uy = (cy - py) / l1, vx = (nx - cx) / l2, vy = (ny - cy) / l2;
    const ax = cx - ux * r, ay = cy - uy * r, bx = cx + vx * r, by = cy + vy * r, k = 0.5523 * r;
    d += `L${r2(ax)} ${r2(ay)}C${r2(ax + ux * k)} ${r2(ay + uy * k)} ${r2(bx - vx * k)} ${r2(by - vy * k)} ${r2(bx)} ${r2(by)}`;
  }
  const last = pts[pts.length - 1];
  return d + `L${r2(last[0])} ${r2(last[1])}`;
}

/** Runs `enter` when `node` comes into view and `leave` when it goes. */
export function onVisible(node, enter, leave, threshold = 0.25) {
  if (!("IntersectionObserver" in window)) { enter(); return; }
  new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? enter() : typeof leave === "function" && leave())), { threshold }).observe(node);
}
/**
 * A demo that plays by itself while it's on screen. `run(token)` is async and awaits
 * `wait(ms, token)`, which throws once the demo is off screen or stopped; it picks up
 * from where it was the next time it's seen. A visitor's own click stops it for good.
 */
export function autoplay(node, run, threshold = 0.3) {
  let token = null, stopped = false;
  const start = () => {
    if (stopped || RM || (token && token.alive)) return;
    const me = (token = { alive: true });
    run(me).catch(() => {}).finally(() => { if (token === me) token = null; });
  };
  onVisible(node, start, () => { if (token) token.alive = false; }, threshold);
  return {
    stop() { stopped = true; if (token) token.alive = false; },
    get stopped() { return stopped; },
  };
}
export const wait = (ms, t) => new Promise((res, rej) => setTimeout(() => (t.alive ? res() : rej(new Error("stop"))), ms));

export const PEOPLE = {
  MC: ["Maya Chen", "#ffad1f"], SO: ["Sam Okafor", "#1fb5ff"], PN: ["Priya Nair", "#8ce04a"], LF: ["Lena Fischer", "#ff8e3c"],
  DR: ["Diego Ramos", "#e65cff"], RB: ["Rosa Bell", "#a77bff"], TP: ["Theo Park", "#19d7b4"],
};
export const ICON = {
  check: '<svg viewBox="0 0 24 24"><path d="M20 6 9.5 16.5 4 11"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  spin: '<svg viewBox="0 0 24 24"><path d="M12 3.5a8.5 8.5 0 1 1-8.5 8.5"/></svg>',
  dot: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.8-1.2"/></svg>',
  cube: '<svg viewBox="0 0 24 24"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5Z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>',
  map: '<svg viewBox="0 0 24 24"><path d="m3.5 6.5 5.5-2.5 6 2.5 5.5-2.5v13.5L15 20l-6-2.5L3.5 20Z"/><path d="M9 4v13.5M15 6.5V20"/></svg>',
  film: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M7.5 4.5v15M16.5 4.5v15M3.5 9.5h4M3.5 14.5h4M16.5 9.5h4M16.5 14.5h4"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m20 16-5-5-8 8"/></svg>',
  music: '<svg viewBox="0 0 24 24"><path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M6.5 3.5h7l4 4v13h-11Z"/><path d="M13.5 3.5v4h4"/></svg>',
  code: '<svg viewBox="0 0 24 24"><path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5"/></svg>',
  branch: '<svg viewBox="0 0 24 24"><circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="7" r="2.2"/><path d="M6 7.2v9.6M18 9.2c0 5-12 3-12 7.6"/></svg>',
  commit: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.6"/><path d="M3 12h5.4M15.6 12H21"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/></svg>',
  rebase: '<svg viewBox="0 0 24 24"><circle cx="7" cy="19" r="2.2"/><circle cx="7" cy="5" r="2.2"/><circle cx="17" cy="5" r="2.2"/><path d="M7 7.2v9.6M17 7.2c0 4-5 5-8.4 10.4"/></svg>',
  discard: '<svg viewBox="0 0 24 24"><path d="M6.5 3.5h7l4 4v13h-11Z"/><path d="m9.5 12 5 5M14.5 12l-5 5"/></svg>',
  user: '<svg viewBox="0 0 24 24" style="width:13px;height:13px;stroke:currentColor;fill:none;stroke-width:2.4"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c1.2-4 4-5.5 7.5-5.5s6.3 1.5 7.5 5.5"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 4 2.8 19.5h18.4Z"/><path d="M12 10v4.5M12 17.2v.2"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11.5A8 8 0 0 0 6 6.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 12.5a8 8 0 0 0 14 5.2l2-2.2"/><path d="M20 20v-4.5h-4.5"/></svg>',
  merge: '<svg viewBox="0 0 24 24"><circle cx="6" cy="5.5" r="2.2"/><circle cx="6" cy="18.5" r="2.2"/><circle cx="18" cy="12" r="2.2"/><path d="M6 7.7v8.6M8 6.5c4 0 8 1.5 8 5.5"/></svg>',
};
/**
 * Initials that fit their circle: two letters at most 45% of its diameter wide, and no
 * taller than a third of it. Widths are Google Sans's at weight 700, in ems (measured once:
 * the font ships with the site), with a canvas for anything else.
 */
const INITIAL_EMS = { MC: 1.644, SO: 1.42, PN: 1.349, LF: 1.118, DR: 1.375, RB: 1.28, TP: 1.187 };
let measure = null;
function initialsSize(text, diameter) {
  let ems = INITIAL_EMS[text];
  if (!ems) {
    measure = measure || document.createElement("canvas").getContext("2d");
    measure.font = '700 100px "Google Sans Variable", system-ui, sans-serif';
    ems = measure.measureText(text).width / 100;
  }
  return Math.round(Math.min(diameter * 0.34, (diameter * 0.45) / ems) * 10) / 10;
}
/** Google Sans's capitals are 0.72em tall: half that below the centre is their baseline. */
const CAP = 0.72;
/** Initials for an SVG circle at (x, y) of radius r: the capitals centred, sized to fit. */
export function svgInitials(parent, x, y, r, text) {
  const size = initialsSize(text, r * 2);
  const t = svg("text", { x, y: r2(y + (size * CAP) / 2), class: "ini", "font-size": size }, parent);
  t.textContent = text;
  return t;
}
export const avatar = (who, d = 26) =>
  `<span class="av" style="--a:${PEOPLE[who][1]};width:${d}px;height:${d}px;font-size:${initialsSize(who, d)}px"><span class="ini">${who}</span></span>`;
// Avatars written in the page: filled in, sized to fit.
$$(".av[data-who]").forEach((a) => { a.outerHTML = avatar(a.dataset.who); });

if (motionQuery.addEventListener) motionQuery.addEventListener("change", (e) => (RM = e.matches));
