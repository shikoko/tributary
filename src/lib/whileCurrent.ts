// An answer that comes after the effect that asked for it has run again, or after its
// component has gone, is for something no longer shown: setting it would show the wrong
// repository's, commit's or file's answer, or one from before a change.

/**
 * Hands `asked`'s answer to `then`, or its failure to `failed`, only while the effect that
 * asked is current. Returns the effect's cleanup, which drops whatever comes later:
 * `useEffect(() => whileCurrent(load(path), setFound, setError), [path])`.
 *
 * Without `failed`, a failure is left unhandled, as `asked.then(then)` leaves it, and the app
 * keeps it with its problems. A throw in `then` is left unhandled too, not handed to `failed`.
 */
export function whileCurrent<T>(asked: Promise<T>, then: (answer: T) => void, failed?: (error: unknown) => void): () => void {
  let current = true;
  asked.then(
    (answer) => {
      if (current) then(answer);
    },
    (error: unknown) => {
      if (!failed) throw error;
      if (current) failed(error);
    },
  );
  return () => {
    current = false;
  };
}
