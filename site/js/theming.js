/* =========================================================
   1b. Make it yours: the app's appearance settings
       (src/lib/appearance.ts) restyling a live commit list.
   ========================================================= */
import { RM, $, $$, clamp, r2, esc, svg, el, autoplay, wait, PEOPLE } from "./common.js";

const LANE_PALETTES = {
  vivid: {
    dark: ["#1fb5ff", "#ff4f9a", "#8ce04a", "#ffad1f", "#a77bff", "#19d7b4", "#ff6a45", "#ffe24a", "#4d7cff", "#e65cff", "#36e07c", "#ff8e3c"],
    light: ["#0a8bd1", "#d72e79", "#4b931b", "#cf8300", "#7a4fe3", "#0b9a81", "#dc4b26", "#a88b00", "#2f5ee3", "#b33ccc", "#17984f", "#d4661a"],
  },
  soft: {
    dark: ["#7cc4e8", "#e895b8", "#a9cf88", "#e3bd78", "#b9a3e8", "#7fd1c0", "#e8a08a", "#ddd08a", "#8fa5e8", "#d49ae3", "#86d4a4", "#e8b088"],
    light: ["#4a8fb5", "#b5628a", "#6a934b", "#a7833d", "#7c68b3", "#4a978a", "#b36b56", "#958737", "#5770b3", "#9760a8", "#4a996b", "#b37d4c"],
  },
  safe: {
    dark: ["#56b4e9", "#e69f00", "#19b38a", "#f0e442", "#cc79a7", "#e8702a", "#3d93dc", "#a0a8b8"],
    light: ["#2a8cc6", "#c28600", "#009e73", "#9c8f00", "#b0588a", "#d55e00", "#0072b2", "#677083"],
  },
};
const PALETTE_NAMES = { vivid: "Vivid", soft: "Soft", safe: "Colour-blind safe" };
const ACCENTS = [
  { name: "Azure", color: "#1fb5ff", end: "#4d7cff" }, { name: "Blue", color: "#4d7cff", end: "#8a5cff" },
  { name: "Violet", color: "#a77bff", end: "#e65cff" }, { name: "Pink", color: "#ff4f9a", end: "#ff6a45" },
  { name: "Coral", color: "#ff6a45", end: "#ff9a2e" }, { name: "Amber", color: "#ffad1f", end: "#ff7a2e" },
  { name: "Green", color: "#2fd07a", end: "#14b8a6" }, { name: "Teal", color: "#19c9b4", end: "#1f9bff" },
  { name: "Graphite", color: "#8e97a8", end: "#6c7486" },
];
const CURVES = { mixed: "Mixed", round: "Round", smooth: "Smooth", tight: "Tight", sweep: "Sweep" };
const CI_DOTS = { beside: "Beside", ringed: "Ringed", halo: "Halo", filled: "Filled" };
const CHECK_COLOURS = { dark: { pending: "#ffad1f", success: "#36e07c", failure: "#ff5c6c" }, light: { pending: "#d68000", success: "#189e52", failure: "#d63040" } };
const MOCK_BG = { dark: [26, 29, 36], light: [245, 246, 248] };

// Colour arithmetic, as appearance.ts does it.
const hex2rgb = (h) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const rgb2hex = (c) => "#" + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
const mixRgb = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lum = (c) => { const ch = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]); };
const contrastOf = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function readable(c, bg, toward, min = 4.5) { let r = c; for (let i = 0; i < 30 && contrastOf(r, bg) < min; i++) r = mixRgb(r, toward, 0.08); return r; }
const textOn = (h) => (contrastOf(hex2rgb(h), [13, 15, 19]) > contrastOf(hex2rgb(h), [255, 255, 255]) ? "#0d0f13" : "#ffffff");
function accentRoles(acc, theme) {
  const c = hex2rgb(acc.color), e = hex2rgb(acc.end), W = [255, 255, 255], B = [0, 0, 0];
  const bg = MOCK_BG[theme], toward = theme === "dark" ? W : B;
  const text = theme === "dark" ? mixRgb(c, W, 0.45) : mixRgb(c, B, 0.4);
  return {
    "--m-accent": acc.color,
    "--m-accent-text": rgb2hex(readable(text, bg, toward)),
    "--m-accent-fill": rgb2hex(readable(c, W, B, 5.2)),
    "--m-accent-fill-2": rgb2hex(readable(e, W, B, 5.2)),
    "--m-on-accent": "#ffffff",
  };
}

/** How a line turns from one lane to another, as graphPainter.ts's turn(), as SVG path data. */
function turnD(start, at, end, radius, style) {
  const toward = (from, to, dist) => { const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1; return [to[0] + ((from[0] - to[0]) / l) * dist, to[1] + ((from[1] - to[1]) / l) * dist]; };
  const first = Math.hypot(start[0] - at[0], start[1] - at[1]), second = Math.hypot(end[0] - at[0], end[1] - at[1]);
  let legs, pull;
  if (style === "round" || style === "tight") { const r = Math.min(style === "tight" ? Math.min(radius, 7) : radius, first, second); legs = [r, r]; pull = 0.5523; }
  else if (style === "sweep") { legs = [first, second]; pull = 0.5523; }
  else { legs = [Math.min(first, radius + 1), Math.min(second, radius + 1)]; pull = 0.8; }
  const a = toward(start, at, legs[0]), b = toward(end, at, legs[1]);
  const P = (p) => `${r2(p[0])} ${r2(p[1])}`;
  return `M${P(start)}L${P(a)}C${P([a[0] + (at[0] - a[0]) * pull, a[1] + (at[1] - a[1]) * pull])} ${P([b[0] + (at[0] - b[0]) * pull, b[1] + (at[1] - b[1]) * pull])} ${P(b)}L${P(end)}`;
}
const bendFor = (curves, from, to) => (curves === "mixed" ? (Math.abs(to - from) === 1 ? "smooth" : "round") : curves);

// A small CI mark on a dot, as Settings' "Checks on dots" draws it.
function ciMark(g, x, y, r, lane, ci, state, look, bg) {
  const col = CHECK_COLOURS[look][state];
  const add = (attrs, style) => { const c = svg("circle", attrs, g); Object.assign(c.style, style || {}); if (state === "pending" && !RM) c.classList.add("tm-ci-run"); return c; };
  if (ci === "beside") {
    // As the app: half outside the node's lower right, cut out of it by a ring of the
    // row's colour.
    svg("circle", { cx: x, cy: y, r }, g).style.fill = lane;
    const d = Math.round(((r + 1.7) / Math.SQRT2) * 2) / 2;
    svg("circle", { cx: x + d, cy: y + d, r: 5 }, g).style.fill = bg;
    add({ cx: x + d, cy: y + d, r: 3.5 }, { fill: col });
  } else if (ci === "ringed") {
    svg("circle", { cx: x, cy: y, r: r + 2.2 }, g).style.fill = bg;
    add({ cx: x, cy: y, r: r }, { fill: col, stroke: lane, strokeWidth: 2 });
  } else if (ci === "halo") {
    svg("circle", { cx: x, cy: y, r: r + 3.2 }, g).style.fill = bg;
    add({ cx: x, cy: y, r: r + 2.1 }, { fill: "none", stroke: col, strokeWidth: 2 });
    svg("circle", { cx: x, cy: y, r: r - 0.6 }, g).style.fill = lane;
  } else {
    svg("circle", { cx: x, cy: y, r: r + 1.6 }, g).style.fill = bg;
    add({ cx: x, cy: y, r: r + 0.6 }, { fill: col });
  }
}

export function initTheming() {
  const card = $("#tm"), opts = $("#tm-opts"), app = $("#tm-app");
  const st = { lanes: "vivid", curves: "mixed", ci: "ringed", accent: 0, theme: "dark" };
  // The commit list: [lane, branch's palette colour, author or null for a merge, message, parents (rows), ci, date].
  const ROWS = [
    { col: 3, c: 3, a: "TP", m: "Oil the door hinge", p: [6], ci: "success", d: "now", label: "fix/door" },
    { col: 0, c: 0, m: "Merge pull request #24 from feature/sync", p: [2, 3], ci: "pending", d: "4 min", label: "main", head: true },
    { col: 0, c: 0, a: "MC", m: "Add a theme picker", p: [4], ci: "success", d: "1 hr" },
    { col: 2, c: 2, a: "DR", m: "Document the sync protocol", p: [10], ci: "failure", d: "2 hr", label: "feature/sync" },
    { col: 0, c: 0, m: "Merge pull request #23 from art/tavern-sign", p: [7, 5], ci: "success", d: "3 hr" },
    { col: 1, c: 1, a: "RB", m: "Sign: paint a mug of ale", p: [8], d: "5 hr" },
    { col: 3, c: 3, a: "TP", m: "Make the door creak", p: [17], ci: "pending", d: "1 day" },
    { col: 0, c: 0, a: "LF", m: "Fix the note counter", p: [9], ci: "success", d: "1 day", tag: "v0.3.0" },
    { col: 1, c: 1, a: "RB", m: "Paint the tavern sign", p: [9], d: "2 days" },
    { col: 0, c: 0, a: "PN", m: "Speed up opening notebooks", p: [12], ci: "success", d: "2 days" },
    { col: 2, c: 2, a: "SO", m: "Resolve conflicting edits", p: [11], ci: "success", d: "3 days" },
    { col: 2, c: 2, a: "SO", m: "Start the sync protocol", p: [12], d: "4 days" },
    { col: 0, c: 0, a: "LF", m: "Add a sidebar for notebooks", p: [13], d: "5 days" },
    { col: 0, c: 0, m: "Merge pull request #12 from docs/guide", p: [15, 14], ci: "success", d: "6 days", tag: "v0.2.0" },
    { col: 1, c: 4, a: "PN", m: "Write the first guide", p: [16], d: "6 days" },
    { col: 0, c: 0, a: "LF", m: "Add notebooks", p: [16], d: "7 days" },
    { col: 0, c: 0, a: "MC", m: "Choose the editor kit", p: [17], d: "8 days" },
    { col: 0, c: 0, a: "SO", m: "Sketch the app", p: [19], d: "9 days" },
    { col: 1, c: 5, a: "DR", m: "Try a canvas graph", p: [20], ci: "failure", d: "9 days" },
    { col: 0, c: 0, a: "MC", m: "Pick a name", p: [20], d: "10 days" },
    { col: 0, c: 0, a: "MC", m: "Initial commit", p: [], d: "11 days" },
  ];
  const SEL = 1;
  const icon = {
    branch: '<svg viewBox="0 0 24 24"><circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="7" r="2.2"/><path d="M6 7.2v9.6M18 9.2c0 5-12 3-12 7.6"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>',
    fetch: '<svg viewBox="0 0 24 24"><path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8.5a4 4 0 0 1-1 9.5"/><path d="M12 11v8m-3-3 3 3 3-3"/></svg>',
    pull: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/></svg>',
    push: '<svg viewBox="0 0 24 24"><path d="M12 20V9M7.5 13.5 12 9l4.5 4.5M5 4.5h14"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.3A8.5 8.5 0 1 1 9.7 3.5a6.8 6.8 0 0 0 10.8 10.8Z"/></svg>',
  };

  // ---- The settings ----
  function row(title, text, inner) {
    const r = el("div", "tm-row", `<h4>${title}</h4><p>${text}</p>`, opts);
    r.appendChild(inner);
    return r;
  }
  const lanesBox = el("div", "tm-choices");
  lanesBox.setAttribute("role", "radiogroup"); lanesBox.setAttribute("aria-label", "Graph colours");
  Object.keys(PALETTE_NAMES).forEach((k) => {
    const b = el("button", "tm-opt", `<span class="tm-sw"></span>${PALETTE_NAMES[k]}`, lanesBox);
    b.type = "button"; b.dataset.v = k; b.setAttribute("role", "radio");
  });
  row("Graph colours", "The branches' lines and labels in the commit list.", lanesBox);
  const curvesBox = el("div", "tm-choices");
  curvesBox.setAttribute("role", "radiogroup"); curvesBox.setAttribute("aria-label", "Graph line bends");
  Object.keys(CURVES).forEach((k) => {
    const b = el("button", "tm-opt", `<svg width="40" height="30" viewBox="0 0 40 30" aria-hidden="true"></svg>${CURVES[k]}`, curvesBox);
    b.type = "button"; b.dataset.v = k; b.setAttribute("role", "radio");
  });
  row("Graph line bends", "How lines turn from one lane to another. Mixed turns smoothly to the next lane and round further.", curvesBox);
  const ciBox = el("div", "tm-choices");
  ciBox.setAttribute("role", "radiogroup"); ciBox.setAttribute("aria-label", "Checks on dots");
  Object.keys(CI_DOTS).forEach((k) => {
    const b = el("button", "tm-opt", `<svg width="40" height="30" viewBox="0 0 40 30" aria-hidden="true"></svg>${CI_DOTS[k]}`, ciBox);
    b.type = "button"; b.dataset.v = k; b.setAttribute("role", "radio");
  });
  row("Checks on dots", "How a dot shows its commit's checks: passed, failed or still running.", ciBox);
  const accBox = el("div", "tm-accs");
  accBox.setAttribute("role", "radiogroup"); accBox.setAttribute("aria-label", "Accent colour");
  ACCENTS.forEach((a, i) => {
    const b = el("button", "tm-acc", null, accBox);
    b.type = "button"; b.dataset.v = i; b.title = a.name; b.setAttribute("aria-label", a.name); b.setAttribute("role", "radio");
    b.style.setProperty("--a", a.color); b.style.setProperty("--b", a.end);
  });
  row("Accent colour", "Buttons, links and what's selected.", accBox);
  const themeBox = el("div", "seg tm-seg");
  themeBox.setAttribute("role", "radiogroup"); themeBox.setAttribute("aria-label", "Light or dark");
  [["dark", "Dark", icon.moon], ["light", "Light", icon.sun]].forEach(([v, name, ic]) => {
    const b = el("button", null, `${ic}${name}`, themeBox);
    b.type = "button"; b.dataset.v = v; b.setAttribute("role", "radio");
  });
  row("Theme", "The app in light or dark. This page stays dark.", themeBox);

  function drawIcons() {
    const pal = LANE_PALETTES[st.lanes][st.theme];
    $$(".tm-sw", lanesBox).forEach((sw, i) => {
      const k = Object.keys(PALETTE_NAMES)[i];
      sw.innerHTML = LANE_PALETTES[k][st.theme].slice(0, 7).map((c) => `<i style="background:${c}"></i>`).join("");
    });
    $$("button", curvesBox).forEach((b) => {
      const s = $("svg", b); s.innerHTML = "";
      [[2, pal[2]], [1, pal[1]]].forEach(([n, c]) => {
        const p = svg("path", { d: turnD([8, 8], [8 + n * 12, 8], [8 + n * 12, 28], 9, bendFor(b.dataset.v, 0, n)), fill: "none", "stroke-width": 2.4, "stroke-linecap": "round" }, s);
        p.style.stroke = c;
      });
      svg("path", { d: "M8 2V28", "stroke-width": 2.4, "stroke-linecap": "round" }, s).style.stroke = pal[0];
      svg("circle", { cx: 8, cy: 8, r: 3.6 }, s).style.fill = pal[0];
    });
    $$("button", ciBox).forEach((b) => {
      const s = $("svg", b); s.innerHTML = "";
      svg("path", { d: turnD([14, 13], [26, 13], [26, 28], 8, "smooth"), fill: "none", "stroke-width": 2.4, "stroke-linecap": "round" }, s).style.stroke = pal[1];
      svg("path", { d: "M14 2V28", "stroke-width": 2.4, "stroke-linecap": "round" }, s).style.stroke = pal[0];
      ciMark(s, 14, 13, 4.6, pal[0], b.dataset.v, "success", "dark", "var(--opt-bg)");
    });
  }
  function sync() {
    const acc = ACCENTS[st.accent];
    card.style.setProperty("--tm-accent", acc.color);
    const mark = (box, v, sel = "button") => $$(sel, box).forEach((b) => { const on = b.dataset.v === String(v); b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
    mark(lanesBox, st.lanes); mark(curvesBox, st.curves); mark(ciBox, st.ci); mark(accBox, st.accent); mark(themeBox, st.theme);
    drawIcons();
    drawApp();
  }

  // ---- The commit list it restyles ----
  function drawApp() {
    const look = st.theme;
    const pal = LANE_PALETTES[st.lanes][look];
    app.dataset.theme = look;
    Object.entries(accentRoles(ACCENTS[st.accent], look)).forEach(([k, v]) => app.style.setProperty(k, v));
    const bg = look === "dark" ? "#14161b" : "#ffffff", selBg = look === "dark" ? "#252b38" : "#e1e6ef";
    app.innerHTML = `<div class="tm-tools"><span class="tm-chip">${icon.branch}main</span><span class="tm-search">${icon.search}<span>Search 31 commits</span></span><span class="tm-tb">${icon.fetch}Fetch</span><span class="tm-tb">${icon.pull}Pull</span><span class="tm-push">${icon.push}Push<b>1</b></span></div>
        <div class="tm-head"><span>Branch / tag</span><span>Graph</span><span style="padding-left:8px">Message</span><span>Date</span></div><div class="tm-list"></div>`;
    const list = $(".tm-list", app);
    ROWS.forEach((r, i) => {
      const lc = pal[r.c % pal.length];
      const pills = [];
      if (r.label) pills.push(`<span class="tm-pill${r.head ? " head" : ""}" style="--lc:${lc};--on:${textOn(lc)}"><span class="t">${r.head ? "✓ " : ""}${r.label}</span></span>`);
      if (r.tag) pills.push(`<span class="tm-pill tag"><span class="t">${r.tag}</span></span>`);
      el("div", "tm-row-c" + (i === SEL ? " sel" : "") + (r.a ? "" : " merge"),
        `<span class="l">${pills.join("")}</span><span class="g"></span><span class="m">${esc(r.m).replace(/#(\d+)/, '<span class="pr">#$1</span>')}</span><span class="d">${r.d}</span>`, list);
    });
    const g0 = $(".tm-row-c .g", list);
    const gx = g0 ? g0.offsetLeft : 124;
    const RH = 28, LW = 18, corner = Math.min(RH / 2, LW) - 1;
    const X = (col) => gx + 10 + col * LW, Yr = (i) => i * RH + RH / 2;
    const H = ROWS.length * RH, Wd = gx + 10 + 4 * LW + 10;
    const s = svg("svg", { class: "tm-svg", width: Wd, height: H, viewBox: `0 0 ${Wd} ${H}` }, list);
    const edges = svg("g", null, s), nodes = svg("g", null, s);
    const line = (d, c) => { const p = svg("path", { d, class: "e" }, edges); p.style.stroke = c; };
    ROWS.forEach((r, i) => {
      r.p.forEach((pi, k) => {
        const pr = ROWS[pi];
        if (k === 0) {
          if (pr.col === r.col) line(`M${X(r.col)} ${Yr(i)}V${Yr(pi)}`, pal[r.c % pal.length]);
          else {
            // Down to the parent's row, then across into it.
            const top = Yr(pi) - RH / 2;
            line(`M${X(r.col)} ${Yr(i)}V${top}` + turnD([X(r.col), top], [X(r.col), Yr(pi)], [X(pr.col), Yr(pi)], corner, bendFor(st.curves, r.col, pr.col)).replace(/^M[^L]*/, ""), pal[r.c % pal.length]);
          }
        } else {
          // Across from the merge, then down to the merged branch.
          const bottom = Yr(i) + RH / 2;
          line(turnD([X(r.col), Yr(i)], [X(pr.col), Yr(i)], [X(pr.col), bottom], corner, bendFor(st.curves, r.col, pr.col)) + `V${Yr(pi)}`, pal[pr.c % pal.length]);
        }
      });
      if (r.label || r.tag) {
        const ln = svg("path", { d: `M${gx - 6} ${Yr(i)}H${X(r.col) - 10}`, class: "e" }, edges);
        ln.style.stroke = r.tag && !r.label ? (look === "dark" ? "#353b48" : "#c8cdd6") : pal[r.c % pal.length];
        ln.style.strokeWidth = 1; ln.style.opacity = 0.6;
      }
    });
    ROWS.forEach((r, i) => {
      const lc = pal[r.c % pal.length], x = X(r.col), y = Yr(i);
      const g = svg("g", null, nodes);
      const ringBg = i === SEL ? selBg : bg;
      // The graph as dots (Settings: "Commits on the graph"): a merge a small one; each
      // shows its checks as "Checks on dots" says.
      const rad = r.p.length > 1 ? 4.4 : 5.8;
      if (r.ci) ciMark(g, x, y, rad, lc, st.ci, r.ci, look, ringBg);
      else { svg("circle", { cx: x, cy: y, r: rad + 1.8 }, g).style.fill = ringBg; svg("circle", { cx: x, cy: y, r: rad }, g).style.fill = lc; }
      svg("title", null, g).textContent = r.a ? `${PEOPLE[r.a][0]}: ${r.m}` : r.m;
    });
  }

  const pick = (box, key, parse = (v) => v) => box.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    auto.stop();
    st[key] = parse(b.dataset.v);
    sync();
  });
  pick(lanesBox, "lanes"); pick(curvesBox, "curves"); pick(ciBox, "ci"); pick(accBox, "accent", Number); pick(themeBox, "theme");
  sync();
  let lastW = app.clientWidth;
  addEventListener("resize", () => { if (app.clientWidth !== lastW) { lastW = app.clientWidth; drawApp(); } });
  // On screen, it tries a few settings by itself, until you pick one.
  const TOUR = [["curves", "sweep"], ["lanes", "soft"], ["ci", "halo"], ["accent", 3], ["theme", "light"], ["curves", "tight"], ["lanes", "safe"], ["ci", "filled"], ["accent", 6], ["theme", "dark"], ["curves", "round"], ["ci", "beside"], ["lanes", "vivid"], ["accent", 0], ["curves", "mixed"], ["ci", "ringed"]];
  let step = 0;
  const auto = autoplay(card, async (t) => {
    for (;;) {
      await wait(2300, t);
      const [k, v] = TOUR[step++ % TOUR.length];
      st[k] = v;
      sync();
    }
  }, 0.35);
}
