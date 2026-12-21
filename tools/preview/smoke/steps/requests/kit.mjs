// What the smoke test's pull request steps (requests.mjs and the files here) share.

/** Any "GitHub" in `root`'s text, tooltips, labels or links: none should show for a repository on another site. */
export const github = (root) =>
  root.evaluate((element) =>
    [element, ...element.querySelectorAll("*")]
      .flatMap((each) => [...[...each.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent), ...["title", "aria-label", "placeholder", "data-url"].map((name) => each.getAttribute(name) ?? "")])
      .filter((text) => /github/i.test(text)),
  );

/** The checks the pull request steps make with `expect`. */
export function requestsKit({ expect }) {
  // A failed check's Why? on its name's baseline (check-why.css): its words are smaller than
  // the name's, so centred on it they were half a pixel to a pixel above it.
  const onNamesLine = async (row, where) => {
    const [name, why] = await row.evaluate((element) =>
      [element.querySelector(".request-check-name, .commit-check-name"), element.querySelector(".check-why-chip .chip-text")].map((holder) => {
        const probe = document.createElement("span");
        probe.style.cssText = "display: inline-block; width: 0; height: 0; vertical-align: baseline";
        (holder.querySelector("span") ?? holder).append(probe);
        const y = probe.getBoundingClientRect().top;
        probe.remove();
        return y;
      }),
    );
    expect(Math.abs(name - why) < 0.01, `${where}: Why? sits ${(name - why).toFixed(2)}px above its check's name's line`);
  };
  return { onNamesLine };
}
