import { useEffect, useState } from "react";
import { takeLoadedAgain } from "../api";
import { LoadedAgainBar } from "../components/LoadedAgainBar";
import { keepFailure } from "../lib/problems";
import { usePresence } from "../lib/usePresence";

/**
 * When the window was loaded again because the process its page runs in stopped (which leaves
 * it empty: src-tauri/src/web_content.rs), the bar that says so, until it's closed. It stays,
 * rather than going by itself, as nobody may be there when it happens.
 */
export function useLoadedAgain(onDiagnostics: () => void) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Said only once by the backend, so the answer counts even if this ran twice.
    takeLoadedAgain()
      .then((again) => again && setOpen(true))
      .catch(keepFailure("asking whether the window was loaded again"));
  }, []);
  const bar = usePresence(open, <LoadedAgainBar onDiagnostics={onDiagnostics} onClose={() => setOpen(false)} />, 180);
  return (
    bar.shown && (
      <div className={`slide-down${bar.closing ? " closing" : ""}`}>
        <div>{bar.content}</div>
      </div>
    )
  );
}
