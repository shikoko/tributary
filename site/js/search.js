/* =========================================================
   6. Search: one box, results grouped by kind.
   ========================================================= */
import { RM, $, $$, esc, autoplay, wait, PEOPLE, ICON } from "./common.js";
import { ua } from "./page.js";

export function initSearch() {
  const card = $("#sr"), input = $("#sr-input"), out = $("#sr-results"), box = $(".sr-box", card);
  const KINDS = [
    ["msg", "Commit messages", ICON.commit, "var(--l1)"],
    ["branch", "Branches", ICON.branch, "var(--l4)"],
    ["file", "Files", ICON.file, "var(--l3)"],
    ["code", "Code", ICON.code, "var(--l5)"],
  ];
  const DATA = {
    msg: [
      ["Sync notes between devices", "SO", "7d1e750"], ["Send sync changes in small batches", "SO", "3fa2c19"], ["Resolve conflicting edits on sync", "DR", "9b0e4d1"],
      ["Document the sync protocol", "DR", "58454c0"], ["Merge pull request #24 from feature/sync", "MC", "10e5fbb"], ["Make the door creak", "TP", "4e1d9a2"],
      ["Oil the door hinge", "TP", "2c7a8f0"], ["A slower door with a longer creak", "RB", "bfb8db5"], ["Record the tavern door, and model a stool", "TP", "87ad21a"],
      ["Paint the tavern sign", "RB", "a6e1581"], ["Sign: paint a mug of ale next to the mark", "RB", "94bc0a2"], ["Add a theme picker", "MC", "6c1f2e8"],
      ["High-contrast theme", "MC", "e3b9a71"], ["Speed up opening large notebooks", "PN", "1b444ad"], ["Fix the note counter in the sidebar", "LF", "5a91950"],
      ["Export a notebook as a PDF", "SO", "0f8c3d6"],
    ],
    branch: [["main", "you are here"], ["feature/sync", "merged"], ["origin/feature/sync", "on origin"], ["fix/door", "2 ahead"], ["art/tavern-sign", "merged"], ["feature/themes", "#20"], ["feature/export-pdf", "#21"]],
    file: [
      ["src/sync/client.ts", "12 KB"], ["src/sync/protocol.ts", "8 KB"], ["docs/sync.md", "4 KB"], ["Content/Audio/DoorCreak.wav", "48 MB"], ["Content/Cinematics/DoorOpen.webm", "688 MB"],
      ["Content/Textures/TavernSign.psd", "192 KB"], ["Content/Maps/Tavern.umap", "1.2 GB"], ["src/theme/picker.tsx", "6 KB"], ["src/theme/high-contrast.css", "3 KB"],
    ],
    code: [
      ["export async function syncNotebook(id: string) {", "src/sync/client.ts:42"], ["const SYNC_BATCH_SIZE = 64;", "src/sync/protocol.ts:8"], ["await syncNotebook(notebook.id);", "src/app/save.ts:117"],
      ["Door->Creak->Play(); // door_creak.wav", "Source/Tavern/Door.cpp:58"], ["const door = world.spawn(\"BP_Door\");", "src/levels/tavern.ts:31"], ["export function ThemePicker() {", "src/theme/picker.tsx:12"],
      ["applyTheme(theme, { contrast: \"high\" });", "src/theme/apply.ts:30"], ["const sign = load(\"T_TavernSign\");", "src/levels/tavern.ts:44"], ["return exportPdf(notebook, { pageSize: \"A4\" });", "src/export/pdf.ts:19"],
    ],
  };
  const mark = (text, q) => {
    if (!q) return esc(text);
    const i = text.toLowerCase().indexOf(q);
    if (i < 0) return esc(text);
    return esc(text.slice(0, i)) + "<mark>" + esc(text.slice(i, i + q.length)) + "</mark>" + mark(text.slice(i + q.length), q);
  };
  const codeHtml = (text, q) => {
    const re = /\b(export|async|function|const|await|return)\b|([A-Za-z_]\w*)(?=\()/g;
    let out = "", last = 0, m;
    while ((m = re.exec(text))) {
      out += mark(text.slice(last, m.index), q);
      out += `<span class="${m[1] ? "kw" : "fn"}">${mark(m[0], q)}</span>`;
      last = m.index + m[0].length;
    }
    return out + mark(text.slice(last), q);
  };
  let lastKey = null;
  function search(raw) {
    const q = raw.trim().toLowerCase();
    if (!q) {
      lastKey = null;
      out.innerHTML = `<div class="sr-empty">Search ${DATA.msg.length} commits, ${DATA.branch.length} branches, ${DATA.file.length} files and their code.</div>`;
      return;
    }
    const hits = {};
    KINDS.forEach(([k]) => (hits[k] = DATA[k].filter((row) => row[0].toLowerCase().includes(q))));
    const key = q + "|" + KINDS.map(([k]) => hits[k].length).join(",");
    const fresh = key.split("|")[1] !== (lastKey || "").split("|")[1];
    lastKey = key;
    let html = "", i = 0, first = true;
    KINDS.forEach(([k, name, ic, col]) => {
      const rows = hits[k];
      if (!rows.length) return;
      html += `<div class="sr-group"><div class="sr-gh" style="--k:${col}"><span class="k">${ic}</span>${name}<span class="n">${rows.length}</span></div>`;
      rows.slice(0, k === "msg" ? 3 : 2).forEach((row) => {
        let t;
        if (k === "msg") t = `<span class="sr-t">${mark(row[0], q)}</span><span class="m">${PEOPLE[row[1]][0].split(" ")[0]} · ${row[2]}</span>`;
        else if (k === "branch") t = `<span class="sr-t mono">${mark(row[0], q)}</span><span class="m">${row[1]}</span>`;
        else if (k === "file") { const s = row[0].lastIndexOf("/"); t = `<span class="sr-t mono">${mark(row[0].slice(s + 1), q)}<small>${mark(row[0].slice(0, s), q)}</small></span><span class="m">${row[1]}</span>`; }
        else t = `<span class="sr-t code">${codeHtml(row[0], q)}</span><span class="m">${row[1]}</span>`;
        html += `<div class="sr-item${first ? " top" : ""}" style="--i:${fresh ? i++ : 0}">${t}</div>`;
        first = false;
      });
      html += "</div>";
    });
    out.innerHTML = html || `<div class="sr-empty">Nothing matches “${esc(raw.trim())}”.</div>`;
    if (!fresh) $$(".sr-item", out).forEach((n) => (n.style.animation = "none"));
  }
  input.addEventListener("input", () => search(input.value));
  input.addEventListener("focus", () => auto.stop());
  $$(".try .q[data-q]").forEach((b) => b.addEventListener("click", () => { auto.stop(); input.value = b.dataset.q; search(input.value); input.focus(); }));
  addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      const r = card.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) { e.preventDefault(); input.focus(); }
    }
  });
  if (/Mac/.test(ua)) $(".sr-kbd", card).textContent = "⌘K";
  // Each query it types, and each suggested one, finds something of every kind.
  const everyKind = (q) => KINDS.every(([k]) => DATA[k].some((row) => row[0].toLowerCase().includes(q)));
  const QUERIES = ["sync", "door", "tavern", "theme"].filter(everyKind);
  $$(".try .q[data-q]").forEach((b) => { if (!everyKind(b.dataset.q)) console.warn("A suggested search finds too little: " + b.dataset.q); });
  if (RM) { input.value = "sync"; search("sync"); } else search("");
  const auto = autoplay(card, async (t) => {
    for (let k = 0; ; k++) {
      const q = QUERIES[k % QUERIES.length];
      box.classList.add("typing");
      for (const ch of q) { input.value += ch; search(input.value); await wait(110 + Math.random() * 90, t); }
      box.classList.remove("typing");
      await wait(3000, t);
      box.classList.add("typing");
      while (input.value) { input.value = input.value.slice(0, -1); search(input.value); await wait(45, t); }
      box.classList.remove("typing");
      await wait(500, t);
    }
  }, 0.4);
}
