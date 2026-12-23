/** A lane's colour, from the graph colours in use (ThemeContext). */
export function laneColor(column: number, lanes: string[]): string {
  return lanes[column % lanes.length];
}

/** `#rrggbb` → `rgba(r, g, b, alpha)`. */
export function withAlpha(hex: string, alpha: number): string {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

/** A stable colour for an author, based on their email, from the theme's for avatars (ThemeContext). */
export function avatarColor(key: string, colours: string[]): string {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return colours[Math.abs(hash) % colours.length];
}
