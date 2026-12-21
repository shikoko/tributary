// The setup window's pictures: the app icon, and the warning sign beside a folder it can't use.

const TILE = "M924 512C924 922 922 924 512 924C102 924 100 922 100 512C100 102 102 100 512 100C922 100 924 102 924 512Z";

/** The app icon, as Tributary draws it (tools/icons/draw.py): a branch joining the main line. */
export function logo(size: number): string {
  return `<svg class="logo" width="${size}" height="${size}" viewBox="100 100 824 824" aria-hidden="true">
    <defs>
      <linearGradient id="tile" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#1c2333"/><stop offset="1" stop-color="#0b0e14"/></linearGradient>
      <linearGradient id="branch" gradientUnits="userSpaceOnUse" x1="0" y1="924" x2="0" y2="330"><stop offset="0" stop-color="#ff4f9a"/><stop offset="1" stop-color="#8f6bff"/></linearGradient>
      <mask id="holes" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><rect width="1024" height="1024" fill="#fff"/><circle cx="380" cy="330" r="40"/><circle cx="380" cy="760" r="30"/></mask>
      <clipPath id="clip"><path d="${TILE}"/></clipPath>
    </defs>
    <path d="${TILE}" fill="url(#tile)"/>
    <g clip-path="url(#clip)">
      <g mask="url(#holes)">
        <g fill="none" stroke-width="96">
          <path d="M700 1060V700C700 520 380 520 380 330" stroke="url(#branch)"/>
          <path d="M380 1060V-40" stroke="#fff"/>
        </g>
        <circle cx="380" cy="330" r="104" fill="#fff"/>
        <circle cx="380" cy="760" r="76" fill="#fff"/>
      </g>
    </g>
    <path d="${TILE}" fill="none" stroke="rgb(255 255 255 / 0.12)" stroke-width="5"/>
  </svg>`;
}

export const WARNING = `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5L15 14H1Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6v3.6M8 11.6v.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
