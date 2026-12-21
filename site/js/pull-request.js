/* =========================================================
   5. A pull request: each check a stream flowing into one
      river (the app's CheckTributaries), its timeline below.
   ========================================================= */
import { RM, $, clamp, esc, autoplay, wait, PEOPLE, ICON, avatar } from "./common.js";

const TONE_COLOUR = { success: "var(--check-success)", failure: "var(--check-failure)", pending: "var(--check-pending)" };
const mixing = () => "oklch";
/** The colours of `states` mixed in proportion, as CSS. */
function blendTones(states) {
  let colour = null, total = 0;
  for (const tone of ["success", "pending", "failure"]) {
    const count = states.filter((s) => s === tone).length;
    if (!count) continue;
    total += count;
    colour = colour ? `color-mix(in ${mixing(tone)}, ${TONE_COLOUR[tone]} ${Math.round((count / total) * 100)}%, ${colour})` : TONE_COLOUR[tone];
  }
  return colour;
}
const smoothstep = (t) => t * t * (3 - 2 * t);
let tribsIds = 0;
/**
 * The checks as streams into a river (the app's CheckTributaries), built once for `n`
 * checks at the box's width. Each check keeps its stream for good: when it changes, only
 * its colour and dash change in place, and the river's colour blends over; nothing moves.
 */
function buildTributaries(box, n) {
  const width = Math.max(160, Math.round(box.clientWidth));
  const height = Math.min(160, Math.max(96, 24 + n * 9)), middle = height / 2;
  const confluence = Math.round(width * 0.66), riverEnd = width - 4, WAVE = 2.5;
  const wide = n === 1 ? WAVE : Math.min(5.5, WAVE + (n - 1) * 0.4);
  const arrival = (i) => (n === 1 ? middle : middle - (wide - WAVE) / 2 + (i * (wide - WAVE)) / (n - 1));
  const wave = (i) => {
    const start = n === 1 ? middle : 12 + (i * (height - 24)) / (n - 1), end = arrival(i), phase = i * 1.1;
    return (x) => { const s = smoothstep(Math.min(1, x / confluence)); return start + (end - start) * s + 7 * (1 - s) * Math.sin((2 * Math.PI * x) / 190 + phase); };
  };
  const leadIn = 18, narrowFrom = confluence + (riverEnd - confluence) * 0.45;
  const along = (x, a, b) => smoothstep(clamp((x - a) / (b - a), 0, 1));
  // The river's shape: from every stream, whatever becomes of them, so it never changes.
  const half = (x) => (x < confluence ? (wide / 2) * along(x, confluence - leadIn, confluence) : (wide / 2) * (1 - 0.6 * along(x, narrowFrom, riverEnd)));
  const edges = (x) => {
    if (x >= confluence) return [middle - half(x), middle + half(x)];
    const ys = Array.from({ length: n }, (_, i) => wave(i)(x)), k = along(x, confluence - leadIn, confluence);
    const t = Math.min(...ys) - WAVE / 2, b = Math.max(...ys) + WAVE / 2;
    return [t + (middle - wide / 2 - t) * k, b + (middle + wide / 2 - b) * k];
  };
  const xs = [];
  for (let x = confluence - leadIn; x < confluence; x += 2) xs.push(x);
  for (let x = confluence; x < riverEnd; x += 6) xs.push(x);
  xs.push(riverEnd);
  const riverD = `M${xs.map((x) => `${x} ${edges(x)[0].toFixed(2)}`).join(" L")} L${[...xs].reverse().map((x) => `${x} ${edges(x)[1].toFixed(2)}`).join(" L")} Z`;
  const dryX = confluence * 0.72;
  // Each stream's course: its wave to where they meet, then on through the river. Its length
  // is measured along the wave (pathLength 100 to the river), so dashes keep their size.
  const course = (i) => {
    const y = wave(i), pts = [];
    for (let x = 0; x < confluence; x += 4) pts.push([x, y(x)]);
    pts.push([confluence, arrival(i)]);
    const seg = (k) => Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    let waveLength = 0, toDry = 0;
    for (let k = 0; k < pts.length - 1; k++) { const l = seg(k); waveLength += l; if (pts[k + 1][0] <= dryX) toDry += l; }
    const toD = (list) => list.map(([x, yy], j) => `${j ? "L" : "M"}${x} ${yy.toFixed(2)}`).join(" ");
    const shore = toD(pts), before = pts.length;
    const onward = (x) => middle + (arrival(i) - middle) * (1 - along(x, narrowFrom, riverEnd));
    for (let x = confluence + 6; x < riverEnd; x += 6) pts.push([x, onward(x)]);
    pts.push([riverEnd, onward(riverEnd)]);
    let rest = 0;
    for (let k = before - 1; k < pts.length - 1; k++) rest += seg(k);
    return { shore, whole: toD(pts), length: (100 * (waveLength + rest)) / waveLength, dry: (100 * toDry) / waveLength, dryY: y(dryX) };
  };
  const id = "tr" + ++tribsIds;
  const at01 = (x) => clamp(x / riverEnd, 0, 1);
  const onRiver = (o) => at01(confluence + (riverEnd - confluence) * o);
  const box4 = (x, y, w, h) => `x="${x}" y="${y}" width="${w}" height="${h}"`;
  const lx = confluence - leadIn;
  let defs = `<linearGradient id="${id}-c" gradientUnits="userSpaceOnUse" x1="${confluence}" y1="${middle}" x2="${riverEnd}" y2="${middle}"><stop offset="0"/><stop offset=".12"/><stop offset=".24"/><stop offset=".36" style="stop-color:var(--river)"/></linearGradient>
      <linearGradient id="${id}-mouth" gradientUnits="userSpaceOnUse" x1="${confluence}" y1="${middle}" x2="${riverEnd}" y2="${middle}"><stop offset=".3" stop-color="#fff"/><stop offset=".45" stop-color="#fff" stop-opacity=".75"/><stop offset=".58" stop-color="#fff" stop-opacity=".45"/><stop offset=".7" stop-color="#fff" stop-opacity=".2"/><stop offset=".8" stop-color="#fff" stop-opacity=".07"/><stop offset=".9" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <linearGradient id="${id}-rising" gradientUnits="userSpaceOnUse" x1="${lx}" y1="0" x2="${confluence}" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/></linearGradient>
      <mask id="${id}-rise" maskUnits="userSpaceOnUse" ${box4(lx - 8, -8, riverEnd - lx + 16, height + 16)}><rect ${box4(lx - 8, -8, riverEnd - lx + 16, height + 16)} fill="url(#${id}-rising)"/></mask>
      <linearGradient id="${id}-glowing" gradientUnits="userSpaceOnUse" x1="${lx}" y1="0" x2="${confluence + (riverEnd - confluence) * 0.25}" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".35" stop-color="#fff" stop-opacity=".15"/><stop offset=".7" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff"/></linearGradient>
      <mask id="${id}-glow" maskUnits="userSpaceOnUse" ${box4(lx - 16, -16, riverEnd - lx + 32, height + 32)}><rect ${box4(lx - 16, -16, riverEnd - lx + 32, height + 32)} fill="url(#${id}-glowing)"/></mask>
      <mask id="${id}-flowing" maskUnits="userSpaceOnUse" ${box4(-8, -8, width + 16, height + 16)}><rect ${box4(-8, -8, width + 16, height + 16)} fill="url(#${id}-mouth)"/></mask>
      <mask id="${id}-fade" maskUnits="userSpaceOnUse" ${box4(lx - 12, 0, riverEnd - lx + 24, height)}><rect ${box4(lx - 12, 0, riverEnd - lx + 24, height)} fill="url(#${id}-mouth)"/></mask>`;
  const courses = Array.from({ length: n }, (_, i) => course(i));
  courses.forEach((_, i) => {
    defs += `<linearGradient id="${id}-w${i}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${riverEnd}" y2="0"><stop offset="${at01(confluence - Math.round(confluence * 0.3))}"/><stop offset="${at01(confluence)}"/><stop offset="${onRiver(0.12)}"/><stop offset="${onRiver(0.24)}"/><stop offset="${onRiver(0.36)}" style="stop-color:var(--river)"/></linearGradient>`;
  });
  let body = `<g mask="url(#${id}-fade)"><g mask="url(#${id}-glow)"><path class="tribs-river-glow" d="${riverD}" fill="url(#${id}-c)"/></g><path d="${riverD}" fill="url(#${id}-c)" mask="url(#${id}-rise)"/>`;
  body += `<path class="tribs-river-flow" d="M${confluence} ${middle} L${riverEnd} ${middle}"/>`;
  body += `<path class="tribs-river-sweep" d="M${confluence} ${middle} L${riverEnd} ${middle}" pathLength="100" style="animation-delay:${1900 + n * 90}ms"/></g>`;
  courses.forEach((c, i) => {
    const L = c.length.toFixed(2), D = c.dry.toFixed(2);
    body += `<g class="tribs-s pending queued" style="--length:${L};--dry:${D}">`
      + `<path class="tribs-ghost" d="${c.whole}" pathLength="${L}" mask="url(#${id}-flowing)"/>`
      + `<path class="tribs-line-s" d="${c.whole}" pathLength="${L}" mask="url(#${id}-flowing)" style="stroke:url(#${id}-w${i})"><title></title></path>`
      + `<circle class="tribs-ripple" cx="${dryX}" cy="${c.dryY.toFixed(2)}" r="3.5"/><circle class="tribs-end" cx="${dryX}" cy="${c.dryY.toFixed(2)}" r="3.5"/>`
      + `<path class="tribs-sweep" d="${c.shore}" pathLength="100" style="animation-delay:${900 + i * 90}ms"/></g>`;
  });
  box.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="The checks, as streams into a river"><defs>${defs}</defs>${body}</svg>`;
  const s = box.firstChild;
  const riverStops = [...s.querySelectorAll(`#${id}-c stop`)];
  const strands = courses.map((c, i) => {
    const g = s.querySelectorAll(".tribs-s")[i];
    return { g, c, line: $(".tribs-line-s", g), title: $("title", g), stops: [...s.querySelectorAll(`#${id}-w${i} stop`)], timer: 0 };
  });
  return {
    width,
    /** `checks` in the streams' order; `was` maps a key to its look before, for those that changed. */
    update(checks, from, was) {
      const mixTo = `color-mix(in oklch, ${from}, var(--river))`;
      [from, from, mixTo].forEach((col, k) => (riverStops[k].style.stopColor = col));
      checks.forEach((ch, i) => {
        const st = strands[i], look = ch.st;
        const before = was.get(ch.key);
        const settling = before !== undefined && (look === "success" || look === "failure") && !RM;
        const base = `tribs-s ${look}${ch.queued ? " queued" : ""}`;
        [TONE_COLOUR[look], from, from, mixTo].forEach((col, k) => (st.stops[k].style.stopColor = col));
        if (look === "failure") { st.line.style.stroke = "var(--check-failure)"; st.line.style.strokeDasharray = `${st.c.dry.toFixed(2)} ${st.c.length.toFixed(2)}`; }
        else { st.line.style.stroke = `url(#${id}-w${i})`; st.line.style.strokeDasharray = ""; }
        st.title.textContent = `${ch.g} · ${ch.n}: ${ch.queued ? "queued" : { success: "passed", failure: "failed", pending: "running" }[look]}`;
        if (settling) {
          // It refills in its new colour while its running look fades (restarted, as it's new).
          clearTimeout(st.timer);
          st.g.setAttribute("class", base);
          void getComputedStyle(st.line).animationName;
          st.g.setAttribute("class", base + " settling");
          st.until = performance.now() + 1600;
          st.timer = setTimeout(() => st.g.classList.remove("settling"), 1600);
        } else {
          // Anything else keeps a refill that's still going.
          st.g.setAttribute("class", base + (look !== "pending" && performance.now() < (st.until || 0) ? " settling" : ""));
        }
      });
    },
  };
}

export function initPR() {
  const card = $("#pr"), streams = $("#pr-streams"), tribs = $("#pr-tribs"), verdict = $("#pr-verdict"), tl = $("#pr-timeline");
  const why = $("#pr-why"), rerun = $("#pr-rerun"), merge = $("#pr-merge"), stateEl = $("#pr-state"), revs = $("#pr-reviewers");
  // [group, name, starts (s), takes (s), how it fails].
  const CHECKS = [
    ["Build", "macOS", 0, 197], ["Build", "Windows", 6, 254], ["Build", "Linux", 4, 171], ["Build", "Linux ARM", 10, 236],
    ["Test", "Unit", 2, 48], ["Test", "e2e macOS", 60, 252], ["Test", "e2e Windows", 66, 280, "1 test failed in sync.spec.ts"], ["Test", "e2e Linux", 58, 229],
    ["Lint", "ESLint", 1, 22], ["Lint", "rustfmt", 1, 9], ["Lint", "Clippy", 3, 64], ["Lint", "Types", 2, 31],
    ["Assets", "Asset sizes", 0, 19], ["Assets", "Audio loudness", 0, 38, "door_creak.wav peaks at −0.4 dB"], ["Assets", "Textures", 1, 26], ["Assets", "LFS pointers", 0, 12],
  ].map(([g, n, start, takes, fail]) => ({ g, n, key: g + n, start, takes, fail, pass: !fail }));
  const GROUPS = ["Build", "Test", "Lint", "Assets"];
  const SCALE = 46; // seconds of checks for each second here
  const fmt = (s) => { s = Math.max(0, Math.round(s)); return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`; };
  let t = 0, last = 0, raf = 0, merged = false, reviewers = null, prevLooks = new Map(), prevTone = null;
  const stateOf = (c) => (t < c.start ? "queued" : t < c.start + c.takes ? "running" : c.pass ? "success" : "failure");
  const asCheck = (c) => { const s = stateOf(c); return { ...c, st: s === "queued" || s === "running" ? "pending" : s, queued: s === "queued" }; };
  // The timeline's rows, built once.
  tl.innerHTML = GROUPS.map((g) => `<div class="tl-group" data-g="${g}"><div class="tl-gh"><span><b>${g}</b> · on the pull request</span><span class="tl-gt"></span></div>${CHECKS.filter((c) => c.g === g)
    .map((c) => `<div class="tl-row" data-k="${c.key}"><span class="tl-dot"></span><span class="tl-name">${c.n}</span><span class="tl-track"><span class="tl-bar"></span></span><span class="tl-time"></span>${c.fail ? `<span class="tl-why" title="${esc(c.fail)}">${esc(c.fail)}</span>` : ""}</div>`).join("")}</div>`).join("");
  CHECKS.forEach((c) => { c.row = $(`.tl-row[data-k="${c.key}"]`, tl); c.bar = $(".tl-bar", c.row); c.time = $(".tl-time", c.row); });
  const drawRevs = () => {
    revs.innerHTML = reviewers.map(([w, s]) => `<span class="rv ${s}">${avatar(w)}<span class="t">${PEOPLE[w][0]}</span>${s === "ok" ? ICON.check : ICON.clock}<span style="position:absolute;left:-9999px">${s === "ok" ? "approved" : "waiting for a review"}</span></span>`).join("");
  };
  function drawTimeline() {
    const span = Math.max(360, ...CHECKS.map((c) => c.start + c.takes)) * 1.02;
    CHECKS.forEach((c) => {
      const s = stateOf(c);
      c.row.className = "tl-row " + (s === "running" ? "pending" : s === "queued" ? "pending queued" : s);
      const end = Math.min(t, c.start + c.takes);
      c.bar.style.left = (c.start / span) * 100 + "%";
      c.bar.style.width = (Math.max(0, end - c.start) / span) * 100 + "%";
      c.time.textContent = s === "queued" ? "Queued" : s === "running" ? fmt(t - c.start) : fmt(c.takes);
    });
    GROUPS.forEach((g) => {
      const cs = CHECKS.filter((c) => c.g === g), first = Math.min(...cs.map((c) => c.start)), lastEnd = Math.max(...cs.map((c) => c.start + c.takes));
      $(`.tl-group[data-g="${g}"] .tl-gt`, tl).textContent = t >= first ? fmt(Math.min(t, lastEnd) - first) : "";
    });
  }
  const order = CHECKS.slice().sort((a, b) => (a.g + a.n).localeCompare(b.g + b.n));
  let river = null, celebrateTimer = 0;
  function drawRiver() {
    const w = Math.max(160, Math.round(streams.clientWidth));
    if (!river || river.width !== w) { river = buildTributaries(streams, order.length); prevLooks = new Map(); }
    const checks = order.map(asCheck);
    const looks = new Map(checks.map((c) => [c.key, c.st + (c.queued ? "q" : "")]));
    const was = new Map();
    checks.forEach((c) => { const b = prevLooks.get(c.key); if (b !== undefined && b !== looks.get(c.key)) was.set(c.key, b); });
    if (prevLooks.size && !was.size) return;
    const tone = checks.some((c) => c.st === "failure") ? "failure" : checks.some((c) => c.st === "pending") ? "pending" : "success";
    const celebrate = !RM && prevTone !== null && prevTone !== "success" && tone === "success";
    const from = blendTones(checks.filter((c) => c.st !== "failure").map((c) => c.st)) || "var(--river)";
    tribs.className = "tribs " + tone + (celebrate ? " celebrating" : "");
    river.update(checks, from, was);
    prevLooks = looks; prevTone = tone;
    if (celebrate) { clearTimeout(celebrateTimer); celebrateTimer = setTimeout(() => tribs.classList.remove("celebrating"), 3400); }
    // The verdict, in the app's words.
    const failed = checks.filter((c) => c.st === "failure").map((c) => c.n), running = checks.filter((c) => c.st === "pending").map((c) => c.n);
    const passed = checks.filter((c) => c.st === "success").length;
    const short = (l) => (l.length === 1 ? l[0] : l.length === 2 ? `${l[0]} and ${l[1]}` : `${l[0]} and ${l.length - 1} more`);
    const still = running.length ? `, ${running.length} still running` : "";
    const word = tone === "failure" ? "Failing" : tone === "pending" ? "Running" : "Passing";
    const title = failed.length ? `${short(failed)} failed` : running.length ? `${short(running)} ${running.length === 1 ? "is" : "are"} still running` : `All ${checks.length} checks passed in ${fmt(Math.max(...CHECKS.map((c) => c.start + c.takes)))}`;
    const line = failed.length ? `${failed.length} of ${checks.length} checks failed${still}` : running.length ? `${passed} of ${checks.length} checks passed${still}` : "";
    $(".tribs-word", verdict).textContent = word;
    $(".tribs-title", verdict).textContent = title;
    $(".tribs-line", verdict).textContent = line;
  }
  function drawButtons() {
    const done = CHECKS.every((c) => stateOf(c) === "success" || stateOf(c) === "failure");
    const failed = CHECKS.some((c) => stateOf(c) === "failure");
    rerun.disabled = !(done && failed) && !merged;
    $(".t", rerun).textContent = merged ? "Start again" : "Re-run failed";
    const ready = done && !failed && reviewers.every((r) => r[1] === "ok") && !merged;
    merge.disabled = !ready;
    merge.classList.toggle("done", merged);
    $("span", merge).textContent = merged ? "Merged" : "Merge pull request";
    $(".t", stateEl).textContent = merged ? "Merged" : "Open";
    stateEl.classList.toggle("merged", merged);
    drawStatus(done, ready);
  }
  // One line saying where the request stands, in its colour: its words change in place.
  let rerunning = false, said = "";
  const statusIcon = { wait: ICON.clock, bad: ICON.x, run: ICON.clock, ok: ICON.check, merged: ICON.merge };
  function drawStatus(done, ready) {
    const failed = CHECKS.filter((c) => stateOf(c) === "failure").map((c) => c.n);
    const short = (l) => (l.length === 1 ? l[0] : `${l[0]} and ${l[1]}`);
    const [tone, words] = merged ? ["merged", "Merged into main"]
      : failed.length ? ["bad", `Can't be merged yet: ${short(failed)} failed`]
      : !done ? (rerunning ? ["run", "Running the failed checks again…"] : ["wait", `Waiting for ${CHECKS.length} checks…`])
      : ready ? ["ok", "Everything passed, and all three reviewers approved"]
      : ["wait", "Everything passed. Waiting for Diego Ramos's review…"];
    if (words === said) return;
    said = words;
    why.className = "pr-why";
    why.innerHTML = `<span class="pr-status ${tone}">${statusIcon[tone]}<span class="t">${esc(words)}</span></span>`;
  }
  function draw() { drawTimeline(); drawRiver(); drawButtons(); }
  const busy = () => CHECKS.some((c) => t < c.start + c.takes);
  function tick(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    t += dt * SCALE;
    draw();
    raf = busy() ? requestAnimationFrame(tick) : 0;
    if (!raf) onSettled();
  }
  let onSettled = () => {};
  function run() {
    if (RM) { t = Math.max(...CHECKS.map((c) => c.start + c.takes)); draw(); onSettled(); return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }
  function reset() {
    t = 0; merged = false; rerunning = false;
    CHECKS.forEach((c, i) => { const o = [0, 6, 4, 10, 2, 60, 66, 58, 1, 1, 3, 2, 0, 0, 1, 0][i]; c.start = o; c.pass = !c.fail; c.takes = [197, 254, 171, 236, 48, 252, 280, 229, 22, 9, 64, 31, 19, 38, 26, 12][i]; });
    reviewers = [["MC", "ok"], ["PN", "ok"], ["DR", "wait"]];
    prevLooks = new Map(); prevTone = null;
    drawRevs(); draw();
  }
  function doRerun() {
    // The failed ones run again: amber and flowing once more, and they pass this time.
    CHECKS.filter((c) => stateOf(c) === "failure").forEach((c) => { c.start = t + 4; c.takes = Math.round(c.takes * 0.9); c.pass = true; });
    rerunning = true;
    onSettled = () => setTimeout(() => { reviewers[2][1] = "ok"; drawRevs(); drawButtons(); }, RM ? 0 : 700);
    run();
  }
  rerun.addEventListener("click", () => {
    auto.stop();
    if (merged) { reset(); onSettled = () => {}; run(); return; }
    doRerun();
  });
  merge.addEventListener("click", () => { auto.stop(); merged = true; drawButtons(); });
  reset();
  if (RM) run();
  let lastW = streams.clientWidth;
  addEventListener("resize", () => { if (streams.clientWidth !== lastW) { lastW = streams.clientWidth; drawRiver(); } });
  const settled = () => new Promise((res) => { const was = onSettled; onSettled = () => { was(); res(); }; run(); });
  const auto = autoplay(card, async (tk) => {
    for (;;) {
      if (t === 0) { await wait(600, tk); await settled(); }
      else if (busy()) { await settled(); }
      if (!tk.alive) throw new Error("stop");
      if (!merged && CHECKS.some((c) => stateOf(c) === "failure")) {
        await wait(2800, tk);
        rerun.classList.add("press"); await wait(160, tk); rerun.classList.remove("press");
        const p = new Promise((res) => { doRerun(); const was = onSettled; onSettled = () => { was(); res(); }; });
        await p;
        await wait(900, tk);
      }
      if (!merged) {
        await wait(1800, tk);
        merge.classList.add("press"); await wait(160, tk); merge.classList.remove("press");
        merged = true; drawButtons();
      }
      await wait(4200, tk);
      reset();
    }
  }, 0.3);
}
