/* =========================================================
   Languages: the same window in each of the app's languages,
   with the app's own words (src/i18n/locales).
   ========================================================= */
import { RM, $, esc, el, autoplay, wait } from "./common.js";

export function initLanguages() {
  const lg = $("#lg"), pick = $("#lg-pick"), app = $("#lg-app");
  if (!lg) return;
  const LANGS = [
    { id: "en", name: "English", fetch: "Fetch", pull: "Pull", push: "Push", bt: "Branch / Tag", graph: "Graph", msg: "Message", date: "Date", wip: "Uncommitted changes", staged: "Staged", today: "Today", yday: "Yesterday", commit: "Commit 3 files" },
    { id: "zh-CN", name: "简体中文", fetch: "抓取", pull: "拉取", push: "推送", bt: "分支 / 标签", graph: "提交图", msg: "消息", date: "日期", wip: "未提交的更改", staged: "已暂存", today: "今天", yday: "昨天", commit: "提交 3 个文件" },
    { id: "fr", name: "Français", fetch: "Récupérer", pull: "Tirer", push: "Pousser", bt: "Branche / Tag", graph: "Graphe", msg: "Message", date: "Date", wip: "Modifications non commitées", staged: "Indexés", today: "Aujourd’hui", yday: "Hier", commit: "Commit 3 fichiers" },
    { id: "ru", name: "Русский", fetch: "Получить", pull: "Подтянуть", push: "Отправить", bt: "Ветка / Метка", graph: "Граф", msg: "Сообщение", date: "Дата", wip: "Незакоммиченные изменения", staged: "В индексе", today: "Сегодня", yday: "Вчера", commit: "Коммит 3 файла" },
  ];
  const day = (lang) => {
    try { return new Intl.DateTimeFormat(lang, { month: "short", day: "numeric" }).format(new Date(2026, 11, 14)); } catch (e) { return "Dec 14"; }
  };
  const ROWS = [
    ["main", "--l1", true, "Prepare the 0.3 release notes", "today"],
    ["feature/sync", "--l2", false, "Sync notebooks between devices", "yday"],
    [null, "--l1", false, "Fix the note counter in the sidebar", "yday"],
    ["v0.2.8", "--l5", false, "Speed up opening large notebooks", "day"],
  ];
  const FILES = ["src/sync/queue.ts", "src/sync/store.ts", "CHANGELOG.md"];
  const btns = LANGS.map((L, i) => {
    const b = el("button", null, esc(L.name), pick);
    b.type = "button"; b.lang = L.id; b.setAttribute("role", "radio");
    b.addEventListener("click", () => { auto.stop(); show(i); });
    return b;
  });
  function html(L) {
    const when = (w) => (w === "day" ? day(L.id) : L[w]);
    const pill = (name, c, head) => (name ? `<span class="mini-pill${head ? " head" : ""}" style="--c: var(${c})">${esc(name)}</span>` : "");
    return `<div>
          <div class="lg-tools"><span class="tb"><span class="t">${esc(L.fetch)}</span></span><span class="tb"><span class="t">${esc(L.pull)}</span></span><span class="tb"><span class="t">${esc(L.push)}</span> <b>1</b></span></div>
          <div class="lg-head"><span>${esc(L.bt)}</span><span>${esc(L.graph)}</span><span>${esc(L.msg)}</span><span>${esc(L.date)}</span></div>
          <div class="mini-rows">
            <div class="mini-row" style="--c: var(--l3)"><span class="mini-lbl"></span><span class="mini-dot"></span><span class="mini-msg"><i>${esc(L.wip)}</i></span><span class="mini-when"></span></div>
            ${ROWS.map(([name, c, head, m, w], r) => `<div class="mini-row${r === 0 ? " sel" : ""}" style="--c: var(${name === "feature/sync" ? "--l2" : "--l1"})"><span class="mini-lbl">${pill(name, c, head)}</span><span class="mini-dot"></span><span class="mini-msg">${esc(m)}</span><span class="mini-when">${esc(when(w))}</span></div>`).join("")}
          </div>
        </div>
        <div class="lg-side">
          <h4>${esc(L.staged)} · 3</h4>
          ${FILES.map((f) => `<div class="lg-file"><i>M</i>${esc(f)}</div>`).join("")}
          <div class="lg-msg">Retry the sync when the network comes back</div>
          <span class="lg-go">${esc(L.commit)}</span>
        </div>`;
  }
  let cur = -1;
  function show(i) {
    if (i === cur) return;
    const first = cur < 0;
    cur = i;
    btns.forEach((b, j) => { b.classList.toggle("on", j === i); b.setAttribute("aria-checked", j === i); });
    const put = () => { app.lang = LANGS[i].id; app.innerHTML = html(LANGS[i]); };
    if (first || RM) { put(); return; }
    app.classList.add("swap");
    setTimeout(() => { put(); app.classList.remove("swap"); }, 200);
  }
  show(0);
  const auto = autoplay(lg, async (t) => {
    for (;;) {
      await wait(2600, t);
      show((cur + 1) % LANGS.length);
    }
  }, 0.4);
}
