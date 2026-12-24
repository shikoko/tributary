/* The small Tributary in the Themes window: the commit graph and a file's changes, drawn once,
   with every colour a CSS variable named as the app names it. A theme is put on by setting them. */

const ROW = 32, LANES = 4;
/** Each commit: its message, its lane, its label, who made it and its checks. */
const COMMITS = [
  ["Remember the last notebook opened", 0, "main", "MC", "success"],
  ["Merge search-as-you-type", 0, "", "", "success"],
  ["Highlight the words that match", 1, "search", "PN", "pending"],
  ["Search titles while you type", 1, "", "PN", "success"],
  ["Fix the crash on an empty note", 0, "v1.4", "TP", "failure"],
  ["Export a notebook as Markdown", 2, "export", "RB", "success"],
  ["Keep the headings when exporting", 2, "", "RB", "success"],
  ["Sync notes in the background", 3, "sync", "SO", "success"],
  ["Retry when the network drops", 3, "", "SO", "pending"],
  ["Tidy up the toolbar", 0, "", "MC", "success"],
  ["Prepare the 1.4 release notes", 0, "", "TP", "success"],
  ["Open links in the browser", 0, "", "MC", "success"],
  ["Faster start with many notebooks", 0, "", "PN", "success"],
  ["Dark icons for light windows", 0, "", "RB", "success"],
  ["Count the words in a note", 0, "", "MC", "success"],
];
/** The commit that's selected. */
const SELECTED = 2;
/** Each branch: its lane, the commit it's merged in (none: it goes on up) and the one it starts from. */
const BRANCHES = [[1, 1, 4], [2, null, 9], [3, null, 10]];
/** A file's changes: "+", "−" or neither, the line's number, and its code, with a letter around each kind of word. */
const LINES = [
  ["", 41, "<k>export function</k> <f>highlight</f>(text) {"],
  ["−", 42, "  <k>return</k> text;"],
  ["+", 42, "  <c>// Every word that matches.</c>"],
  ["+", 43, "  <k>const</k> words = <f>split</f>(<s>\" \"</s>);"],
  ["+", 44, "  <k>return</k> <f>mark</f>(words, <n>2</n>);"],
  ["", 45, "}"],
  ["", 46, ""],
  ["", 47, "<k>type</k> <t>Match</t> = <t>string</t>;"],
  ["", 48, ""],
  ["", 49, "<c>// How it looks in a note.</c>"],
  ["", 50, "&lt;<g>mark</g> <a>class</a>=<s>\"hit\"</s>&gt;"],
  ["", 51, "  {word}"],
  ["", 52, "&lt;/<g>mark</g>&gt;"],
  ["", 53, ""],
  ["", 54, "<k>const</k> LIMIT = <n>200</n>;"],
  ["−", 55, "<k>const</k> SPEED = <n>400</n>;"],
  ["+", 55, "<k>const</k> SPEED = <n>120</n>;"],
  ["", 56, ""],
  ["", 57, "<k>export default</k> {"],
  ["", 58, "  <a>limit</a>: LIMIT,"],
];
const WORDS = { k: "keyword", f: "function", c: "comment", s: "string", n: "number", t: "type", g: "tag", a: "attribute" };
const code = (line) => line.replace(/<(\/?)([a-z])>/g, (_, end, kind) => (end ? "</i>" : `<i style="color: var(--syntax-${WORDS[kind]})">`));

const lane = (n) => `var(--lane-${n})`;

function graph() {
  const x = (n) => 16 + n * 20, y = (i) => i * ROW + ROW / 2, height = COMMITS.length * ROW, bend = 11;
  const line = (d, n) => `<path d="${d}" style="stroke: ${lane(n)}"/>`;
  const lines = BRANCHES.map(([n, into, from]) => {
    const start = into === null ? `M${x(n)} 0` : `M${x(0)} ${y(into)}H${x(n) - bend}Q${x(n)} ${y(into)} ${x(n)} ${y(into) + bend}`;
    return line(`${start}V${y(from) - bend}Q${x(n)} ${y(from)} ${x(n) - bend} ${y(from)}H${x(0)}`, n);
  });
  const dots = COMMITS.map(([, n, , who], i) => {
    const ring = i === SELECTED ? `<circle cx="${x(n)}" cy="${y(i)}" r="11.5" style="fill: var(--graph-ring)"/>` : "";
    const initials = who && `<text x="${x(n)}" y="${y(i) + 3}" class="ini" font-size="7.6">${who}</text>`;
    return `${ring}<circle cx="${x(n)}" cy="${y(i)}" r="${who ? 9 : 4.5}" style="fill: ${lane(n)}"/>${initials}`;
  });
  return `<svg class="sc-svg" width="92" height="${height}" viewBox="0 0 92 ${height}">${line(`M${x(0)} 0V${height}`, 0)}${lines.join("")}${dots.join("")}</svg>`;
}

function label(name, n) {
  if (!name) return "";
  if (name === "main") return `<b class="sc-lbl main">${name}</b>`;
  return `<b class="sc-lbl" style="--c: ${name.startsWith("v") ? "var(--text-muted)" : lane(n)}">${name}</b>`;
}

/** The small window, in `node`. */
export function buildScene(node) {
  node.innerHTML = `<div class="sc-bar"><span class="sc-tab on">notebook</span><span class="sc-tab">studio</span><span class="sc-tab">website</span><span class="sc-gap"></span><span class="sc-btn">Fetch</span><span class="sc-push">Push 2</span></div>
    <div class="sc-body">
      <div class="sc-list">${graph()}${COMMITS.map(([words, n, name, , checks], i) => `<div class="sc-row${i === SELECTED ? " sel" : ""}">${label(name, n)}<span>${words}</span><i style="background: var(--check-${checks})"></i></div>`).join("")}</div>
      <div class="sc-diff">
        <div class="sc-file"><b class="a">+4</b><b class="r">−2</b><span>highlight.ts</span></div>
        <div class="sc-code">${LINES.map(([sign, number, words]) => `<div class="${sign === "+" ? "add" : sign ? "rem" : ""}"><em>${number}</em><em>${sign}</em><code>${code(words)}</code></div>`).join("")}</div>
        <div class="sc-foot"><span>Checks passed</span><u>View on GitHub</u></div>
      </div>
    </div>`;
}

/** Puts a theme's colours on the small window. Its first lane is main's. */
export function paintScene(node, look) {
  for (const [role, colour] of Object.entries(look.roles)) node.style.setProperty(role, colour);
  [look.branches.main, ...look.lanes].slice(0, LANES).forEach((colour, n) => node.style.setProperty(`--lane-${n}`, colour));
}

/** A theme in small, for the list: its window, its accent and its first lanes. */
export function chip({ roles, lanes, branches }) {
  const dots = [branches.main, lanes[0], lanes[1]].map((colour, i) => `<circle cx="${17 + i * 8}" cy="20" r="3" fill="${colour}"/>`).join("");
  return `<svg class="th-chip" width="40" height="28" viewBox="0 0 40 28" aria-hidden="true"><rect width="40" height="28" fill="${roles["--bg"]}"/><rect width="9" height="28" fill="${roles["--bg-panel"]}"/><path d="M9.5 0V28" stroke="${roles["--border"]}"/><rect x="14" y="7" width="18" height="3" rx="1.5" fill="${roles["--accent"]}"/>${dots}</svg>`;
}
