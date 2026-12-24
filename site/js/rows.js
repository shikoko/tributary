/* A few rows of the commit list, as the smaller demos show it (.mini-rows in css/download.css). */
import { esc } from "./common.js";

/** A branch's or a tag's label, in a lane's colour ("--l2"): `head` when it's checked out. */
export const pill = (name, lane, head) => `<span class="mini-pill${head ? " head" : ""}" style="--c: var(${lane})">${esc(name)}</span>`;

/** One commit: its lane's colour, its label if it has one, its message (`words` in HTML) and when. */
export const miniRow = ({ lane, label = "", words, when = "", sel = false }) =>
  `<div class="mini-row${sel ? " sel" : ""}" style="--c: var(${lane})"><span class="mini-lbl">${label}</span><span class="mini-dot"></span><span class="mini-msg">${words}</span><span class="mini-when">${esc(when)}</span></div>`;
