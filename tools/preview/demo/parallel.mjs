// Many branches at once for the notebook demo, which has a few: for what needs more lanes than the graph has room for.
import { execFileSync } from "node:child_process";
import { gitEnv, now, PEOPLE } from "./common.mjs";

/** Each branch's commits, oldest first. */
const WORK = {
  "feature/offline-sync": ["Keep notes on this computer while offline", "Send what changed once back online", "Say when a note is waiting to be sent"],
  "feature/note-templates": ["Start a note from a template", "Add a template for meetings", "Let teams share their templates"],
  "fix/login-timeout": ["Stay signed in while typing", "Ask for the password only once"],
  "feature/pdf-export": ["Save a note as a PDF", "Keep code blocks on one page", "Add page numbers to the PDF"],
  "feature/shared-folders": ["Share a folder with the team", "Show who can see a folder", "Stop sharing from the folder's menu"],
  "docs/shortcuts": ["List every keyboard shortcut", "Add the shortcuts for Windows"],
  "feature/voice-notes": ["Record a voice note", "Write down what was said", "Play a voice note at twice the speed"],
  "fix/search-accents": ["Find café when searching for cafe", "Test searching in six languages"],
  "feature/calendar": ["Show notes by day in a calendar", "Drag a note to another day", "Start the week on Monday"],
  "feature/checklists": ["Tick off a list in a note", "Move ticked items to the end", "Count what's left to do"],
  "fix/slow-startup": ["Load the note list in pages", "Read settings only once"],
  "feature/comments": ["Comment on part of a note", "Tell people when they're mentioned", "Resolve a comment"],
  "feature/mobile-layout": ["Fit the editor on a phone", "Swipe between notes", "Make the buttons easier to press"],
  "feature/tags": ["Add tags to notes", "Show the notes with a tag", "Rename a tag everywhere"],
  "fix/image-rotation": ["Turn photos the right way up", "Keep a photo's shape when resizing"],
  "feature/version-history": ["List a note's older versions", "Compare two versions of a note", "Bring back an older version"],
  "feature/link-previews": ["Show a preview of a link", "Remember previews for a day"],
  "feature/import-wizard": ["Import notes from a folder", "Import from other note apps", "Skip notes that are already here"],
  "fix/emoji-width": ["Line up emoji with the text", "Use the system's emoji"],
  "feature/focus-mode": ["Hide everything but the note", "Dim the lines around the cursor"],
};

/** The branches it adds. */
export const PARALLEL_BRANCHES = Object.keys(WORK);

/**
 * Adds 20 branches to `folder`, all started from the same commit of main and worked on in turn
 * over the last few days, so their lanes run side by side.
 */
export function addParallelBranches(folder) {
  const people = Object.values(PEOPLE);
  const from = execFileSync("git", ["-C", folder, "rev-parse", "main~3"], { encoding: "utf8" }).trim();
  const turns = [];
  for (let round = 0; round < 3; round++) {
    for (let turn = 0; turn < PARALLEL_BRANCHES.length; turn++) {
      const index = (turn * 7) % PARALLEL_BRANCHES.length;
      const branch = PARALLEL_BRANCHES[index];
      const message = WORK[branch][round];
      if (message) turns.push({ branch, message, first: round === 0, who: people[(index * 3 + (round === 1 ? 1 : 0)) % people.length] });
    }
  }
  const start = now() - 3600 - turns.length * 5000;
  const commits = turns.map(({ branch, message, first, who: [name, email] }, index) => {
    const by = `${name} <${email}> ${start + index * 5000} +0100`;
    const text = `${message}\n`;
    return `commit refs/heads/${branch}\nauthor ${by}\ncommitter ${by}\ndata ${Buffer.byteLength(message)}\n${message}\n${first ? `from ${from}\n` : ""}M 100644 inline docs/${branch.split("/")[1]}.md\ndata ${Buffer.byteLength(text)}\n${text}\n`;
  });
  execFileSync("git", ["-C", folder, "fast-import", "--quiet"], { input: commits.join(""), env: gitEnv("/dev/null") });
}
