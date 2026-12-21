/* =========================================================
   Download: the Fedora commands, copied in one click.
   ========================================================= */
import { $, $$ } from "./common.js";

export function initFedora() {
  const btn = $("#dnf-copy"), code = $("#dnf-cmd");
  if (!btn || !code) return;
  const label = $(".t", btn);
  let back = 0;
  const say = (text) => { label.textContent = text; clearTimeout(back); back = setTimeout(() => (label.textContent = "Copy"), 1800); };
  btn.addEventListener("click", () => {
    const text = $$("span", code).map((s) => s.textContent).join("\n");
    const done = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : Promise.reject(new Error("no clipboard"));
    done.then(() => say("Copied"), () => {
      // No clipboard: select the commands, for the visitor to copy.
      const range = document.createRange();
      range.selectNodeContents(code);
      const sel = getSelection();
      sel.removeAllRanges(); sel.addRange(range);
    });
  });
}
