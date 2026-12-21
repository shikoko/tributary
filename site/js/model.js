/* =========================================================
   3b. Models: the demo's stool (tools/preview/demo.mjs), before
       and after it got a back, in two views that turn together.
       Drawn with a small z-buffer, so what's behind stays behind
       at every angle.
   ========================================================= */
import { $, clamp, autoplay, avatar } from "./common.js";

function stoolParts(back) {
  const legs = [-0.35, 0.35].flatMap((x) => [-0.35, 0.35].map((z) => [x, 0.4, z, 0.08, 0.8, 0.08]));
  const parts = [[0, 0.84, 0, 0.9, 0.08, 0.9], ...legs];
  if (back) parts.push([0, 1.35, -0.41, 0.9, 0.9, 0.08], [-0.35, 1.05, -0.41, 0.08, 0.5, 0.08], [0.35, 1.05, -0.41, 0.08, 0.5, 0.08]);
  return parts;
}
const BOX_FACES = [
  [[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
  [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]],
  [[0, 1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]],
  [[0, -1, 0], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]]],
  [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
  [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
];
function modelOf(parts) {
  const faces = [];
  parts.forEach(([x, y, z, w, h, d]) => BOX_FACES.forEach(([n, cs]) => faces.push({ n, pts: cs.map(([a, b, c]) => [x + (a * w) / 2, y + (b * h) / 2, z + (c * d) / 2]) })));
  const all = faces.flatMap((f) => f.pts), min = [0, 1, 2].map((k) => Math.min(...all.map((p) => p[k]))), max = [0, 1, 2].map((k) => Math.max(...all.map((p) => p[k])));
  const size = max.map((v, k) => +(v - min[k]).toFixed(2));
  return { faces, all, stats: { Meshes: 1, Vertices: faces.length * 4, Triangles: faces.length * 2, Materials: 1, Size: size.map(String).join(" × ") } };
}
/** Colours packed for a Uint32Array over ImageData (little-endian: ABGR). */
const pack = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

export function initModel() {
  const card = $("#md"), A = $("#md-a"), B = $("#md-b"), wire = $("#md-wire"), stats = $("#md-stats"), who = $("#md-who");
  if (!card) return;
  const models = [modelOf(stoolParts(false)), modelOf(stoolParts(true))];
  const keys = Object.keys(models[0].stats);
  stats.innerHTML = `<thead><tr><th></th><td>Before</td><td>After</td></tr></thead><tbody>${keys.map((k) => {
    const [a, b] = models.map((m) => m.stats[k]);
    return `<tr><th>${k}</th><td>${a}</td><td${String(a) === String(b) ? "" : ' class="ch"'}>${b}</td></tr>`;
  }).join("")}</tbody>`;
  who.innerHTML = `${avatar("RB")}<span><b>Rosa Bell</b> · A slower door with a longer creak, and a stool with a back</span>`;
  // Both views are framed by the larger model's bounding sphere, so they share one scale,
  // and the sphere looks the same from every side: nothing leaves the view as it turns.
  const pts = models.flatMap((m) => m.all);
  const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])));
  const centre = lo.map((v, k) => (v + hi[k]) / 2);
  const RADIUS = Math.max(...pts.map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2])));
  const DIST = RADIUS * 3.4, MARGIN = 0.12;
  let yaw = -0.7, pitch = 0.36;
  const BASE = [205, 172, 138];
  const LIGHT = (() => { const v = [0.45, 0.8, 0.55], l = Math.hypot(...v); return v.map((c) => c / l); })();
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(...a); return a.map((c) => c / l); };
  const views = [A, B].map((canvas, i) => ({ canvas, model: models[i], off: document.createElement("canvas"), buf: null }));

  function camera(w, h) {
    const eye = [centre[0] + DIST * Math.cos(pitch) * Math.sin(yaw), centre[1] + DIST * Math.sin(pitch), centre[2] + DIST * Math.cos(pitch) * Math.cos(yaw)];
    const f = norm(sub(centre, eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
    // The sphere's outline is a circle of this radius on screen: (1 - 2 × margin) of the view.
    const focal = ((0.5 - MARGIN) * Math.min(w, h) * Math.sqrt(DIST * DIST - RADIUS * RADIUS)) / RADIUS;
    const cx = w / 2, cy = h / 2;
    const proj = (p) => { const v = sub(p, eye), z = dot(v, f); return [cx + (dot(v, r) * focal) / z, cy - (dot(v, u) * focal) / z, 1 / z]; };
    return { eye, proj };
  }
  // Fills a triangle of screen points [x, y, 1/z], nearest wins.
  function tri(s, a, b, c, col) {
    const { W, H, px, zb } = s;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const inv = 1 / area;
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const qx = x + 0.5;
        const w0 = ((b[0] - qx) * (c[1] - py) - (b[1] - py) * (c[0] - qx)) * inv;
        if (w0 < -1e-7) continue;
        const w1 = ((c[0] - qx) * (a[1] - py) - (c[1] - py) * (a[0] - qx)) * inv;
        if (w1 < -1e-7) continue;
        const w2 = 1 - w0 - w1;
        if (w2 < -1e-7) continue;
        const iz = w0 * a[2] + w1 * b[2] + w2 * c[2], i = y * W + x;
        if (iz > zb[i]) { zb[i] = iz; px[i] = col; }
      }
    }
  }
  // An edge, drawn where it's in front (or on) what's there, faintly where it's behind.
  function edge(s, a, b, col, behind) {
    const { W, H, px, zb } = s;
    const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    const t = s.thick;
    for (let k = 0; k <= n; k++) {
      const u = k / n, x = Math.floor(a[0] + dx * u - t / 2), y = Math.floor(a[1] + dy * u - t / 2), iz = a[2] + (b[2] - a[2]) * u;
      for (let oy = 0; oy < t; oy++) for (let ox = 0; ox < t; ox++) {
        const X = x + ox, Y = y + oy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const i = Y * W + X, seen = iz >= zb[i] * (1 - 0.004);
        if (seen === !behind) px[i] = col;
      }
    }
  }
  function draw(view) {
    const { canvas, model, off } = view;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    // Rendered a little larger than the canvas and scaled down, for smooth edges.
    const S = clamp(Math.sqrt(1.7e6 / (w * h)), 1, 2), W = Math.round(w * S), H = Math.round(h * S);
    if (!view.buf || view.buf.W !== W || view.buf.H !== H) {
      off.width = W; off.height = H;
      const img = off.getContext("2d").createImageData(W, H);
      view.buf = { W, H, img, px: new Uint32Array(img.data.buffer), zb: new Float32Array(W * H), thick: Math.max(1, Math.round(S * 1.25)) };
    }
    const s = view.buf, ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    const cam = camera(w, h);
    // The floor: a grid fading out, and the stool's soft shadow.
    ctx.lineWidth = dpr;
    for (let i = -6; i <= 6; i++) {
      const k = i * 0.25;
      [[[k, 0, -1.5], [k, 0, 1.5]], [[-1.5, 0, k], [1.5, 0, k]]].forEach(([a, b]) => {
        const pa = cam.proj(a), pb = cam.proj(b);
        ctx.strokeStyle = `rgba(255,255,255,${0.07 - Math.abs(i) * 0.008})`;
        ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke();
      });
    }
    const shadow = [[-0.55, 0, -0.55], [0.55, 0, -0.55], [0.55, 0, 0.55], [-0.55, 0, 0.55]].map(cam.proj);
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.filter = `blur(${8 * dpr}px)`;
    ctx.beginPath(); shadow.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fill();
    ctx.filter = "none";
    // The model, into the z-buffer: each face lit by how it faces the light.
    s.px.fill(0); s.zb.fill(0);
    const wf = wire.checked, scaled = (p) => [p[0] * S, p[1] * S, p[2]];
    const faces = model.faces.map((fc) => ({ fc, p: fc.pts.map((q) => scaled(cam.proj(q))), facing: dot(fc.n, sub(cam.eye, fc.pts[0])) > 0 }));
    faces.forEach(({ fc, p, facing }) => {
      if (!facing) return;
      let col;
      if (wf) col = pack(236, 214, 190, 18);
      else {
        const lit = 0.46 + 0.54 * Math.max(0, dot(fc.n, LIGHT)) - (fc.n[1] < 0 ? 0.08 : 0);
        col = pack(...BASE.map((c) => Math.round(clamp(c * lit, 0, 255))));
      }
      tri(s, p[0], p[1], p[2], col);
      tri(s, p[0], p[2], p[3], col);
    });
    if (wf) {
      // Every triangle's edges: behind first, faintly, then what's in view over them.
      const faint = pack(236, 214, 190, 60), bright = pack(240, 222, 200, 240);
      [true, false].forEach((behind) => faces.forEach(({ p }) => {
        [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2]].forEach(([i, j]) => edge(s, p[i], p[j], behind ? faint : bright, behind));
      }));
    }
    off.getContext("2d").putImageData(s.img, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(off, 0, 0, w, h);
  }
  const drawBoth = () => { views.forEach(draw); card.dataset.yaw = (((yaw * 180) / Math.PI) % 360).toFixed(2); };
  let dragging = null;
  [A, B].forEach((cv) => {
    cv.addEventListener("pointerdown", (e) => { auto.stop(); dragging = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); cv.classList.add("drag"); e.preventDefault(); });
    cv.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      yaw -= (e.clientX - dragging.x) * 0.011;
      pitch = clamp(pitch + (e.clientY - dragging.y) * 0.008, 0.08, 1.15);
      dragging = { x: e.clientX, y: e.clientY };
      drawBoth();
    });
    const end = () => { dragging = null; cv.classList.remove("drag"); };
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
    cv.tabIndex = 0;
    cv.addEventListener("keydown", (e) => {
      const k = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, -0.08], ArrowDown: [0, 0.08] }[e.key];
      if (!k) return;
      auto.stop(); yaw += k[0]; pitch = clamp(pitch + k[1], 0.08, 1.15); drawBoth(); e.preventDefault();
    });
  });
  wire.addEventListener("change", () => { auto.stop(); drawBoth(); });
  addEventListener("resize", drawBoth);
  drawBoth();
  // On screen, they turn slowly together until you take hold of one.
  const auto = autoplay(card, async (t) => {
    let lastT = performance.now();
    for (;;) {
      await new Promise((res) => requestAnimationFrame(res));
      if (!t.alive) throw new Error("stop");
      const now = performance.now();
      yaw += Math.min(0.05, (now - lastT) / 1000) * 0.45; lastT = now;
      drawBoth();
    }
  }, 0.25);
}
