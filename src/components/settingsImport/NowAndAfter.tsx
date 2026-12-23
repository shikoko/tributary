// The window as it looks now, and as it will with what's ticked imported, side by side.
import type { Looks } from "../../app/settingsImport/plan";
import { same } from "../../app/settingsImport/setting";
import { effectiveTheme } from "../../lib/appearance";
import { lookFor } from "../../lib/themes/look";
import { t } from "../../i18n";
import { ThemePreview } from "../themes/ThemePreview";

/** What a picture of the window is drawn from. */
const drawnFrom = ({ appearance, compact }: Looks, systemDark: boolean) => ({
  look: lookFor(appearance, effectiveTheme(appearance.theme, systemDark)),
  history: { compact, dots: appearance.nodes === "dots", listOnly: true },
});

/** Whether the two pictures would differ at all: how the graph's lines bend, say, isn't in them. */
export const looksDifferent = (now: Looks, after: Looks, systemDark: boolean) => !same(drawnFrom(now, systemDark), drawnFrom(after, systemDark));

/** One of the two pictures. */
function Picture({ title, looks, systemDark }: { title: string; looks: Looks; systemDark: boolean }) {
  return (
    <figure>
      <figcaption>{title}</figcaption>
      <ThemePreview {...drawnFrom(looks, systemDark)} />
    </figure>
  );
}

export function NowAndAfter({ now, after, systemDark }: { now: Looks; after: Looks; systemDark: boolean }) {
  return (
    <div className="import-pictures">
      <Picture title={t("settingsImport.now")} looks={now} systemDark={systemDark} />
      <Picture title={t("settingsImport.afterImporting")} looks={after} systemDark={systemDark} />
    </div>
  );
}
