// Marks the Windows program as installed by an installer, for the updater:
//
//     node .github/scripts/mark-installed.mjs <tributary.exe>
//
// Tauri does this as it makes an installer, which changes the file. The Build workflow does it
// before the program is signed instead, and makes the installers without it
// (--no-binary-patching).
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
const data = readFileSync(file);
const at = data.indexOf("__TAURI_BUNDLE_TYPE_VAR_UNK");
if (at < 0) {
  console.error(`::error::${file} has no bundle type to mark (has Tauri changed how it does this?).`);
  process.exit(1);
}
data.write("__TAURI_BUNDLE_TYPE_VAR_NSS", at);
writeFileSync(file, data);
