import { useEffect, useRef, useState } from "react";
import { pruneCandidates, runAction, type PruneInfo } from "../../api";
import { ticksFor } from "../../lib/prune";
import { useStoredState } from "../../lib/settings";

/**
 * What the Prune branches window lists, and what's ticked in it: read when it opens (after a
 * fetch, with `fetchFirst`), when another branch is chosen to be merged into, and when old
 * branches are asked for.
 */
export function usePruneList({ repoPath, fetchFirst, startWith }: { repoPath: string; fetchFirst: boolean; startWith: string | null }) {
  const [stage, setStage] = useState<"fetching" | "reading" | "ready">(fetchFirst ? "fetching" : "reading");
  const [info, setInfo] = useState<PruneInfo | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticks, setTicks] = useState<Set<string>>(new Set());
  /** The branch being read for, until it's listed: what's listed is still another's. */
  const [choosing, setChoosing] = useState<string | null>(null);
  /** Reading again: nothing can be deleted until it's done. */
  const [busy, setBusy] = useState(false);
  /** Old branches are offered too: those with no commits for this many months (0: not offered). */
  const [idleMonths, setIdleMonths] = useStoredState("prune.idleMonths", 0);
  /** The branches listed so far: one listed again keeps its ticks, or lack of them. */
  const listed = useRef<ReadonlySet<string>>(new Set());
  /** The latest reading, so an older one finishing late is ignored. */
  const reading = useRef(0);

  const read = async (into: string | null, months: number, again: boolean) => {
    const turn = ++reading.current;
    setBusy(true);
    try {
      const found = await pruneCandidates(repoPath, months > 0 ? Math.round(months * 30.44) : null, into);
      if (turn !== reading.current) return;
      // As it was before these: React works the ticks out later, once `listed` has them too.
      const before = again ? listed.current : new Set<string>();
      listed.current = new Set([...before, ...found.candidates.map((candidate) => candidate.name)]);
      setInfo(found);
      setTicks((current) => ticksFor(found.candidates, before, again ? current : new Set()));
      setError(null);
    } catch (e) {
      if (turn !== reading.current) return;
      setError(String(e));
    }
    setChoosing(null);
    setBusy(false);
  };

  useEffect(() => {
    let live = true;
    (async () => {
      if (fetchFirst) {
        try {
          await runAction(repoPath, { kind: "fetch", background: true });
        } catch {
          if (live) setOffline(true);
        }
      }
      if (!live) return;
      setStage("reading");
      await read(startWith, idleMonths, false);
      if (live) setStage("ready");
    })();
    return () => {
      live = false;
    };
    // Runs once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    stage,
    info,
    offline,
    error,
    ticks,
    setTicks,
    busy,
    into: choosing ?? info?.into ?? null,
    /** Measure against another branch: what's ticked starts again, as other branches are safe. */
    chooseInto: (into: string) => {
      setChoosing(into);
      void read(into, idleMonths, false);
    },
    idleMonths,
    chooseIdle: (months: number) => {
      setIdleMonths(months);
      void read(choosing ?? info?.into ?? null, months, choosing === null);
    },
  };
}
