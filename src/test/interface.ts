// Interface tests: a component drawn into a page (happy-dom), clicked and typed into the way
// a person would, through Testing Library. A test file that uses these starts with
// `// @vitest-environment happy-dom`, so the rest of the tests stay in Node, where they're
// quicker. A module the component calls is replaced with vi.mock; reset its fakes in a
// beforeEach with braces (`beforeEach(() => { fake.mockReset(); })`), because a function
// beforeEach gives back is run after the test, and mockReset gives back the fake itself.
import { cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach } from "vitest";
import type { CommitRow } from "../api";

export { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";

// Each test starts on an empty page.
afterEach(cleanup);

/** A person at the keyboard and mouse, for one test. */
export const person = () => userEvent.setup();

/** A promise to settle later, for a command that's still running. */
export function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, failed) => {
    resolve = done;
    reject = failed;
  });
  return { promise, resolve, reject };
}

/** A commit in the history, with only what dialogs show of it. */
export function commitRow(summary: string, id = "e261439aa1b2c3d4e5f60718293a4b5c6d7e8f90"): CommitRow {
  return { id, kind: "commit", summary, authorName: "Maya Chen", authorEmail: "maya@example.com", time: 0, commitTime: 0, parents: [], refs: [] } as unknown as CommitRow;
}

/** The outlines an icon draws, to tell one from another. */
const outlines = (within: Element) => [...within.querySelectorAll("path")].map((path) => path.getAttribute("d")).join("|");

/** Whether `icon` (drawn on its own, as `render(<ShieldIcon />).container`) is what `within` starts with. */
export function startsWithIcon(within: Element, icon: Element): boolean {
  const first = within.querySelector("svg");
  return first !== null && outlines(icon) !== "" && outlines(first) === outlines(icon);
}
