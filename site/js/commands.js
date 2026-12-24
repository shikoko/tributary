/* =========================================================
   Custom commands: a branch's menu, its Custom commands, a
   command that asks first, and what it prints in Activity.
   ========================================================= */
import { RM, $, $$, esc, el, autoplay, wait, ICON } from "./common.js";
import { miniRow, pill } from "./rows.js";

/** The commits, and the branch whose label opens the menu. */
const ROWS = [
  { lane: "--l1", label: pill("main", "--l1", true), words: "Prepare the 0.3 release notes", when: "2 days ago" },
  { lane: "--l2", sel: true, label: '<button type="button" class="mini-pill" id="cc-label" style="--c: var(--l2)" aria-haspopup="menu" aria-expanded="false" aria-controls="cc-menu">feature/sync</button>', words: "Sync notebooks between devices", when: "2 days ago" },
  { lane: "--l2", words: "Keep the sync running in the background", when: "3 days ago" },
  { lane: "--l3", label: pill("feature/themes", "--l3"), words: "High-contrast theme", when: "3 days ago" },
  { lane: "--l1", words: "Fix the note counter in the sidebar", when: "4 days ago" },
  { lane: "--l1", words: "Add a theme picker", when: "4 days ago" },
  { lane: "--l1", label: pill("v0.2.8", "--l5"), words: "Speed up opening large notebooks", when: "5 days ago" },
];

export function initCommands() {
  const cc = $("#cc");
  if (!cc) return;
  $("#cc-rows").innerHTML = ROWS.map(miniRow).join("");
  const label = $("#cc-label"), menu = $("#cc-menu"), group = $("#cc-group"), sub = $("#cc-sub");
  const ask = $("#cc-ask"), runBtn = $("#cc-run"), cancel = $("#cc-cancel"), last = $("#cc-last"), log = $("#cc-log"), tryBtn = $("#cc-try");
  const CMDS = {
    deploy: {
      name: "Deploy to staging", line: "./tools/deploy.sh staging feature/sync", asks: true,
      out: ["Deploying feature/sync to staging", "Building the notebook app…", "  built 38 files in 2.4 s", "Uploading to staging.notebook.example.com…", "  uploaded 38 files", "Done: staging runs feature/sync at 4be1c07"],
    },
    build: {
      name: "Open the build page", line: "./tools/open-build.sh feature/sync", asks: false,
      out: ["Opening https://builds.example.com/notebook/feature/sync"],
    },
  };
  const item = (k) => $(`[data-cmd="${k}"]`, sub);
  const light = (it) => { $$(".mi.on", cc).forEach((m) => m !== group && m.classList.remove("on")); if (it) it.classList.add("on"); };
  function openSub(on) {
    sub.classList.toggle("open", on);
    group.classList.toggle("on", on);
    group.setAttribute("aria-expanded", on);
    if (!on) light(null);
  }
  function openMenu(on) {
    menu.classList.toggle("open", on);
    label.setAttribute("aria-expanded", on);
    if (!on) openSub(false);
  }
  function openAsk(on) { ask.classList.toggle("open", on); }
  let runs = 0;
  const sleep = (ms) => new Promise((res) => setTimeout(res, RM ? 0 : ms));
  function status(c, state) {
    last.innerHTML = `<span class="${state}">${state === "ok" ? ICON.check : ICON.spin}</span><b>${esc(c.name)}</b><code>${esc(c.line)}</code>`;
  }
  async function run(key, t) {
    const c = CMDS[key], me = ++runs;
    status(c, "busy");
    log.innerHTML = "";
    for (const line of c.out) {
      const ms = line.startsWith("  ") ? 380 : 620;
      if (t) await wait(ms, t); else await sleep(ms);
      if (me !== runs) return;
      el("span", null, esc(line), log);
    }
    status(c, "ok");
  }
  function choose(key) {
    openMenu(false);
    if (CMDS[key].asks) { openAsk(true); runBtn.focus({ preventScroll: true }); }
    else run(key);
  }
  // The visitor's own clicks.
  const toggleMenu = () => { auto.stop(); openAsk(false); openMenu(!menu.classList.contains("open")); if (menu.classList.contains("open")) group.focus({ preventScroll: true }); };
  label.addEventListener("click", (e) => { e.stopPropagation(); toggleMenu(); });
  if (tryBtn) tryBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleMenu(); });
  // Pointing at it opens it already, so a click only ever opens it.
  group.addEventListener("click", (e) => { e.stopPropagation(); auto.stop(); openSub(true); item("deploy").focus({ preventScroll: true }); });
  group.addEventListener("mouseenter", () => { if (menu.classList.contains("open")) openSub(true); });
  $$("[data-cmd]", sub).forEach((b) => {
    b.addEventListener("click", (e) => { e.stopPropagation(); auto.stop(); choose(b.dataset.cmd); });
    b.addEventListener("mouseenter", () => light(b));
  });
  cancel.addEventListener("click", () => { auto.stop(); openAsk(false); label.focus({ preventScroll: true }); });
  runBtn.addEventListener("click", () => { auto.stop(); openAsk(false); run("deploy"); });
  cc.addEventListener("click", (e) => { if (!e.target.closest(".menu")) openMenu(false); });
  cc.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (ask.classList.contains("open")) openAsk(false);
    else if (sub.classList.contains("open")) { openSub(false); group.focus({ preventScroll: true }); return; }
    else openMenu(false);
    label.focus({ preventScroll: true });
  });
  // What ran last, before the visitor came.
  status(CMDS.build, "ok");
  CMDS.build.out.forEach((line) => el("span", null, esc(line), log));
  const press = async (b, t) => { b.classList.remove("press"); void b.offsetWidth; b.classList.add("press"); await wait(160, t); b.classList.remove("press"); };
  const auto = autoplay(cc, async (t) => {
    for (;;) {
      openAsk(false); openMenu(false);
      await wait(1300, t);
      openMenu(true);
      await wait(800, t);
      light(group); openSub(true);
      await wait(700, t);
      light(item("deploy"));
      await wait(700, t);
      openMenu(false); openAsk(true);
      await wait(1500, t);
      await press(runBtn, t);
      openAsk(false);
      await run("deploy", t);
      await wait(3200, t);
      openMenu(true);
      await wait(700, t);
      light(group); openSub(true);
      await wait(600, t);
      light(item("build"));
      await wait(700, t);
      openMenu(false);
      await run("build", t);
      await wait(3200, t);
    }
  }, 0.35);
}
