/* =========================================================
   1. The commit graph: commits arrive at the top, branches
      merge, and pointing at a lane lights it up.
   ========================================================= */
import { RM, $, $$, esc, svg, el, rounded, autoplay, wait, PEOPLE, ICON, svgInitials } from "./common.js";

const BRANCH = {
  main: { c: "--l1", col: 0 }, "art/tavern-sign": { c: "--l2", col: 1 }, "fix/door": { c: "--l3", col: 1 }, "feature/sync": { c: "--l4", col: 2 },
};
// [id, branch, message, author, parents, minutes]; oldest first.
const HISTORY = [
  ["a1", "main", "Initial commit", "MC", [], -14000],
  ["a2", "main", "Set up the notebook project", "MC", ["a1"], -12500],
  ["s1", "feature/sync", "Start the sync protocol", "SO", ["a2"], -11000],
  ["a3", "main", "Add a sidebar for notebooks", "LF", ["a2"], -9800],
  ["s2", "feature/sync", "Send changes in small batches", "SO", ["s1"], -8600],
  ["a4", "main", "Speed up opening large notebooks", "PN", ["a3"], -7300],
  ["t1", "art/tavern-sign", "Block out the tavern sign", "RB", ["a4"], -6100],
  ["a5", "main", "Fix the note counter in the sidebar", "LF", ["a4"], -5200],
  ["t2", "art/tavern-sign", "Paint the tavern sign", "RB", ["t1"], -4100],
  ["s3", "feature/sync", "Resolve conflicting edits", "DR", ["s2"], -2900],
  ["a6", "main", "Add a theme picker", "MC", ["a5"], -1500],
  // What arrives, one at a time.
  ["t3", "art/tavern-sign", "Sign: paint a mug of ale next to the mark", "RB", ["t2"], 0],
  ["a7", "main", "Merge pull request #23 from art/tavern-sign", "MC", ["a6", "t3"], 6],
  ["s4", "feature/sync", "Document the sync protocol", "DR", ["s3"], 13],
  ["a8", "main", "Merge pull request #24 from feature/sync", "MC", ["a7", "s4"], 19],
  ["a9", "main", "Prepare the 0.3 release notes", "PN", ["a8"], 26],
  ["d1", "fix/door", "Make the door creak", "TP", ["a9"], 33],
  ["d2", "fix/door", "Oil the door hinge", "TP", ["d1"], 39],
].map(([id, b, m, a, p, t]) => ({ id, b, m, a, p, t }));
const BASE_N = 11;
const TAGS = { a4: "v0.2.0" };
const MERGED = { "art/tavern-sign": "a7", "feature/sync": "a8" };

export function initGraph() {
  const gd = $("#gd"), view = $(".gd-view", gd), body = $("#gd-body"), status = $("#gd-status");
  const RH = 44, LANE = 22, X0 = 14;
  let n = BASE_N, hovered = null, flash = null, flashTimer = 0;

  function rel(t, now) {
    const d = now - t;
    if (d < 1) return "just now";
    if (d < 60) return `${Math.round(d)} min ago`;
    if (d < 1440) return `${Math.round(d / 60)} hours ago`;
    const days = Math.round(d / 1440);
    return days === 1 ? "yesterday" : `${days} days ago`;
  }

  function render(arrived) {
    const list = HISTORY.slice(0, n).reverse();
    const row = new Map(list.map((c, i) => [c.id, i]));
    const now = list[0].t;
    const ids = new Set(list.map((c) => c.id));
    const merged = (b) => MERGED[b] && ids.has(MERGED[b]);
    const tips = {};
    list.forEach((c) => { if (!(c.b in tips)) tips[c.b] = c.id; });
    body.innerHTML = "";
    const frag = document.createDocumentFragment();
    list.forEach((c, i) => {
      const r = el("div", "gd-row" + (c.p.length > 1 ? " merge" : "") + (arrived && i === 0 ? " arrive" : ""), null, frag);
      r.dataset.b = c.b;
      const chips = [];
      if (tips[c.b] === c.id && !merged(c.b)) {
        const head = c.b === "main";
        chips.push(`<span class="chip${head ? " head" : ""}" data-b="${c.b}" style="--c: var(${BRANCH[c.b].c})">${head ? ICON.check : ""}<span class="t">${c.b}</span></span>`);
      }
      if (TAGS[c.id]) chips.push(`<span class="chip tag" data-b="${c.b}" style="--c: var(--border-strong)"><span class="t">${TAGS[c.id]}</span></span>`);
      const msg = esc(c.m).replace(/#(\d+)/, '<span class="pr">#$1</span>');
      r.innerHTML = `<span class="lbl">${chips.join("")}</span><span class="g"></span><span class="msg">${msg}</span><span class="who">${PEOPLE[c.a][0]}</span><span class="when">${rel(c.t, now)}</span>`;
    });
    body.appendChild(frag);
    // The graph, over the label and graph columns.
    const g0 = $(".gd-row .g", body);
    const gx = g0 ? g0.offsetLeft : 190;
    const W = gx + X0 + 3 * LANE + 30, H = list.length * RH;
    const s = svg("svg", { class: "gd-svg", width: W, height: H, viewBox: `0 0 ${W} ${H}` });
    const X = (c) => gx + X0 + BRANCH[c.b].col * LANE, Y = (i) => i * RH + RH / 2;
    const edges = svg("g", null, s), nodes = svg("g", null, s);
    const edge = (d, b, fresh) => {
      const p = svg("path", { d, class: "e" + (fresh ? " new" : ""), "data-b": b, pathLength: fresh ? 1 : null }, edges);
      p.style.stroke = `var(${BRANCH[b].c})`; p.style.color = `var(${BRANCH[b].c})`;
      svg("path", { d, class: "hit", "data-b": b }, edges);
    };
    list.forEach((c, i) => {
      const fresh = arrived && i === 0;
      c.p.forEach((pid, k) => {
        const j = row.get(pid);
        const parent = HISTORY.find((h) => h.id === pid);
        const y2 = j == null ? H + RH : Y(j);
        if (k === 0) {
          if (BRANCH[parent.b].col === BRANCH[c.b].col) edge(`M${X(c)} ${Y(i)}V${y2}`, c.b, fresh);
          else edge(rounded([[X(c), Y(i)], [X(c), y2], [X(parent), y2]], 11), c.b, fresh);
        } else {
          edge(rounded([[X(c), Y(i)], [X(parent), Y(i)], [X(parent), y2]], 11), parent.b, fresh);
        }
      });
      // A line from the label to its commit.
      if (gx > 40 && ((tips[c.b] === c.id && !merged(c.b)) || TAGS[c.id])) {
        const ln = svg("path", { d: `M${gx - 10} ${Y(i)}H${X(c) - 12}`, class: "cn", "data-b": c.b }, edges);
        ln.style.stroke = TAGS[c.id] && !(tips[c.b] === c.id) ? "var(--border-strong)" : `var(${BRANCH[c.b].c})`;
      }
      const nd = svg("g", { class: "n" + (fresh ? " new" : ""), "data-b": c.b }, nodes);
      if (c.p.length > 1) {
        svg("circle", { cx: X(c), cy: Y(i), r: 9, class: "ring" }, nd);
        const m = svg("circle", { cx: X(c), cy: Y(i), r: 6, class: "m" }, nd);
        m.style.stroke = `var(${BRANCH[c.b].c})`;
      } else {
        svg("circle", { cx: X(c), cy: Y(i), r: 15, class: "ring" }, nd);
        const a = svg("circle", { cx: X(c), cy: Y(i), r: 12.5, fill: PEOPLE[c.a][1] }, nd);
        a.style.stroke = `var(${BRANCH[c.b].c})`; a.style.strokeWidth = 2.5;
        svgInitials(nd, X(c), Y(i), 12.5, c.a);
        svg("title", null, nd).textContent = `${PEOPLE[c.a][0]} on ${c.b}`;
      }
    });
    body.appendChild(s);
    light();
  }

  function light() {
    const b = hovered || flash;
    gd.classList.toggle("hl", !!b);
    $$("[data-b]", gd).forEach((e) => e.classList.toggle("lit", !!b && e.dataset.b === b));
  }
  function slide() {
    body.classList.remove("slide");
    body.style.transform = `translateY(${-RH}px)`;
    void body.offsetHeight;
    body.classList.add("slide");
    body.style.transform = "translateY(0)";
  }
  function step() {
    n++;
    render(true);
    slide();
    const c = HISTORY[n - 1];
    status.textContent = c.p.length > 1 ? "Merged" : `New on ${c.b}`;
    flash = c.p.length > 1 ? HISTORY.find((h) => h.id === c.p[1]).b : c.b;
    light();
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flash = null; light(); status.textContent = "Live"; }, 1700);
  }

  view.addEventListener("pointerover", (e) => {
    const t = e.target.closest("[data-b]");
    const b = t ? t.dataset.b : null;
    if (b !== hovered) { hovered = b; light(); }
  });
  view.addEventListener("pointerleave", () => { hovered = null; light(); });

  if (RM) n = HISTORY.length;
  render(false);
  addEventListener("resize", () => render(false));

  autoplay(gd, async (t) => {
    for (;;) {
      await wait(n === BASE_N ? 1400 : 2600, t);
      if (hovered) continue;
      if (n < HISTORY.length) { step(); continue; }
      await wait(2600, t);
      body.style.transition = "opacity .5s"; body.style.opacity = "0";
      await wait(550, t);
      n = BASE_N; render(false);
      body.style.opacity = "1";
      setTimeout(() => (body.style.transition = ""), 600);
    }
  });
}
