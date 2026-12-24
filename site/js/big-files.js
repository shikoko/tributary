/* =========================================================
   4. Big files: Git LFS downloads, and locks.
   ========================================================= */
import { RM, $, el, onVisible, autoplay, wait, PEOPLE, ICON, avatar } from "./common.js";

export function initBigFiles() {
  const card = $("#lfs"), ul = $("#lfs-files"), head = $("#lfs-head"), left = $("#lfs-left"), bar = $("#lfs-bar"), total = $("#lfs-total");
  const FILES = [
    ["Tavern.umap", "Content/Maps", 1240, "var(--kind-levels)", ICON.map, 44],
    ["DoorOpen.webm", "Content/Cinematics", 688, "var(--l5)", ICON.film, 51],
    ["Barber.uasset", "Content/Characters", 412, "var(--kind-art)", ICON.cube, 39],
    ["T_TavernSign.tga", "Content/Textures", 96, "var(--l2)", ICON.image, 47],
    ["DoorCreak.wav", "Content/Audio", 48, "var(--kind-audio)", ICON.music, 42],
  ].map(([n, p, mb, k, ic, speed]) => ({ n, p, mb, k, ic, speed, got: 0 }));
  const SUM = FILES.reduce((s, f) => s + f.mb, 0);
  const size = (mb) => (mb >= 1000 ? (mb / 1024).toFixed(2) + " GB" : Math.round(mb) + " MB");
  const secs = (s) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.max(1, Math.round(s))} s`);
  total.textContent = `${FILES.length} files · ${size(SUM)}`;
  FILES.forEach((f) => {
    f.li = el("li", null, `<span class="fi">${f.ic}</span><span class="nm">${f.n}<span>${f.p}</span></span><span class="rt"></span><span class="bar"><i></i></span>`, ul);
    f.li.style.setProperty("--k", f.k);
    f.rt = $(".rt", f.li); f.bar = $(".bar i", f.li);
  });
  const PAR = 3, SCALE = 2.4;
  let elapsed = 0;
  function draw() {
    let got = 0;
    FILES.forEach((f) => {
      got += f.got;
      const done = f.got >= f.mb;
      f.li.classList.toggle("done", done);
      f.bar.style.width = (f.got / f.mb) * 100 + "%";
      if (done) { f.rt.className = "rt done"; f.rt.textContent = `✓ ${size(f.mb)}`; }
      else if (f.running) { f.rt.className = "rt"; f.rt.textContent = `${f.cur} MB/s · ${secs((f.mb - f.got) / f.cur)} left`; }
      else { f.rt.className = "rt"; f.rt.textContent = `Waiting · ${size(f.mb)}`; }
    });
    bar.style.width = (got / SUM) * 100 + "%";
    const nDone = FILES.filter((f) => f.got >= f.mb).length;
    if (nDone === FILES.length) { head.textContent = `All ${FILES.length} big files are here`; left.textContent = `in ${secs(elapsed)}`; }
    else {
      head.textContent = `Downloading ${FILES.length} big files · ${nDone} done`;
      const rate = FILES.filter((f) => f.running).reduce((s, f) => s + f.cur, 0) || 1;
      left.textContent = `${size(got)} of ${size(SUM)} · ${secs((SUM - got) / rate)} left`;
    }
  }
  function reset() { elapsed = 0; FILES.forEach((f) => { f.got = 0; f.running = false; }); draw(); }
  function finish() { FILES.forEach((f) => { f.got = f.mb; f.running = false; }); elapsed = 19; draw(); }
  function tick(dt) {
    elapsed += dt;
    let running = FILES.filter((f) => f.running && f.got < f.mb);
    FILES.forEach((f) => { if (running.length < PAR && !f.running && f.got < f.mb) { f.running = true; running.push(f); } });
    running.forEach((f) => {
      f.cur = Math.round(f.speed * (0.9 + Math.random() * 0.2));
      f.got = Math.min(f.mb, f.got + f.cur * dt);
      if (f.got >= f.mb) f.running = false;
    });
  }
  if (RM) finish(); else reset();
  autoplay(card, async (t) => {
    for (;;) {
      if (FILES.every((f) => f.got >= f.mb)) { await wait(3800, t); reset(); await wait(700, t); }
      while (FILES.some((f) => f.got < f.mb)) { await wait(160, t); tick(0.16 * SCALE); draw(); }
    }
  }, 0.35);

  // Locks.
  const lcard = $("#locks"), list = $("#lock-list"), note = $("#lock-note"), count = $("#lock-count");
  const ME = "me";
  const LOCKS = [
    ["Barber.uasset", "Content/Characters", "var(--kind-art)", ICON.cube, ME],
    ["Tavern.umap", "Content/Maps", "var(--kind-levels)", ICON.map, "RB"],
    ["MainMenu.uasset", "Content/UI", "var(--kind-art)", ICON.cube, "TP"],
    ["Chair.uasset", "Content/Props", "var(--kind-art)", ICON.cube, null],
    ["DoorCreak.wav", "Content/Audio", "var(--kind-audio)", ICON.music, null],
  ].map(([n, p, k, ic, by]) => ({ n, p, k, ic, by }));
  const DEFAULT_NOTE = `${ICON.info}<span>Nobody else can change a locked file until it's unlocked. Yours are unlocked when you submit them.</span>`;
  note.innerHTML = DEFAULT_NOTE;
  function lockCell(f) {
    if (!f.by) return `<button type="button" class="btn-s lock-btn">${ICON.lock}<span class="t">Lock</span></button>`;
    if (f.by === ME) return `<button type="button" class="lock-chip me" style="--a: var(--l1)" title="Unlock"><span class="av" style="--a: var(--l1)">${ICON.user}</span><span class="t">Locked by you</span></button>`;
    return `<span class="lock-chip" style="--a: ${PEOPLE[f.by][1]}">${avatar(f.by, 24)}<span class="t">Locked by ${PEOPLE[f.by][0].split(" ")[0]}</span></span>`;
  }
  function drawLocks() {
    list.innerHTML = "";
    LOCKS.forEach((f, i) => {
      const li = el("li", null, `<span class="fi">${f.ic}</span><span style="min-width:0"><div class="nm">${f.n}</div><div class="pt">${f.p}</div></span>${lockCell(f)}`, list);
      li.style.setProperty("--k", f.k);
      li.dataset.i = i;
      f.li = li;
    });
    count.textContent = `${LOCKS.filter((f) => f.by).length} locked`;
  }
  drawLocks();
  list.addEventListener("click", (e) => {
    const li = e.target.closest("li");
    if (!li) return;
    const f = LOCKS[li.dataset.i];
    if (e.target.closest(".lock-btn")) {
      f.by = ME; drawLocks();
      note.innerHTML = `${ICON.lock}<span>You locked <b>${f.n}</b>. Your team sees it at once.</span>`;
    } else if (e.target.closest(".lock-chip.me")) {
      f.by = null; drawLocks();
      note.innerHTML = `${ICON.unlock}<span>You unlocked <b>${f.n}</b>.</span>`;
    } else if (f.by && f.by !== ME) {
      const nm = PEOPLE[f.by][0];
      note.innerHTML = `${ICON.info}<span>${nm} is working on <b>${f.n}</b>. You can look at it, but ask ${nm.split(" ")[0]} before you change it.</span>`;
    }
  });
  if (!RM) {
    let remote = false;
    onVisible(lcard, () => {
      if (remote) return;
      remote = true;
      setTimeout(() => {
        const f = LOCKS[4];
        if (f.by) return;
        f.by = "DR"; drawLocks();
        f.li.classList.add("flash");
        note.innerHTML = `${ICON.lock}<span><b>Diego Ramos</b> just locked <b>${f.n}</b>.</span>`;
      }, 2600);
    }, null, 0.5);
  }
}
