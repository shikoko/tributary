import { useCallback, useEffect, useRef, useState } from "react";
import type { RepoSnapshot } from "../api";
import { savePlace, type ListPlace, type Place } from "../lib/place";

/** How long after you stop moving around your place is saved, in milliseconds. */
const PAUSE = 400;

/** Where you are in the open repository (the selected commit and how far the list is scrolled), remembered per repository. */
export function usePlace(snapshot: RepoSnapshot | null, selectedId: string | null) {
  /** Where the commit list is now. */
  const list = useRef<ListPlace>({ scrollTop: 0 });
  /** Where the commit list starts, for the repository that was just opened: null the first time. */
  const [initial, setInitial] = useState<ListPlace | null>(null);

  const rememberPlace = useCallback(() => {
    if (snapshot) savePlace(snapshot.path, { selectedId, ...list.current });
  }, [snapshot, selectedId]);

  // Save your place a moment after you stop moving around.
  useEffect(() => {
    const timer = setTimeout(rememberPlace, PAUSE);
    return () => clearTimeout(timer);
  }, [rememberPlace]);
  const latest = useRef(rememberPlace);
  latest.current = rememberPlace;
  const scrolling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(scrolling.current), []);

  /** A repository was opened: start where you were in it. */
  const restore = useCallback((place: Place | null) => {
    clearTimeout(scrolling.current);
    list.current = place ? { scrollTop: place.scrollTop, row: place.row } : { scrollTop: 0 };
    setInitial(place && list.current);
  }, []);

  const onScroll = useCallback((place: ListPlace) => {
    list.current = place;
    clearTimeout(scrolling.current);
    scrolling.current = setTimeout(() => latest.current(), PAUSE);
  }, []);

  return { initial, rememberPlace, restore, onScroll };
}
