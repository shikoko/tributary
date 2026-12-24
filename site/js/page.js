/* =========================================================
   The visitor's system, the navigation
   ========================================================= */
import { $, $$ } from "./common.js";

export const ua = navigator.userAgent;
const os = /Mac/.test(ua) ? "mac" : /Win/.test(ua) ? "win" : /Linux|X11|CrOS/.test(ua) && !/Android/.test(ua) ? "linux" : "mac";
const osName = { mac: "macOS", win: "Windows", linux: "Linux" };
$$("[data-dl] .btn").forEach((b) => {
  if (b.dataset.os !== os) return;
  b.classList.add("primary");
  b.querySelector(".name").textContent = "Download for " + osName[os];
  b.parentNode.prepend(b);
});
$$("[data-plats] .plat").forEach((p) => p.classList.toggle("primary", p.dataset.os === os));

/* =========================================================
   Downloads: each button downloads its file from the latest release, which GitHub's API
   lists (the files' names have the version in them). Until that answers, or if it
   can't be reached, the buttons go to the release's page, where every file is.
   ========================================================= */
const RELEASE_PAGE = "https://github.com/shikoko/tributary/releases/latest";
const RELEASE_API = "https://api.github.com/repos/shikoko/tributary/releases/latest";
// Which file each system gets, by processor: a Mac's one app is for both.
const FILES = {
  mac: { x64: /_universal\.dmg$/, arm: /_universal\.dmg$/ },
  win: { x64: /_x64-setup\.exe$/, arm: /_arm64-setup\.exe$/ },
  linux: { x64: /_amd64\.AppImage$/, arm: /_aarch64\.AppImage$/ },
};
/** Windows' portable version, once a release has it. */
const ZIPS = { x64: /_x64-portable\.zip$/, arm: /_arm64-portable\.zip$/ };
const ARCH_NAME = { x64: "x64", arm: "ARM" };
// The processor: Chromium browsers say when asked; Linux on ARM says so in its user agent.
const archGuess = /aarch64|arm64|armv8/i.test(ua) ? "arm" : "x64";
const archOf = navigator.userAgentData && navigator.userAgentData.getHighEntropyValues
  ? navigator.userAgentData.getHighEntropyValues(["architecture"]).then((v) => (v.architecture === "arm" ? "arm" : v.architecture === "x86" ? "x64" : archGuess)).catch(() => archGuess)
  : Promise.resolve(archGuess);
const releaseOf = () => {
  // Once a visit: GitHub allows sixty requests an hour without signing in.
  try {
    const kept = JSON.parse(sessionStorage.getItem("tributary.release") || "null");
    if (kept && kept.assets) return Promise.resolve(kept);
  } catch (e) { /* no storage: ask */ }
  return fetch(RELEASE_API, { headers: { Accept: "application/vnd.github+json" } })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((release) => {
      const kept = { tag: release.tag_name, assets: (release.assets || []).map((a) => ({ name: a.name, url: a.browser_download_url })) };
      try { sessionStorage.setItem("tributary.release", JSON.stringify(kept)); } catch (e) { /* not kept */ }
      return kept;
    });
};
const latest = releaseOf();
Promise.all([latest, archOf])
  .then(([release, arch]) => {
    const file = (system, which) => release.assets.find((a) => FILES[system][which].test(a.name));
    $$("[data-dl] .btn, [data-plats] .plat").forEach((link) => {
      const found = file(link.dataset.os, arch) || file(link.dataset.os, "x64");
      if (!found) return;
      link.href = found.url;
      link.title = found.name;
      const name = link.querySelector(".f");
      if (name) name.textContent = found.name;
    });
    $$("[data-zip]").forEach((link) => {
      const zip = release.assets.find((a) => ZIPS[link.dataset.zip].test(a.name));
      if (zip) { link.href = zip.url; link.title = zip.name; }
    });
    // The other processor's files, for Windows and Linux, and the release's page.
    const other = arch === "arm" ? "x64" : "arm";
    const also = $("[data-also]");
    const links = [["win", "Windows"], ["linux", "Linux"]]
      .map(([system, label]) => [file(system, other), other === "arm" ? `${label} on ARM` : `${label} (${ARCH_NAME[other]})`])
      .filter(([found]) => found);
    if (!also || !links.length) return;
    also.textContent = "Also: ";
    links.forEach(([found, label]) => {
      const a = document.createElement("a");
      a.href = found.url;
      a.title = found.name;
      a.textContent = label;
      also.append(a, " · ");
    });
    const page = document.createElement("a");
    page.href = RELEASE_PAGE;
    page.textContent = `every file in ${release.tag}`;
    also.append(page);
    also.hidden = false;
  })
  .catch(() => { /* the buttons keep the release's page */ });
// What's new since the latest release says so ("0.27 beta"), and words about a release
// still to come ("It's in the beta now") go once it's out.
const versionOf = (tag) => String(tag || "").replace(/^v/, "").split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
const atLeast = (a, b) => { for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); return true; };
latest
  .then((release) => {
    const out = versionOf(release.tag);
    $$("[data-from]").forEach((n) => { if (atLeast(out, versionOf(n.dataset.from))) n.hidden = true; });
    $$(".nl-ver[data-version]").forEach((n) => { if (!atLeast(out, versionOf(n.dataset.version))) n.textContent += " beta"; });
  })
  .catch(() => { /* left as written */ });

// Scroll-triggered entrances.
const revealIO = "IntersectionObserver" in window
  ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); revealIO.unobserve(e.target); } }), { rootMargin: "0px 0px -10% 0px" })
  : null;
$$(".reveal").forEach((n) => (revealIO ? revealIO.observe(n) : n.classList.add("in")));

// The section being read lights its link.
const navLinks = $$(".nav .links a");
const sections = navLinks.map((a) => $(a.getAttribute("href")));
export function spy() {
  const mid = innerHeight * 0.4;
  let on = -1;
  sections.forEach((s, i) => { const r = s.getBoundingClientRect(); if (r.top < mid && r.bottom > mid) on = i; });
  navLinks.forEach((a, i) => a.classList.toggle("on", i === on));
}
