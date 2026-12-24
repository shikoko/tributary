// A Storage in memory, for what's kept in local storage.

/** One with `entries` in it. With `room`, storing more than that many settings fails, as when it's full. */
export function memory(entries: Record<string, string> = {}, room = Infinity): Storage {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (!map.has(key) && map.size >= room) throw new Error("There's no room left");
      map.set(key, value);
    },
    removeItem: (key) => void map.delete(key),
    clear: () => map.clear(),
  };
}

/** One with these of Tributary's settings in it, by name and value. */
export const settingsIn = (settings: Record<string, unknown>, room?: number) => memory(stored(settings, "tributary."), room);

/** Settings as they're stored, and as they are in a file: each value as JSON text. */
export const stored = (settings: Record<string, unknown>, prefix = "") => Object.fromEntries(Object.entries(settings).map(([key, value]) => [prefix + key, JSON.stringify(value)]));

/** Everything in `storage`. */
export const allOf = (storage: Storage) => Object.fromEntries(Array.from({ length: storage.length }, (_, index) => [storage.key(index)!, storage.getItem(storage.key(index)!)!]));
