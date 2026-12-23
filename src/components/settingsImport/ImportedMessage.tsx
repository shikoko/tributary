// After settings were imported and the window reloaded: what was done, with Undo for a while.
// It's a message of its own, above the others, so what's said meanwhile (new commits found, an
// update) doesn't take Undo away.
import { useCallback, useEffect, useState } from "react";
import { forgetDone, readDone, undoImport, type Done } from "../../app/settingsImport/apply";
import { list, t } from "../../i18n";
import { Toast, type ToastMessage } from "../Toast";

/** How long Undo is offered: long enough to look around first. */
const UNDO_MS = 20_000;

/** "Settings imported: 5 added, 5 changed", with Undo, or that they're back as they were. */
function message(done: Done): ToastMessage {
  if (done.undone) return { text: t("settingsImport.yourSettingsAreBack") };
  const { added, changed } = done;
  const what = list([added > 0 && t("settingsImport.countAdded", { count: added }), changed > 0 && t("settingsImport.countChanged", { count: changed })].filter((part): part is string => Boolean(part)));
  return {
    text: t("settingsImport.settingsImportedWhat", { what }),
    ms: UNDO_MS,
    action: {
      label: t("common.undo"),
      onClick: () => {
        undoImport(done, localStorage);
        window.location.reload();
      },
    },
  };
}

export function ImportedMessage() {
  const [toast, setToast] = useState<ToastMessage | null>(() => {
    const done = readDone(localStorage);
    return done && message(done);
  });
  useEffect(() => forgetDone(localStorage), []);
  const hide = useCallback(() => setToast(null), []);
  return toast && <Toast toast={toast} onDone={hide} />;
}
