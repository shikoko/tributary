// Icons for the interface's controls: close, search, chevrons, add and remove, edit, copy, show and hide, settings, and what's going on (a spinner, a warning).
import { Icon, type IconProps } from "./Icon";

export const RefreshIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
    <path d="M12.5 1.5v3h-3" />
  </Icon>
);

export const CloseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Icon>
);

export const SearchIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="7" cy="7" r="4.5" />
    <path d="M10.5 10.5 14 14" />
  </Icon>
);

export const ChevronDownIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 6l4 4 4-4" />
  </Icon>
);

export const ChevronLeftIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M10 4L6 8l4 4" />
  </Icon>
);

export const ChevronRightIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 4l4 4-4 4" />
  </Icon>
);

export const ChevronUpIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 10l4-4 4 4" />
  </Icon>
);

/** Lines from long to short beside an arrow down: a list from its usual start. */
export const SortDownIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 3v10M2 10.5 4.5 13 7 10.5" />
    <path d="M9.5 4h4.5M9.5 8h3.25M9.5 12h2" />
  </Icon>
);

/** The other way round. */
export const SortUpIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 13V3M2 5.5 4.5 3 7 5.5" />
    <path d="M9.5 4h2M9.5 8h3.25M9.5 12h4.5" />
  </Icon>
);

/** Up to the top: unlike PushIcon, with nothing over it. */
export const ArrowUpIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 13V3.5M3.8 7.7L8 3.5l4.2 4.2" />
  </Icon>
);

export const PlusIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 3v10M3 8h10" />
  </Icon>
);

export const MinusIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 8h10" />
  </Icon>
);

export const TrashIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 8.6a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9l.7-8.6" />
  </Icon>
);

export const PencilIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M10.5 2.5 13.5 5.5 6 13H3v-3z" />
  </Icon>
);

/** Two sliders, for view settings. */
export const ViewIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 5h11M2.5 11h11" />
    <circle cx="6" cy="5" r="1.75" style={{ fill: "var(--bg-panel)" }} />
    <circle cx="10.5" cy="11" r="1.75" style={{ fill: "var(--bg-panel)" }} />
  </Icon>
);

/** A panel on the left, for the sidebar. */
export const SidebarIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="2" y="3" width="12" height="10" rx="1.5" />
    <path d="M6 3v10" />
  </Icon>
);

export const EyeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
    <circle cx="8" cy="8" r="2" />
  </Icon>
);

export const KeyboardIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="1.5" y="4" width="13" height="8" rx="1.5" />
    <path d="M4 7h1M7 7h1M10 7h2M4.5 9.5h7" />
  </Icon>
);

export const CheckIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 8.5l3 3 7-7" />
  </Icon>
);

/** Putting something back as it was. */
export const UndoIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 3 3 6l3 3" />
    <path d="M3 6h6.5a3.5 3.5 0 0 1 0 7H6" />
  </Icon>
);

export const CopyIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
    <path d="M10.5 3.5V3A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.5" />
  </Icon>
);

/** The Tributary mark: two branches flowing into the main line. */
export const EyeOffIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6.6 3.7A7.4 7.4 0 0 1 8 3.5c3.5 0 6 4.5 6 4.5a12 12 0 0 1-1.6 2.1M4.2 4.9C2.8 6 2 8 2 8s2.5 4.5 6 4.5c1.2 0 2.3-.4 3.2-1" />
    <path d="M6.6 6.7a2 2 0 0 0 2.7 2.7" />
    <path d="M2 2l12 12" />
  </Icon>
);

export const PinIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9.8 2l4.2 4.2-2 .8-2.2 2.2.3 2.8-1 1-2.6-2.6L3 14l3.4-3.5L3.8 7.9l1-1 2.8.3L9.8 5z" />
  </Icon>
);

export const ExternalLinkIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5" />
    <path d="M11.5 9.5v2.5a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 12V6A1.5 1.5 0 0 1 4 4.5h2.5" />
  </Icon>
);

export const GripIcon = (p: IconProps) => (
  <Icon {...p} stroke="none" fill="currentColor">
    <circle cx="6" cy="4" r="1.1" />
    <circle cx="10" cy="4" r="1.1" />
    <circle cx="6" cy="8" r="1.1" />
    <circle cx="10" cy="8" r="1.1" />
    <circle cx="6" cy="12" r="1.1" />
    <circle cx="10" cy="12" r="1.1" />
  </Icon>
);

/** An "i" in a circle: information, a guide. */
export const InfoIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="6" />
    <path d="M8 7.5v3.5M8 5h.01" />
  </Icon>
);

export const ColumnsIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="2" y="3" width="12" height="10" rx="1.5" />
    <path d="M6 3v10M10 3v10" />
  </Icon>
);

/** A cog, for settings. */
export const GearIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="2" />
    <path d="M8 1.75v1.5M8 12.75v1.5M14.25 8h-1.5M3.25 8h-1.5M12.42 3.58l-1.06 1.06M4.64 11.36l-1.06 1.06M12.42 12.42l-1.06-1.06M4.64 4.64 3.58 3.58" />
    <circle cx="8" cy="8" r="4.25" />
  </Icon>
);

/** A bell, for notifications. */
export const BellIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 11.5V7a4 4 0 0 1 8 0v4.5l1 1H3z" />
    <path d="M6.75 14a1.4 1.4 0 0 0 2.5 0" />
  </Icon>
);

/** An arrow down onto a line: download (an update). */
export const DownloadIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 2.5v7.5M4.75 7 8 10.25 11.25 7" />
    <path d="M3 13.5h10" />
  </Icon>
);

/** An arrow up and out of a box: sharing something with other people. */
export const ShareIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 10V2.25M4.75 5.5 8 2.25l3.25 3.25" />
    <path d="M3 8.5v3.75a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5V8.5" />
  </Icon>
);

/** A clock, for what happens at a set time (Fetch latest). */
/** Three quarters of a circle: something running, turned by its CSS (a pull request's checks). */
export const SpinnerIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M13.75 8A5.75 5.75 0 1 1 8 2.25" />
  </Icon>
);

/** A dot, filled: something that's open, like an app a custom command started. */
export const DotIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="3.5" fill="currentColor" stroke="none" />
  </Icon>
);

export const ClockIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M8 4.75V8l2.25 1.5" />
  </Icon>
);

/** A triangle with an exclamation mark. */
export const WarningIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 2.2 14.2 13H1.8z" />
    <path d="M8 6.5v3" />
    <path d="M8 11.4v.1" />
  </Icon>
);
