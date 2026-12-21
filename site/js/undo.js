/* =========================================================
   2. Undo: three things you did, each with Undo.
   ========================================================= */
import { RM, $, $$, clamp, esc, svg, el, rounded, autoplay, wait, ICON } from "./common.js";

export function initUndo() {
  const card = $("#ud"), list = $("#ud-list"), stage = $("#ud-stage");
  const ACTIONS = [
    {
      id: "rebase", icon: ICON.rebase, k: "var(--l4)", time: "just now",
      title: "Rebased <code>feature/sync</code> onto <code>main</code>",
      done: "feature/sync was moved onto main. Its two commits have new ids.",
      undone: "feature/sync is back where it was, with its old ids.",
    },
    {
      id: "delete", icon: ICON.trash, k: "var(--l2)", time: "2 min ago",
      title: "Deleted branch <code>fix/door</code>",
      done: "fix/door is gone. Its two commits aren't on any branch now.",
      undone: "fix/door is back, at the same commit as before.",
    },
    {
      id: "discard", icon: ICON.discard, k: "var(--l3)", time: "5 min ago",
      title: "Discarded changes in 3 files",
      done: "Three files were put back as they were in the last commit.",
      undone: "Your changes to the three files are back.",
    },
  ];
  const state = ACTIONS.map(() => false); // undone?
  let sel = 0;
  const rows = ACTIONS.map((a, i) => {
    const li = el("li", "ud-item", null, list);
    li.style.setProperty("--k", a.k);
    li.innerHTML = `<span class="ud-ic">${a.icon}</span><span><span class="ud-t">${a.title}</span><span class="ud-s">${a.time}</span></span><button type="button" class="btn-s">${ICON.undo}<span class="t">Undo</span></button>`;
    li.addEventListener("click", (e) => {
      auto.stop();
      if (e.target.closest("button")) toggle(i); else select(i);
    });
    return li;
  });

  // The stage: a small graph for the rebase and the branch, a file list for the discard.
  let vis = null;
  function graphStage(kind, W) {
    const RH = 36, XM = 20, XB = 46, TX = 72, H = 6 * RH;
    const Y = (r) => RH / 2 + r * RH;
    const s = svg("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": kind === "rebase" ? "A branch with two commits, moved onto main" : "A branch with two commits" });
    const lanes = svg("g", null, s), nodes = svg("g", null, s), text = svg("g", null, s);
    const brColor = kind === "rebase" ? "var(--l4)" : "var(--l3)";
    const main = [["6c1f2e8", "Add a theme picker"], ["5a91950", "Fix the note counter in the sidebar"], ["1b444ad", "Speed up opening large notebooks"], ["3e0b7c4", "Add a sidebar for notebooks"]];
    const msgs = kind === "rebase" ? ["Document the sync protocol", "Resolve conflicting edits"] : ["Oil the door hinge", "Make the door creak"];
    const ids = kind === "rebase" ? { now: ["c41e9a0", "8b2d7f3"], before: ["58454c0", "9b0e4d1"] } : { now: ["2c7a8f0", "4e1d9a2"], before: ["2c7a8f0", "4e1d9a2"] };
    const line = (d, color, cls) => { const p = svg("path", { d, class: "e" + (cls ? " " + cls : "") }, lanes); p.style.stroke = color; return p; };
    line(`M${XM} ${Y(2)}V${H + 4}`, "var(--l1)");
    const ghost = kind === "rebase" ? line(rounded([[XB, Y(0)], [XB, Y(4)], [XM, Y(4)]], 11), brColor, "ghost") : null;
    if (ghost) ghost.style.strokeDasharray = "2 6";
    const br = line("", brColor);
    const tx = (x, y, sha, msg, parent) => {
      const t = svg("text", { x, y }, parent || text);
      t.innerHTML = `<tspan class="sha">${sha}</tspan><tspan dx="10" style="fill: var(--text)">${esc(msg)}</tspan>`;
      return t;
    };
    main.forEach(([sha, m], k) => { const c = svg("circle", { cx: XM, cy: Y(k + 2), r: 7, class: "n" }, nodes); c.style.fill = "var(--l1)"; tx(TX, Y(k + 2), sha, m); });
    const side = svg("g", null, s);
    const bnodes = [0, 1].map((r) => { const c = svg("circle", { cx: XB, cy: Y(r), r: 7, class: "n" }, side); c.style.fill = brColor; return c; });
    const btext = [0, 1].map((r) => tx(TX, Y(r), "", msgs[r], side));
    const chip = (row, name, color, head) => {
      const g = svg("g", { class: "lab" }, s);
      const w = Math.round(name.length * 7.1 + (head ? 30 : 18));
      const r = svg("rect", { x: W - w, y: Y(row) - 11, width: w, height: 22, rx: 6 }, g);
      r.style.fill = head ? color : `color-mix(in srgb, ${color} 16%, var(--card))`; r.style.stroke = head ? "none" : color;
      const t = svg("text", { x: W - w + (head ? 22 : 9), y: Y(row) }, g);
      t.textContent = name;
      if (head) {
        t.style.fill = "var(--on-lane)"; t.style.fontWeight = 600;
        const ck = svg("path", { d: `M${W - w + 8} ${Y(row)}l3.5 3.5 6-7` }, g);
        ck.style.stroke = "var(--on-lane)"; ck.style.strokeWidth = 2.2; ck.style.fill = "none"; ck.style.strokeLinecap = "round"; ck.style.strokeLinejoin = "round";
      }
      return g;
    };
    chip(2, "main", "var(--l1)", true);
    const lab = chip(0, kind === "rebase" ? "feature/sync" : "fix/door", brColor, false);
    let fork = kind === "rebase" ? 2 : 4;
    const draw = () => br.setAttribute("d", rounded([[XB, Y(0)], [XB, Y(fork)], [XM, Y(fork)]], 11));
    draw();
    // Room for the messages before the labels.
    const room = (row) => (W - (row === 0 ? (kind === "rebase" ? 112 : 84) : row === 2 ? 66 : 0) - TX - 76) / 7.2;
    $$("text", s).forEach((t) => {
      const last = t.lastChild;
      if (!last || !last.textContent || t.parentNode.classList.contains("lab")) return;
      const row = Math.round((parseFloat(t.getAttribute("y")) - RH / 2) / RH);
      const max = Math.floor(room(row));
      if (last.textContent.length > max) last.textContent = last.textContent.slice(0, Math.max(6, max - 1)).trimEnd() + "…";
    });
    return {
      node: s,
      set(undone, animate) {
        const anim = animate && !RM && !!s.animate;
        btext.forEach((t, r) => {
          t.firstChild.textContent = undone ? ids.before[r] : ids.now[r];
          if (anim && kind === "rebase") t.firstChild.animate([{ fill: "var(--t4)" }, { fill: "var(--t4)", offset: 0.6 }, { fill: "var(--muted)" }], { duration: 1400 });
        });
        if (kind === "rebase") {
          const to = undone ? 4 : 2;
          if (ghost) ghost.style.opacity = undone ? 0 : 0.4;
          if (!anim) { fork = to; draw(); return; }
          const from = fork, t0 = performance.now();
          const tick = (now) => {
            const p = clamp((now - t0) / 1000, 0, 1), e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
            fork = from + (to - from) * e; draw();
            if (p < 1) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        } else {
          // Deleted: the lane fades and its label goes; undone, they come back.
          const gone = !undone;
          if (!br.animate) { br.style.opacity = gone ? 0.2 : 1; lab.style.opacity = gone ? 0 : 1; return; }
          const opts = { duration: anim ? 650 : 0, fill: "forwards", easing: "cubic-bezier(.2,.7,.2,1)" };
          br.animate([{ opacity: gone ? 0.2 : 1, strokeDasharray: gone ? "2 6" : "none" }], opts);
          bnodes.forEach((c) => c.animate([{ opacity: gone ? 0.25 : 1 }], opts));
          lab.animate([{ opacity: gone ? 0 : 1, transform: gone ? "translateX(12px)" : "none" }], opts);
          btext.forEach((t) => t.animate([{ opacity: gone ? 0.35 : 1 }], opts));
        }
      },
    };
  }
  function filesStage() {
    const ul = el("ul", "ud-files");
    [["src/sync/", "client.ts", 24, 3], ["src/sync/", "protocol.ts", 9, 12], ["docs/", "sync.md", 31, 0]].forEach(([p, nme, a, d]) => {
      el("li", null, `<span class="st">M</span><span class="nm"><span>${p}</span>${nme}</span><span class="ct"><span class="add">+${a}</span> <span class="del">−${d}</span></span>`, ul);
    });
    return { node: ul, set(undone) { ul.classList.toggle("gone", !undone); } };
  }
  function show(i, animate) {
    const a = ACTIONS[i];
    stage.innerHTML = "";
    const cap = el("div", "ud-cap", `<span>${a.id === "discard" ? "Changes" : "Graph"}</span><span>${a.id === "discard" ? "notebook" : "notebook · main"}</span>`, stage);
    cap.setAttribute("aria-hidden", "true");
    const box = el("div", "ud-vis", null, stage);
    vis = a.id === "discard" ? filesStage() : graphStage(a.id, Math.max(260, box.clientWidth));
    box.appendChild(vis.node);
    vis.set(state[i], false);
    const toast = el("div", "ud-toast" + (state[i] ? "" : " warn"), `${state[i] ? ICON.check : ICON.info}<span>${state[i] ? a.undone : a.done}</span>`, stage);
    toast.setAttribute("role", "status");
    return toast;
  }
  function select(i) {
    sel = i;
    rows.forEach((r, k) => r.classList.toggle("sel", k === i));
    show(i, false);
  }
  function toggle(i) {
    if (sel !== i) select(i);
    state[i] = !state[i];
    const li = rows[i], a = ACTIONS[i];
    li.classList.toggle("undone", state[i]);
    $(".ud-s", li).textContent = state[i] ? "Undone just now" : a.time;
    $("button", li).innerHTML = state[i] ? `${ICON.redo}<span class="t">Redo</span>` : `${ICON.undo}<span class="t">Undo</span>`;
    vis.set(state[i], true);
    const toast = $(".ud-toast", stage);
    toast.className = "ud-toast bump" + (state[i] ? "" : " warn");
    toast.innerHTML = `${state[i] ? ICON.check : ICON.info}<span>${state[i] ? a.undone : a.done}</span>`;
  }
  select(0);
  let lastW = stage.clientWidth;
  addEventListener("resize", () => { if (stage.clientWidth !== lastW) { lastW = stage.clientWidth; show(sel); } });
  const auto = autoplay(card, async (t) => {
    for (;;) {
      for (let i = 0; i < ACTIONS.length; i++) {
        if (state[i]) continue;
        select(i);
        await wait(1500, t);
        const b = $("button", rows[i]);
        b.classList.add("press");
        await wait(160, t);
        b.classList.remove("press");
        toggle(i);
        await wait(2600, t);
      }
      await wait(1200, t);
      ACTIONS.forEach((a, i) => { if (state[i]) { sel = i; show(i); toggle(i); } });
      select(0);
    }
  });
  card.addEventListener("keydown", () => auto.stop());
}
