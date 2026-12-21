/* =========================================================
   Forks: your forks on GitHub, GitLab, Bitbucket and Codeberg in one list,
   with a filter by site, how far each is behind its original,
   and Sync for one or all (the app's ForksView).
   ========================================================= */
import { RM, $, esc, el, autoplay, wait, ICON, avatar } from "./common.js";

export function initForks() {
  const fk = $("#fk"), listEl = $("#fk-list"), sum = $("#fk-sum"), allBtn = $("#fk-all"), filters = $("#fk-filters");
  const SITES = { gh: "GitHub", gl: "GitLab", bb: "Bitbucket", cb: "Codeberg" };
  const GH = '<svg viewBox="0 0 24 24" class="fk-gh"><path d="M12 2.2a9.9 9.9 0 0 0-3.13 19.3c.5.09.68-.21.68-.48v-1.7c-2.77.6-3.35-1.18-3.35-1.18-.45-1.15-1.11-1.46-1.11-1.46-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.89 1.52 2.34 1.08 2.9.83.1-.65.35-1.08.63-1.33-2.21-.25-4.54-1.1-4.54-4.93 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02a9.5 9.5 0 0 1 5 0c1.9-1.29 2.74-1.02 2.74-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.56 4.92.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A9.9 9.9 0 0 0 12 2.2Z"/></svg>';
  const FORKS = [
    { name: "lantern-ui", site: "gh", from: "lanternkit/lantern-ui", branch: "main", own: 2, behind: 41, upd: "Oct 9, 2026", auto: false,
      news: [["Keyboard focus rings on every control", "SO", "3 hours ago"], ["Dark tooltips", "PN", "yesterday"]] },
    { name: "pixel-fonts", site: "gh", from: "typeforge/pixel-fonts", branch: "trunk", own: 0, behind: 7, upd: "Nov 8, 2026", auto: false,
      news: [["Add the box-drawing characters", "LF", "today"], ["Kern the capital W", "DR", "4 days ago"]] },
    { name: "quill-docs", site: "gh", from: "quillworks/quill-docs", branch: "main", own: 3, behind: 0, upd: "Nov 24, 2026", auto: false, news: [] },
    { name: "tavern-assets", site: "gh", from: "riverstone-games/tavern-assets", branch: "main", own: 0, behind: 3, upd: "5 days ago", auto: true,
      news: [["Hang a lantern by the door", "RB", "2 days ago"]] },
    { name: "pixel-fonts", site: "gl", from: "typeforge/pixel-fonts", branch: "trunk", own: 0, behind: 2, upd: "Oct 29, 2026", auto: false,
      news: [["Add the box-drawing characters", "LF", "today"], ["Kern the capital W", "DR", "4 days ago"]] },
    { name: "river-shaders", site: "gl", from: "riverstone-games/river-shaders", branch: "main", own: 4, behind: 12, upd: "Sep 24, 2026", auto: false, merge: true,
      news: [["Foam on the river's edge", "LF", "yesterday"]] },
    { name: "tavern-sounds", site: "bb", from: "riverstone-games/tavern-sounds", branch: "main", own: 0, behind: 5, upd: "Nov 30, 2026", auto: false,
      news: [["Softer rain on the roof", "RB", "today"], ["Louder door creak", "TP", "2 days ago"]] },
    { name: "glyph-maps", site: "cb", from: "ferns/glyph-maps", branch: "main", own: 0, behind: 1, upd: "Nov 29, 2026", auto: true,
      news: [["Map the Greek letters", "TP", "today"]] },
  ];
  const MOST = 41;
  const state = FORKS.map((f) => ({ f, behind: f.behind, st: f.merge ? "merge" : f.behind ? "behind" : "ok", open: false }));
  let filter = "all";
  const shown = () => state.filter((s) => filter === "all" || s.f.site === filter);
  const bw = (n) => (n ? Math.max(8, Math.round(Math.sqrt(n / MOST) * 64)) : 0) + "px";
  const chip = (site) => `<span class="fk-site">${site === "gh" ? GH : ""}${SITES[site]}</span>`;
  // The filter: All, then each site with how many forks it has.
  const counts = { all: FORKS.length };
  FORKS.forEach((f) => (counts[f.site] = (counts[f.site] || 0) + 1));
  const fbtns = ["all", "gh", "gl", "bb", "cb"].map((k) => {
    const b = el("button", null, `${k === "all" ? "All" : SITES[k]} <span>${counts[k]}</span>`, filters);
    b.type = "button"; b.setAttribute("role", "radio"); b.dataset.k = k;
    b.addEventListener("click", () => { auto.stop(); setFilter(k); });
    return b;
  });
  function setFilter(k) {
    filter = k;
    fbtns.forEach((b) => { const on = b.dataset.k === k; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
    state.forEach((s) => (s.li.hidden = k !== "all" && s.f.site !== k));
    summary();
  }
  state.forEach((s, i) => {
    const li = el("li", "fk-item", null, listEl);
    li.innerHTML = `<div class="fk-row">
        <button type="button" class="fk-name" aria-expanded="false"><svg class="fk-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg><span class="fk-names"><span class="fk-line"><span class="fk-repo">${esc(s.f.name)}</span>${chip(s.f.site)}</span><span class="fk-from"><code>${esc(s.f.branch)}</code> from <b>${esc(s.f.from)}</b></span></span></button>
        <span class="fk-bars" role="img"><span class="fk-half own"><span class="fk-n"></span><i></i></span><span class="fk-mid"></span><span class="fk-half new"><i></i><span class="fk-n"></span></span></span>
        <span class="fk-upd">${esc(s.f.upd)}</span>
        <button type="button" class="fk-sw" role="switch" aria-checked="${s.f.auto}" aria-label="Sync ${esc(s.f.name)} by itself"><span></span></button>
        <span class="fk-act"></span>
      </div>
      <div class="fk-detail"><div class="fk-detail-in"></div></div>`;
    s.li = li;
    $(".fk-name", li).addEventListener("click", () => { auto.stop(); toggle(i); });
    $(".fk-sw", li).addEventListener("click", (e) => { auto.stop(); const b = e.currentTarget; b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); });
    li.addEventListener("click", (e) => {
      if (e.target.closest(".fk-sync")) { auto.stop(); syncOne(i); }
      else if (e.target.closest(".fk-merge")) { auto.stop(); toggle(i, true); }
    });
    render(i);
  });
  function render(i) {
    const s = state[i], li = s.li, own = s.f.own, site = SITES[s.f.site];
    $(".fk-half.own .fk-n", li).textContent = own || ""; $(".fk-half.own i", li).style.width = bw(own);
    $(".fk-half.new .fk-n", li).textContent = s.behind || ""; $(".fk-half.new i", li).style.width = bw(s.behind);
    $(".fk-bars", li).setAttribute("aria-label", `${own} of its own, ${s.behind} new`);
    $(".fk-act", li).innerHTML =
      s.st === "behind" ? `<button type="button" class="btn-s fk-sync"><span class="t">Sync</span></button>`
      : s.st === "merge" ? `<button type="button" class="btn-s fk-merge"><span class="t">Merge needed</span></button>`
      : s.st === "syncing" ? `<span class="fk-note fk-state spin">${ICON.refresh}Syncing…</span>`
      : s.st === "synced" ? `<span class="fk-note fk-state good">${ICON.check}Synced</span>`
      : `<span class="fk-note">Up to date</span>`;
    const d = $(".fk-detail-in", li);
    const list = (n) => s.f.news.slice(0, n).map(([m, w, when]) => `<div class="fk-commit">${avatar(w, 22)}<span class="fk-msg">${esc(m)}</span><span class="fk-note">${when}</span></div>`).join("")
      + (s.behind > n ? `<p class="fk-more">and ${s.behind - Math.min(n, s.f.news.length)} more · <a href="#forks" tabindex="-1">See them on ${site}</a></p>` : "");
    if (s.st === "merge") d.innerHTML = `<p class="fk-explain">${s.behind} new commits from ${esc(s.f.from)}: it has ${own} of its own, and ${site} can't merge them by itself. Merge ${esc(s.f.from)} into it in a clone, then push it.</p>` + list(1);
    else if (s.st === "synced") d.innerHTML = `<p class="fk-done">${ICON.check}<span>${own ? `Merged the new commits, keeping its ${own} of its own.` : "Up to date with its original."}</span></p>`;
    else if (s.behind) d.innerHTML = `<h4>New in ${esc(s.f.from)}</h4>` + list(2);
    else d.innerHTML = `<p class="fk-done">${ICON.check}<span>Nothing new in ${esc(s.f.from)}.</span></p>`;
    summary();
  }
  function toggle(i, on) {
    const s = state[i];
    s.open = on == null ? !s.open : on;
    s.li.classList.toggle("open", s.open);
    $(".fk-name", s.li).setAttribute("aria-expanded", s.open);
  }
  function summary() {
    if (!fbtns.length) return;
    const list = shown();
    const sites = [...new Set(list.map((s) => SITES[s.f.site]))];
    const where = sites.length > 1 ? sites.slice(0, -1).join(", ") + " and " + sites[sites.length - 1] : sites[0];
    const behind = list.filter((s) => s.st === "behind" || s.st === "merge").length;
    const toSync = list.filter((s) => s.st === "behind").length;
    const busy = list.some((s) => s.st === "syncing");
    sum.innerHTML = `${list.length} forks of yours on ${where} · ${behind ? `${behind} behind their originals` : "all up to date"} · The ones with Auto on sync every hour while Tributary is open.`;
    $(".t", allBtn).textContent = busy ? "Syncing…" : toSync > 1 ? `Sync ${toSync} behind` : "Sync";
    allBtn.disabled = busy || toSync === 0;
    allBtn.classList.toggle("spin", busy);
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function syncOne(i, quick) {
    const s = state[i];
    if (s.st !== "behind") return;
    s.st = "syncing"; render(i);
    await sleep(RM ? 0 : quick ? 700 + i * 220 : 1100);
    s.behind = 0; s.st = "synced"; render(i);
  }
  function syncAll() {
    return Promise.all(state.map((s, i) => (s.st === "behind" && (filter === "all" || s.f.site === filter) ? syncOne(i, true) : null)));
  }
  allBtn.addEventListener("click", () => { auto.stop(); syncAll(); });
  function reset() {
    state.forEach((s, i) => { s.behind = s.f.behind; s.st = s.f.merge ? "merge" : s.f.behind ? "behind" : "ok"; toggle(i, false); render(i); });
  }
  const press = async (b, t) => { b.classList.remove("press"); void b.offsetWidth; b.classList.add("press"); await wait(160, t); b.classList.remove("press"); };
  setFilter("all");
  const auto = autoplay(fk, async (t) => {
    for (;;) {
      await wait(1600, t);
      await press(fbtns[2], t); setFilter("gl");
      await wait(900, t);
      toggle(5, true);
      await wait(3200, t);
      toggle(5, false);
      await press(fbtns[0], t); setFilter("all");
      await wait(1000, t);
      await press(allBtn, t);
      await syncAll();
      await wait(4800, t);
      reset();
    }
  }, 0.4);
}
