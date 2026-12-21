/* =========================================================
   Hosts: what Tributary does with a repository, by where
   its remote is. Only what the app really does on each.
   ========================================================= */
import { RM, $, esc, el, autoplay, wait, ICON } from "./common.js";

export function initHosts() {
  const hs = $("#hs"), tabs = $("#hs-tabs"), url = $("#hs-url"), list = $("#hs-list"), note = $("#hs-note");
  // Each row: [label, { host: true | "words" | false }]. Words replace the label where a host names it its own way.
  const HOSTS = [
    { id: "gh", name: "GitHub", url: "git@github.com:inkwell/notebook.git", pr: "#24", note: "Signed in with a token, or in the browser with Git Credential Manager." },
    { id: "gl", name: "GitLab", url: "git@gitlab.example.com:inkwell/notebook.git", pr: "!24", note: "gitlab.com, or your company's own GitLab server." },
    { id: "fj", name: "Codeberg", url: "https://codeberg.org/inkwell/notebook.git", pr: "#24", note: "Codeberg, and any other Forgejo server you sign in to." },
    { id: "bb", name: "Bitbucket", url: "git@bitbucket.org:inkwell/notebook.git", pr: "#24", note: "Bitbucket Cloud, signed in with your Atlassian account and an API token." },
    { id: "any", name: "Any git server", url: "ssh://git@git.example.com/notebook.git", pr: null, note: "Over SSH or HTTPS, with your own keys and credentials." },
  ];
  const ROWS = [
    { ic: ICON.branch, t: "Clone, fetch, pull and push", on: { gh: 1, gl: 1, fj: 1, bb: 1, any: 1 } },
    { ic: ICON.info, t: "Open commits, branches and tags on the website", on: { gh: 1, gl: 1, fj: 1, bb: 1 } },
    { ic: ICON.user, t: "Sign in, and clone from your list of repositories", on: { gh: 1, gl: 1, fj: 1, bb: 1 } },
    { ic: ICON.merge, t: (h) => (h === "gl" ? "Merge requests" : "Pull requests") + (h === "bb" ? ", tasks and merging" : ", reviews and merging"), on: { gh: 1, gl: 1, fj: 1, bb: 1 } },
    { ic: ICON.check, t: (h) => (h === "gl" || h === "bb" ? "Pipelines" : "Checks") + " on every commit" + (h === "fj" ? "" : ", and why one failed"), on: { gh: 1, gl: 1, fj: 1, bb: 1 } },
    { ic: ICON.file, t: (h) => (h === "gh" || h === "gl" || h === "fj" ? "Its issues, or Jira and Linear" : "Jira and Linear issues"), on: { gh: 1, gl: 1, fj: 1, bb: 1, any: 1 } },
    { ic: ICON.refresh, t: "Your forks, synced with their originals", on: { gh: 1, gl: 1, fj: 1, bb: 1 } },
  ];
  const items = ROWS.map(() => el("li", null, null, list));
  let cur = -1;
  const btns = HOSTS.map((h, i) => {
    const b = el("button", null, h.name, tabs);
    b.type = "button"; b.setAttribute("role", "radio");
    b.addEventListener("click", () => { auto.stop(); show(i); });
    return b;
  });
  function show(i) {
    if (i === cur) return;
    cur = i;
    const h = HOSTS[i];
    btns.forEach((b, j) => { b.classList.toggle("on", j === i); b.setAttribute("aria-checked", j === i); });
    url.textContent = h.url;
    ROWS.forEach((r, k) => {
      const on = !!r.on[h.id], li = items[k];
      const text = typeof r.t === "function" ? r.t(h.id) : r.t;
      const was = li.classList.contains("on");
      li.className = on ? "on" : "off";
      li.innerHTML = `<span class="hs-ic">${r.ic}</span><span class="hs-t">${esc(text)}${k === 3 && on ? ` <span class="hs-pr">${h.pr}</span>` : ""}</span><span class="hs-mark">${on ? ICON.check : ICON.dot}</span>`;
      if (on && !was && !RM) { li.style.animationDelay = k * 45 + "ms"; li.classList.add("pop"); }
    });
    note.textContent = h.note;
  }
  show(0);
  const auto = autoplay(hs, async (t) => {
    for (;;) {
      await wait(3600, t);
      show((cur + 1) % HOSTS.length);
    }
  }, 0.45);
}
