/* =========================================================
   Colour themes: the app's Themes window. The themes that
   come with Tributary, and ones made here by changing their
   colours, on a small window and, with the switch, on this
   page. The app takes them as text or as a file.
   ========================================================= */
import { RM, $, $$, esc, el, autoplay, wait } from "./common.js";
import { accentsOf, BUILT_IN, builtIn, builtInLook, MAIN_COLOURS, ownLook, themeFileName, themeText, unusedName } from "./app-themes.js";
import { buildScene, chip, paintScene } from "./theme-scene.js";
import { wear } from "./page-theme.js";

const NAMES = { background: "Background", text: "Text", accent: "Accent", added: "Added and passed", removed: "Removed and failed", warnings: "Warnings" };
const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const PALETTE = icon('<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-.9 2-1.9 0-1.4-1-1.6-1-2.7 0-.9.7-1.4 1.6-1.4H17a3.5 3.5 0 0 0 3.5-3.5c0-4.3-3.8-7.5-8.5-7.5Z"/><circle cx="7.8" cy="11.5" r=".6"/><circle cx="10.5" cy="7.8" r=".6"/><circle cx="15" cy="8.2" r=".6"/>');
const SHARE = icon('<path d="M12 15V4M8 7.5 12 3.5l4 4M6 11.5H5v9h14v-9h-1"/>');
const COPY = icon('<rect x="8.5" y="8.5" width="11" height="12" rx="2"/><path d="M15.5 8.5v-3a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>');
const SAVE = icon('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>');

const fullName = ({ by, name }) => (by ? `${by} ${name}` : name);

const HTML = `<div class="demo-bar">
    <span class="win"><i></i><i></i><i></i></span><span class="demo-title">${PALETTE}Themes</span>
    <button type="button" class="sm-switch th-page" role="switch" aria-checked="false"><span class="sm-track"><span class="sm-thumb"></span></span><span>Use it on this page</span></button>
  </div>
  <div class="th-body">
    <div class="th-list" role="group" aria-label="Themes"></div>
    <div class="th-prev"><div class="sc" role="img" aria-label="A small Tributary in the chosen theme"></div></div>
    <div class="th-edit">
      <div class="th-name">
        <b></b><input type="text" maxlength="40" spellcheck="false" autocomplete="off" aria-label="The theme's name">
        <span class="th-share">
          <button type="button" class="btn-s" aria-haspopup="menu" aria-expanded="false">${SHARE}<span class="t">Share</span></button>
          <span class="menu" role="menu"><button type="button" class="mi" role="menuitem" data-share="text">${COPY}<span>Copy as text</span></button><button type="button" class="mi" role="menuitem" data-share="file">${SAVE}<span>Export to a file</span></button></span>
        </span>
        <small><span></span><button type="button" class="th-del">Delete</button></small>
      </div>
      <h4>Main colours</h4>
      <div class="th-cols">${MAIN_COLOURS.map(({ id }) => `<label class="th-col" data-main="${id}"><input type="color"><span>${NAMES[id]}</span><code></code></label>`).join("")}</div>
      <h4>Accents that go with it</h4>
      <div class="th-accs" role="group" aria-label="Accents that go with it"></div>
      <p class="th-said" role="status"></p>
    </div>
  </div>`;

export function initThemes() {
  const th = $("#th");
  if (!th) return;
  th.innerHTML = HTML;
  const list = $(".th-list", th), scene = $(".sc", th), edit = $(".th-edit", th), onPage = $(".th-page", th), said = $(".th-said", th);
  const name = $(".th-name b", th), nameBox = $(".th-name input", th), from = $(".th-name small span", th), del = $(".th-del", th);
  const share = $(".th-share", th), shareBtn = $(".btn-s", share), shareMenu = $(".menu", share), accents = $(".th-accs", th);
  buildScene(scene);

  /** The themes made here, as the app saves them. */
  let yours = [];
  let made = 0;
  let chosen = "catppuccin-mocha";
  const own = () => yours.find((theme) => theme.id === chosen);
  const start = () => own()?.start ?? chosen;
  const lookOf = (id) => {
    const mine = yours.find((theme) => theme.id === id);
    return mine ? ownLook(mine) : builtInLook(id, undefined, "green-red");
  };

  /* ---- What it shows ---- */
  function item({ id, name: words, by }, heading) {
    const b = el("button", "th-it", `${chip(lookOf(id))}<span><span class="th-it-name">${esc(words)}</span>${by ? `<small>${by}</small>` : ""}</span>`, heading);
    b.type = "button";
    b.dataset.id = id;
    b.addEventListener("click", () => { auto.stop(); choose(id); });
  }
  const group = (words) => el("div", "th-group", `<h4>${words}</h4>`, list);
  const groups = { light: group("Light"), dark: group("Dark"), yours: group("Yours") };
  BUILT_IN.forEach((theme) => item(theme, theme.dark ? groups.dark : groups.light));
  const none = el("p", null, "Change a colour to make one.", groups.yours);
  function listYours() {
    $$(".th-it", groups.yours).forEach((b) => b.remove());
    yours.forEach((theme) => item(theme, groups.yours));
    none.hidden = yours.length > 0;
  }
  /** Scrolls the list, and never the page, to the chosen theme. */
  function find() {
    const b = $(`[data-id="${chosen}"]`, list), room = 12;
    const place = (at, size, from, shown) => (at - room < from ? at - room : at + size + room > from + shown ? at + size + room - shown : from);
    list.scrollTo({ left: place(b.offsetLeft, b.offsetWidth, list.scrollLeft, list.clientWidth), top: place(b.offsetTop, b.offsetHeight, list.scrollTop, list.clientHeight), behavior: RM ? "auto" : "smooth" });
  }
  /** `now` while a colour is dragged: the page follows without fading. */
  function show(now) {
    const look = lookOf(chosen), mine = own(), base = builtIn(start());
    $$(".th-it", list).forEach((b) => { b.classList.toggle("on", b.dataset.id === chosen); b.setAttribute("aria-pressed", b.dataset.id === chosen); });
    paintScene(scene, look);
    edit.classList.toggle("own", !!mine);
    name.textContent = fullName(base);
    if (mine && nameBox !== document.activeElement) nameBox.value = mine.name;
    from.textContent = mine ? `Started from ${fullName(base)}` : "Change a colour to make it yours.";
    MAIN_COLOURS.forEach(({ id, role }) => {
      const row = $(`[data-main="${id}"]`, edit), colour = look.roles[role];
      row.classList.toggle("changed", !!mine?.main[id]);
      $("input", row).value = colour;
      $("code", row).textContent = colour;
    });
    if (accents.dataset.of !== base.id) {
      accents.dataset.of = base.id;
      accents.replaceChildren();
      accentsOf(base.id).forEach(({ name: words, color }) => {
        const b = el("button", null, null, accents);
        b.type = "button";
        b.title = words;
        b.dataset.colour = color;
        b.setAttribute("aria-label", words);
        b.style.setProperty("--a", color);
        b.addEventListener("click", () => { auto.stop(); change("accent", color); });
      });
    }
    $$("button", accents).forEach((b) => { const on = b.dataset.colour === look.roles["--accent"]; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
    if (mine) $(`[data-id="${chosen}"] svg`, list).outerHTML = chip(look);
    if (onPage.getAttribute("aria-checked") === "true") wear(look, now);
  }

  /* ---- What it does ---- */
  function choose(id) {
    if (id !== chosen) said.textContent = "";
    chosen = id;
    openShare(false);
    show();
    find();
  }
  /** Changes one of the main colours: a theme that comes with Tributary is copied first, as the app does. */
  function change(id, colour, now) {
    if (!own()) {
      const base = chosen;
      chosen = `own-${++made}`;
      yours.push({ id: chosen, name: unusedName(`My ${builtIn(base).name}`, yours), start: base, main: {}, set: {}, aside: [] });
      listYours();
      find();
    }
    own().main[id] = colour;
    show(now);
  }
  function remove(id) {
    const { start: base } = yours.find((theme) => theme.id === id);
    yours = yours.filter((theme) => theme.id !== id);
    listYours();
    if (chosen === id) choose(base);
  }
  const say = (html) => { said.innerHTML = html; };
  function openShare(on) {
    shareMenu.classList.toggle("open", on);
    shareBtn.setAttribute("aria-expanded", on);
  }
  const SHARED = {
    text(theme) {
      const text = themeText(theme);
      const done = navigator.clipboard?.writeText ? navigator.clipboard.writeText(text) : Promise.reject(new Error("no clipboard"));
      done.then(
        () => say("Copied. In Tributary, open <b>View → Themes…</b> and choose <b>Import…</b>, then <b>From text…</b>."),
        () => say("This browser didn't let the page copy it. Use <b>Export to a file</b> instead."),
      );
    },
    file(theme) {
      const file = themeFileName(theme.name), link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([themeText(theme)], { type: "application/octet-stream" }));
      link.download = file;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      say(`Saved as <b>${esc(file)}</b>. Drop it on Tributary's window to add it.`);
    },
  };

  /* ---- The visitor's own clicks ---- */
  onPage.addEventListener("click", () => {
    auto.stop();
    const on = onPage.getAttribute("aria-checked") !== "true";
    onPage.setAttribute("aria-checked", on);
    wear(on ? lookOf(chosen) : null);
  });
  // Dragging in a colour's picker sends many: one a frame is enough.
  let waiting = null;
  $$(".th-col input", edit).forEach((input) => {
    const { main } = input.parentNode.dataset;
    input.addEventListener("click", () => auto.stop());
    input.addEventListener("input", () => {
      auto.stop();
      if (!waiting) requestAnimationFrame(() => { const [id, colour] = waiting; waiting = null; change(id, colour, true); });
      waiting = [main, input.value];
    });
  });
  nameBox.addEventListener("input", () => {
    auto.stop();
    own().name = nameBox.value;
    $(`[data-id="${chosen}"] .th-it-name`, list).textContent = nameBox.value;
  });
  // A theme needs a name.
  nameBox.addEventListener("blur", () => {
    const mine = own();
    if (!mine || mine.name.trim()) return;
    mine.name = unusedName(`My ${builtIn(mine.start).name}`, yours.filter((theme) => theme !== mine));
    listYours();
    show();
  });
  nameBox.addEventListener("keydown", (e) => { if (e.key === "Enter") nameBox.blur(); });
  del.addEventListener("click", () => {
    auto.stop();
    remove(chosen);
    $(`[data-id="${chosen}"]`, list).focus({ preventScroll: true });
  });
  shareBtn.addEventListener("click", () => {
    auto.stop();
    const on = !shareMenu.classList.contains("open");
    openShare(on);
    if (on) $("button", shareMenu).focus({ preventScroll: true });
  });
  $$("[data-share]", shareMenu).forEach((b) => b.addEventListener("click", () => {
    openShare(false);
    shareBtn.focus({ preventScroll: true });
    SHARED[b.dataset.share](own());
  }));
  document.addEventListener("click", (e) => { if (!share.contains(e.target)) openShare(false); });
  share.addEventListener("keydown", (e) => {
    if (!shareMenu.classList.contains("open")) return;
    if (e.key === "Escape") { openShare(false); shareBtn.focus({ preventScroll: true }); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const [first, second] = $$("button", shareMenu);
    (document.activeElement === first ? second : first).focus({ preventScroll: true });
  });
  choose(chosen);

  /* ---- By itself: a few themes, then one of its own ---- */
  let its = null;
  const auto = autoplay(th, async (t) => {
    if (its) { remove(its); its = null; }
    for (;;) {
      for (const id of ["catppuccin-latte", "tributary-dark", "catppuccin-macchiato", "catppuccin-mocha"]) {
        await wait(2300, t);
        choose(id);
      }
      await wait(2300, t);
      change("accent", accentsOf("catppuccin-mocha")[4].color);
      its = chosen;
      await wait(1500, t);
      change("background", "#10241f");
      await wait(1500, t);
      change("text", "#f3ead7");
      await wait(3400, t);
      remove(its);
      its = null;
    }
  }, 0.35);
}
