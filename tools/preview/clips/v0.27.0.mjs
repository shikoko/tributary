// What's new in 0.27.0, for What's New and the release page (see clips.mjs). The scenes are in
// v0.27.0/; what they share is in v0.27.0/common.mjs.
import codeberg from "./v0.27.0/codeberg.mjs";
import conflicts from "./v0.27.0/conflicts.mjs";
import files from "./v0.27.0/files.mjs";
import history from "./v0.27.0/history.mjs";
import importing from "./v0.27.0/import.mjs";
import marks from "./v0.27.0/marks.mjs";
import portable from "./v0.27.0/portable.mjs";
import protecting from "./v0.27.0/protected.mjs";
import prune from "./v0.27.0/prune.mjs";
import rebase from "./v0.27.0/rebase.mjs";
import sharing from "./v0.27.0/sharing.mjs";
import sizes from "./v0.27.0/sizes.mjs";
import themes from "./v0.27.0/themes.mjs";
import top from "./v0.27.0/top.mjs";

export default { ...codeberg, ...files, ...conflicts, ...history, ...importing, ...marks, ...portable, ...protecting, ...prune, ...rebase, ...sharing, ...sizes, ...themes, ...top };
