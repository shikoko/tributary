import type { RefObject } from "react";

interface Props {
  bar: RefObject<HTMLDivElement | null>;
  /** How wide the lanes on screen are: what it scrolls over. */
  lanesWidth: number;
  onPress: () => void;
  onScroll: () => void;
}

/**
 * The scrollbar along the bottom of the graph's column, for the lanes that don't fit in it
 * (useGraphScroll). It's the system's own, on an empty box as wide as the lanes: the graph is a
 * canvas that's drawn as far along as this is. The left and right arrow keys do the same from the
 * list, so this has no place of its own for the keyboard or a screen reader.
 */
export function GraphScrollbar({ bar, lanesWidth, onPress, onScroll }: Props) {
  return (
    <div className="graph-scrollbar-layer" aria-hidden>
      <div
        ref={bar}
        className="graph-scrollbar"
        tabIndex={-1}
        onScroll={onScroll}
        onMouseDown={(event) => {
          // The focus stays in the list, for the arrow keys.
          event.preventDefault();
          onPress();
        }}
      >
        <div style={{ width: lanesWidth }} />
      </div>
    </div>
  );
}
