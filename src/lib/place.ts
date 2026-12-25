/** How far down a repository's history the list is. */
export interface ListPlace {
  scrollTop: number;
  /**
   * The commit in the first row on screen, and how far past its top the list is scrolled: what
   * it goes back to, as commits come and go above it. None at the top, where the newest show.
   */
  row?: { id: string; past: number };
  /** How far the graph is scrolled sideways, when more lanes are on screen than fit. */
  left?: number;
}

/** Where you were in each repository: the selected commit and how far the list was scrolled. */
export interface Place extends ListPlace {
  selectedId: string | null;
}

const key = (path: string) => `tributary.place.${path}`;

export function loadPlace(path: string): Place | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(path)) ?? "null");
    return value && typeof value.scrollTop === "number" ? (value as Place) : null;
  } catch {
    return null;
  }
}

export function savePlace(path: string, place: Place) {
  try {
    localStorage.setItem(key(path), JSON.stringify(place));
  } catch {
    // Storage can be unavailable; the place just won't be remembered.
  }
}
