/* =========================================================
   Identities: Work and Personal, each with its own name,
   email, signing key, SSH key and accounts. The status bar
   says which one a repository uses, and switches it.
   ========================================================= */
import { RM, $, esc, el, autoplay, wait } from "./common.js";
import { miniRow, pill } from "./rows.js";

const ROWS = [
  { lane: "--l1", sel: true, label: pill("main", "--l1", true), words: "Prepare the 0.3 release notes" },
  { lane: "--l1", words: "Use the editor kit's faster rendering" },
  { lane: "--l5", label: pill("…/themes", "--l5"), words: "High-contrast theme" },
  { lane: "--l1", words: "Fix the note counter in the sidebar" },
  { lane: "--l5", words: "Add a theme picker" },
];

export function initIdentities() {
  const idd = $("#idd"), card = $("#id-card"), menu = $("#id-menu"), chip = $("#id-chip");
  if (!idd) return;
  $("#id-rows").innerHTML = ROWS.map(miniRow).join("");
  const IDS = [
    {
      name: "Work", ini: "W", color: "var(--l4)",
      rows: [["Name", "Maya Chen"], ["Email", "maya@acme-studio.example"], ["Signing", "<code>SSH · id_ed25519_work</code>"], ["Pushes with", "<code>~/.ssh/id_ed25519_work</code>"], ["GitHub", "maya-acme"], ["GitLab", "maya.chen · gitlab.acme.example"]],
      caption: "maya@acme-studio.example · GitHub account maya-acme, which can push here",
    },
    {
      name: "Personal", ini: "P", color: "var(--l2)",
      rows: [["Name", "Maya Chen"], ["Email", "maya.chen@example.com"], ["Signing", "<code>SSH · id_ed25519</code>"], ["Pushes with", "<code>~/.ssh/id_ed25519</code>"], ["GitHub", "maya-chen"], ["Codeberg", "mayac"]],
      caption: "maya.chen@example.com · GitHub account maya-chen, which has no access to this repository",
    },
  ];
  const badge = (id, d) => `<span class="av" style="--a:${id.color};width:${d}px;height:${d}px;font-size:${Math.round(d * 0.5)}px"><span class="ini">${id.ini}</span></span>`;
  const TICK = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const items = IDS.map((id, i) => {
    const b = el("button", "mi", `<span class="tick"></span><span class="mi-two"><b>${esc(id.name)}</b><small>${esc(id.caption)}</small></span>`, menu);
    b.type = "button"; b.setAttribute("role", "menuitemradio");
    b.addEventListener("click", (e) => { e.stopPropagation(); auto.stop(); pick(i); openMenu(false); chip.focus({ preventScroll: true }); });
    b.addEventListener("mouseenter", () => light(b));
    return b;
  });
  el("hr", null, null, menu);
  el("div", "mi", '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c1.2-4 4-5.5 7.5-5.5s6.3 1.5 7.5 5.5"/></svg><span>New identity…</span>', menu).setAttribute("role", "presentation");
  el("div", "mi", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16Z"/></svg><span>Manage identities…</span>', menu).setAttribute("role", "presentation");
  const light = (it) => items.forEach((b) => b.classList.toggle("on", b === it));
  let cur = -1;
  function fill(i) {
    const id = IDS[i];
    card.innerHTML = `<h4>${badge(id, 20)}${esc(id.name)}</h4><dl>${id.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
  }
  function pick(i) {
    if (i === cur) return;
    const first = cur < 0;
    cur = i;
    const id = IDS[i];
    chip.innerHTML = `${badge(id, 18)}<span>${esc(id.name)}</span>`;
    chip.setAttribute("aria-label", `Identity: ${id.name}. Choose another`);
    items.forEach((b, j) => { b.setAttribute("aria-checked", j === i); $(".tick", b).outerHTML = j === i ? TICK : '<span class="tick"></span>'; });
    if (first || RM) { fill(i); return; }
    card.classList.add("swap");
    setTimeout(() => { fill(i); card.classList.remove("swap"); }, 200);
  }
  function openMenu(on) {
    menu.classList.toggle("open", on);
    chip.setAttribute("aria-expanded", on);
    if (!on) light(null);
  }
  chip.addEventListener("click", (e) => {
    e.stopPropagation(); auto.stop();
    const on = !menu.classList.contains("open");
    openMenu(on);
    if (on) items[cur].focus({ preventScroll: true });
  });
  idd.addEventListener("click", (e) => { if (!e.target.closest(".menu")) openMenu(false); });
  idd.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.classList.contains("open")) { openMenu(false); chip.focus({ preventScroll: true }); } });
  pick(0);
  const press = async (b, t) => { b.classList.remove("press"); void b.offsetWidth; b.classList.add("press"); await wait(160, t); b.classList.remove("press"); };
  const auto = autoplay(idd, async (t) => {
    for (;;) {
      await wait(1800, t);
      await press(chip, t); openMenu(true);
      await wait(900, t);
      const next = (cur + 1) % IDS.length;
      light(items[next]);
      await wait(1400, t);
      pick(next); openMenu(false);
      await wait(2600, t);
    }
  }, 0.35);
}
