// Icons for the things the interface shows: folders and files, code, comments, the terminal, a laptop and the cloud, people, AI, GitHub, and more.
import { Icon, type IconProps } from "./Icon";

export const FolderIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3H6l1.5 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
  </Icon>
);

/** A speech bubble: comments, like a pull request's on a line. */
export const CommentIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 3.5A1.5 1.5 0 0 1 4 2h8a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 12 11H7l-3 2.5V11a1.5 1.5 0 0 1-1.5-1.5z" />
  </Icon>
);

/** A globe: places on the network (remotes). */
export const GlobeIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="6" />
    <path d="M2 8h12M8 2c1.9 1.7 2.75 3.8 2.75 6S9.9 12.3 8 14M8 2C6.1 3.7 5.25 5.8 5.25 8S6.1 12.3 8 14" />
  </Icon>
);

/** A key: signing commits. */
export const KeyIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="5.25" cy="10.75" r="3" />
    <path d="M7.4 8.6 13.5 2.5M11 5l1.75 1.75M9.5 6.5l1.25 1.25" />
  </Icon>
);

/** Angle brackets: code, for opening in an editor. */
export const CodeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" />
  </Icon>
);

/** Curly braces: a value put in, like {branch}. */
export const BracesIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 2.75c-1.25 0-1.75.6-1.75 1.75v1.6c0 .9-.45 1.4-1.5 1.9 1.05.5 1.5 1 1.5 1.9v1.6c0 1.15.5 1.75 1.75 1.75M10 2.75c1.25 0 1.75.6 1.75 1.75v1.6c0 .9.45 1.4 1.5 1.9-1.05.5-1.5 1-1.5 1.9v1.6c0 1.15-.5 1.75-1.75 1.75" />
  </Icon>
);

/** A prompt in a window: a terminal. */
export const FileIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 1.75h5.25l2.75 3v9.5H4z" />
    <path d="M9.25 1.75v3H12" />
  </Icon>
);

export const PlayIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 3.25v9.5L12.5 8z" />
  </Icon>
);

export const TerminalIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.75" />
    <path d="M4.5 6.5 6.5 8l-2 1.5M8 10h3.5" />
  </Icon>
);

/** A page with lines and a tag's notch: a release's notes. */
export const NotesIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 1.75h5.5L12.5 4.75v9.5H4z" />
    <path d="M6 7h4.5M6 9.5h4.5M6 12h2.5" />
  </Icon>
);

/** Two columns: before and after, side by side. */
export const SplitIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="1.75" y="2.5" width="12.5" height="11" rx="1.75" />
    <path d="M8 2.5v11M3.75 6h2.5M3.75 9h2.5M9.75 6h2.5M9.75 9h2.5" />
  </Icon>
);

/** Lines of text, one running on round the end onto the next: long lines wrapped. */
export const WrapIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 3.5h12M2 8h9.25a2.25 2.25 0 0 1 0 4.5H8.5M10 11l-1.5 1.5L10 14M2 12.5h3.5" />
  </Icon>
);

/** A circle, half filled: light and dark, for the appearance settings. */
export const ContrastIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M8 2.25a5.75 5.75 0 0 1 0 11.5z" fill="currentColor" stroke="none" />
  </Icon>
);

export const LaptopIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="3.5" width="10" height="7" rx="1" />
    <path d="M1.5 12.5h13" />
  </Icon>
);

export const CloudIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 12.5h7a2.75 2.75 0 0 0 .2-5.5A3.75 3.75 0 0 0 4.6 6.6 3 3 0 0 0 4.5 12.5z" />
  </Icon>
);

/** A broom, for cleaning up (pruning branches). */
export const BroomIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M13.5 2.5 8.6 7.4" />
    <path d="M6.6 6.6 9.4 9.4 7 13.5H3.6c-.6-1.4-.9-3-.5-4.4z" />
    <path d="M5.2 13.5 6.4 11M3.6 11.2l2-1.4" />
  </Icon>
);

export const ActivityIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
    <path d="M4.5 6l2 2-2 2M8 10.5h3.5" />
  </Icon>
);

/** GitHub's mark (Octicons' mark-github, MIT), filled rather than drawn. */
export const GitHubIcon = (p: IconProps) => (
  <Icon {...p} fill="currentColor" stroke="none">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </Icon>
);

export const UserIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="5.5" r="2.5" />
    <path d="M3 13.5c.6-2.4 2.6-4 5-4s4.4 1.6 5 4" />
  </Icon>
);

/** A sparkle: something new. */
export const SparkleIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 2.5l1.3 3.6 3.7 1.4-3.7 1.4L8 12.5 6.7 8.9 3 7.5l3.7-1.4z" />
    <path d="M12.5 11v3M11 12.5h3" />
  </Icon>
);

/** Two sparkles: written with AI. */
export const AiIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6.5 2.5c.4 2.3 1.2 3.1 3.5 3.5-2.3.4-3.1 1.2-3.5 3.5C6.1 7.2 5.3 6.4 3 6c2.3-.4 3.1-1.2 3.5-3.5z" fill="currentColor" strokeWidth={1} />
    <path d="M11.5 9.5c.25 1.3.7 1.75 2 2-1.3.25-1.75.7-2 2-.25-1.3-.7-1.75-2-2 1.3-.25 1.75-.7 2-2z" fill="currentColor" strokeWidth={1} />
  </Icon>
);

/** Two people: the team. */
export const TeamIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="6" cy="5.5" r="2.25" />
    <path d="M1.75 13.25c.5-2.2 2.2-3.6 4.25-3.6s3.75 1.4 4.25 3.6" />
    <path d="M10.25 3.4a2.25 2.25 0 0 1 0 4.2" />
    <path d="M11.6 9.9c1.4.4 2.3 1.6 2.65 3.35" />
  </Icon>
);

/** Four squares: workspaces, every repository at a glance. */
export const WorkspacesIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
    <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
    <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
    <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
  </Icon>
);

/** Two arrows passing, for moving settings in and out (export and import). */
export const TransferIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 5.5h9.5M10 3l2.5 2.5L10 8" />
    <path d="M13 10.5H3.5M6 8l-2.5 2.5L6 13" />
  </Icon>
);

/** A painter's palette: the themes. */
export const PaletteIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 2.25a5.75 5.75 0 1 0 0 11.5c.9 0 1.4-.6 1.4-1.3 0-.9-.7-1.1-.7-1.9 0-.7.5-1.2 1.3-1.2h1.5c1.3 0 2.25-.9 2.25-2.3 0-2.7-2.5-4.8-5.75-4.8Z" />
    <circle cx="5.2" cy="8.2" r="0.6" fill="currentColor" />
    <circle cx="6.8" cy="5.4" r="0.6" fill="currentColor" />
    <circle cx="10" cy="5.6" r="0.6" fill="currentColor" />
  </Icon>
);

/** The sun and the moon: light themes and dark ones. */
export const SunIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="2.6" />
    <path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" />
  </Icon>
);

export const MoonIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M13.25 9.6A5.6 5.6 0 0 1 6.4 2.75a5.5 5.5 0 1 0 6.85 6.85Z" />
  </Icon>
);

/** The mouse's pointer: something to click. */
export const PointerIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 3l8.5 5-3.7 1L7 12.8z" />
  </Icon>
);
