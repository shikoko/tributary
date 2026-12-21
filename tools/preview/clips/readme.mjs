// The README's moving pictures (see clips.mjs): `npm run preview:clips -- readme` records them
// into docs/images/clips/. Each is a close-up of one feature, already open when the recording
// starts, shown beside its words in the README: just the window, nothing around it. The
// pointer moves quickly and eases in, so the recordings spend their time on what happens, not
// on getting there. The demos are shared by the scenes, in this order: the ones that change a
// repository put it back, or come after the last scene that uses it. The last few are the
// release notes' own scenes, recorded again for the README (see `again` in readme/common.mjs).
import first from "./readme/first.mjs";
import later from "./readme/later.mjs";

// The first recordings, then the later ones, in the order above.
export default { ...first, ...later };
