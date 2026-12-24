/* =========================================================
   3. Art: the demo's tavern sign and coin, painted with the
      same code as the demo repository, before and after.
   ========================================================= */
import { $, $$, clamp, esc, autoplay, wait, PEOPLE, avatar } from "./common.js";

function sign(mug) {
  return (x, y) => {
    const frameEdge = x < 10 || y < 10 || x > 245 || y > 245;
    if (frameEdge) return [46, 30, 20, 255];
    const seam = ((y % 59) + 59) % 59 < 3;
    const grain = Math.sin(x / 9 + Math.sin(y / 23) * 3) * 14 + Math.sin(y * 1.7) * 6;
    let [r, g, b] = seam ? [70, 44, 28] : [150 + grain, 98 + grain * 0.7, 56 + grain * 0.4];
    if (Math.hypot(x - 84, y - 128) < 34) [r, g, b] = [178, 42, 36];
    if (mug) {
      const body = x >= 150 && x <= 196 && y >= 104 && y <= 172;
      const foam = x >= 146 && x <= 200 && y >= 90 && y < 104 && Math.sin(x / 4) * 4 + 98 < y + 6;
      const handle = Math.abs(Math.hypot(x - 198, y - 136) - 16) < 5 && x > 198;
      if (foam) [r, g, b] = [246, 240, 222];
      else if (body) [r, g, b] = x < 158 || x > 188 ? [196, 128, 24] : [232, 166, 38];
      else if (handle) [r, g, b] = [196, 128, 24];
    }
    return [r, g, b, 255].map((v) => clamp(Math.round(v), 0, 255));
  };
}
function coin(shiny) {
  const [r, g, b] = shiny ? [255, 196, 46] : [168, 112, 62];
  return (x, y) => {
    const dx = x - 47.5, dy = y - 47.5, distance = Math.hypot(dx, dy);
    const alpha = clamp(44 - distance, 0, 1);
    if (alpha === 0) return [0, 0, 0, 0];
    let light = 1 - (dx + dy) / 160 - (distance > 37 ? 0.25 : 0);
    if (shiny) light += Math.max(0, 0.6 - Math.hypot(dx + 16, dy + 16) / 14);
    if (Math.abs(dx) < 4 && Math.abs(dy) < 18 && distance < 37) light -= 0.3;
    const shade = (c) => clamp(Math.round(c * light), 0, 255);
    return [shade(r), shade(g), shade(b), Math.round(alpha * 255)];
  };
}
/** Paints `paint` (defined on a `units` × `units` grid) into a canvas, smoothed by 3 × 3 samples. */
function paintCanvas(canvas, units, paint) {
  const S = canvas.width, ctx = canvas.getContext("2d"), img = ctx.createImageData(S, S), d = img.data;
  const k = units / S, N = 3;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const p = paint((x + (i + 0.5) / N) * k - 0.5, (y + (j + 0.5) / N) * k - 0.5);
        const w = p[3] / 255; r += p[0] * w; g += p[1] * w; b += p[2] * w; a += p[3];
      }
      const o = (y * S + x) * 4, wa = a / 255;
      d[o] = wa ? r / wa : 0; d[o + 1] = wa ? g / wa : 0; d[o + 2] = wa ? b / wa : 0; d[o + 3] = a / (N * N);
    }
  }
  ctx.putImageData(img, 0, 0);
  return img;
}
export function initArt() {
  const card = $("#ad"), view = $("#ad-view"), handle = $("#ad-handle"), op = $("#ad-opacity");
  const [cb, ca, cd] = ["before", "after", "diff"].map((k) => $(".ad-" + k, view));
  const caption = $("#ad-caption"), who = $("#ad-who");
  const ART = {
    sign: { units: 256, before: sign(false), after: sign(true), who: "RB", msg: "Sign: paint a mug of ale next to the mark" },
    coin: { units: 96, before: coin(false), after: coin(true), who: "RB", msg: "Shinier coins for the tip jar" },
  };
  let mode = "swipe", pos = 50;
  const setPos = (p) => { pos = clamp(p, 0, 100); view.style.setProperty("--pos", pos + "%"); handle.setAttribute("aria-valuenow", Math.round(pos)); };
  function load(name) {
    const A = ART[name];
    const b = paintCanvas(cb, A.units, A.before), a = paintCanvas(ca, A.units, A.after);
    // The changed pixels: lit up over a dimmed, grey copy of the new picture.
    const ctx = cd.getContext("2d"), img = ctx.createImageData(cd.width, cd.height), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const diff = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) + Math.abs(a.data[i + 3] - b.data[i + 3]);
      if (diff > 24) { d[i] = 255; d[i + 1] = 45; d[i + 2] = 146; d[i + 3] = 255; }
      else {
        const l = (a.data[i] * 0.3 + a.data[i + 1] * 0.59 + a.data[i + 2] * 0.11) * 0.42 + 18;
        d[i] = d[i + 1] = d[i + 2] = l; d[i + 3] = a.data[i + 3];
      }
    }
    ctx.putImageData(img, 0, 0);
    // The numbers the app shows, counted on the real pixels.
    let count = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < A.units; y++) for (let x = 0; x < A.units; x++) {
      const p = A.before(x, y), q = A.after(x, y);
      if (p[0] !== q[0] || p[1] !== q[1] || p[2] !== q[2] || p[3] !== q[3]) { count++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    }
    const pct = ((count / (A.units * A.units)) * 100).toFixed(1);
    caption.innerHTML = `<b>${count.toLocaleString("en")} pixels changed</b> (${pct}%), in a ${x1 - x0 + 1} × ${y1 - y0 + 1} area at ${x0}, ${y0}.`;
    who.innerHTML = `${avatar(A.who)}<span><b>${PEOPLE[A.who][0]}</b> · ${esc(A.msg)}</span>`;
    $$(".ad-size", card).forEach((s) => (s.textContent = `${A.units} × ${A.units}`));
    $$(".ad-files button", card).forEach((bt) => { const on = bt.dataset.art === name; bt.classList.toggle("on", on); bt.setAttribute("aria-selected", on); });
  }
  function setMode(m) {
    mode = m;
    view.dataset.mode = m; card.dataset.mode = m;
    $$(".ad-modes button", card).forEach((bt) => { const on = bt.dataset.mode === m; bt.classList.toggle("on", on); bt.setAttribute("aria-checked", on); });
  }
  $$(".ad-modes button", card).forEach((bt) => bt.addEventListener("click", () => { auto.stop(); setMode(bt.dataset.mode); }));
  $$(".ad-files button", card).forEach((bt) => bt.addEventListener("click", () => { auto.stop(); load(bt.dataset.art); }));
  op.addEventListener("input", () => { auto.stop(); view.style.setProperty("--op", op.value / 100); });
  let dragging = false;
  const fromEvent = (e) => { const r = view.getBoundingClientRect(); setPos(((e.clientX - r.left) / r.width) * 100); };
  view.addEventListener("pointerdown", (e) => {
    if (mode !== "swipe") return;
    auto.stop(); dragging = true; handle.classList.add("drag");
    view.setPointerCapture(e.pointerId); fromEvent(e); e.preventDefault();
  });
  view.addEventListener("pointermove", (e) => { if (dragging) fromEvent(e); });
  const end = () => { dragging = false; handle.classList.remove("drag"); };
  view.addEventListener("pointerup", end); view.addEventListener("pointercancel", end);
  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 10 : 2;
    const k = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step }[e.key];
    if (k) { auto.stop(); setPos(pos + k); e.preventDefault(); }
    if (e.key === "Home") { setPos(0); e.preventDefault(); }
    if (e.key === "End") { setPos(100); e.preventDefault(); }
  });
  setMode("swipe"); setPos(50);
  load("sign");
  view.style.setProperty("--op", op.value / 100);
  // Once on screen, the line sweeps across to show what it does.
  const sweep = (to, ms, t) => new Promise((res, rej) => {
    const from = pos, t0 = performance.now();
    const tick = (now) => {
      if (!t.alive) return rej(new Error("stop"));
      const p = clamp((now - t0) / ms, 0, 1), e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      setPos(from + (to - from) * e);
      p < 1 ? requestAnimationFrame(tick) : res();
    };
    requestAnimationFrame(tick);
  });
  const auto = autoplay(card, async (t) => {
    await wait(500, t);
    await sweep(22, 1100, t); await wait(250, t);
    await sweep(78, 1500, t); await wait(250, t);
    await sweep(50, 1000, t);
    await wait(1600, t);
    setMode("pixels");
    await wait(3200, t);
    setMode("swipe");
    auto.stop();
  }, 0.45);
}
