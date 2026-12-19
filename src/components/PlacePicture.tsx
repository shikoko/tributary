// Small pictures of where a custom command is started (the command palette, the toolbar's
// Open menu, a commit's or a branch's menu), for Settings. They're drawn with the app's own
// menus and palette, in its theme and language, the command in them by its name: not
// screenshots, which would show another theme, another language, or someone else's work.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { CommandKind, CommandPlace } from "../lib/customCommands";
import { isMac } from "../lib/platform";
import {
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  FetchIcon,
  FileIcon,
  FolderIcon,
  GearIcon,
  GlobeIcon,
  HistoryIcon,
  BranchPlusIcon,
  PullIcon,
  PushIcon,
  SearchIcon,
  TerminalIcon,
} from "./Icons";
import { t } from "../i18n";

/** The size a picture is drawn at, before it's made to fit: about a quarter of a window. */
const WIDTH = 500;
const HEIGHT = 217;

/** The icon of a command that does `kind`. */
export function KindIcon({ kind, size = 16 }: { kind: CommandKind; size?: number }) {
  if (kind === "file") return <FileIcon size={size} />;
  if (kind === "web") return <GlobeIcon size={size} />;
  return <TerminalIcon size={size} />;
}

interface Props {
  place: CommandPlace;
  /** The command's name, as it will show there. */
  name: string;
  kind: CommandKind;
  /** It's an item of the commit or branch menu itself, not under Custom commands. */
  direct: boolean;
  /** The repository's website, like "GitHub", for "Open on GitHub". */
  site: string;
}

/** One item of a drawn menu. */
interface Item {
  label: string;
  icon: ReactNode;
  /** A line above it. */
  separated?: boolean;
  /** The command's own item, picked out. */
  lit?: boolean;
  /** It opens the submenu beside the menu. */
  submenu?: boolean;
}

function Menu({ items, className }: { items: Item[]; className: string }) {
  return (
    <div className={`context-menu place-menu ${className}`}>
      {items.map((item) => (
        <div key={item.label}>
          {item.separated && <div className="menu-separator" />}
          <div className={`menu-item${item.lit ? " open place-lit" : item.submenu ? " open" : ""}`}>
            <span className="menu-icon">{item.icon}</span>
            <span className="menu-label">{item.label}</span>
            {item.submenu && (
              <span className="menu-chevron">
                <ChevronRightIcon size={12} />
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Rows of a commit list, their words left out: what a menu opens over. */
function Rows({ lit, pill }: { lit?: number; pill?: string }) {
  return (
    <div className="place-rows">
      {[0.62, 0.48, 0.7, 0.4, 0.56, 0.66].map((width, index) => (
        <div key={index} className={`place-row${index === lit ? " lit" : ""}`}>
          <span className="place-dot" />
          {pill && index === lit && (
            <span className="place-pill">
              <span className="chip-text">{pill}</span>
            </span>
          )}
          <span className="place-bar" style={{ width: `${width * 100}%` }} />
        </div>
      ))}
    </div>
  );
}

/** What the picture shows: the place, with the command in it. */
function Scene({ place, name, kind, direct, site }: Props) {
  const icon = <KindIcon kind={kind} />;
  const custom: Item = {
    label: t("customCommands.customCommands"),
    icon: <TerminalIcon />,
    separated: true,
    submenu: true,
  };
  const submenu: Item[] = [
    { label: name, icon, lit: true },
    {
      label: t("customCommands.editCustomCommands"),
      icon: <GearIcon />,
      separated: true,
    },
  ];
  if (place === "palette") {
    const typed = name.split(/\s+/)[0]?.toLowerCase() ?? "";
    return (
      <>
        <Rows />
        <div className="palette place-palette">
          <div className="palette-input">
            <SearchIcon size={15} />
            <span className="place-typed">{typed}</span>
          </div>
          <div className="palette-list">
            <div className="palette-item active">
              <span className="palette-icon">{icon}</span>
              <span className="palette-label">{name}</span>
              <span className="palette-group">{t("customCommands.customCommand")}</span>
            </div>
          </div>
        </div>
      </>
    );
  }
  if (place === "open") {
    return (
      <>
        <div className="place-toolbar">
          <span className="place-tool">
            <FetchIcon size={14} />
          </span>
          <span className="place-tool">
            <PullIcon size={14} />
          </span>
          <span className="place-tool">
            <PushIcon size={14} />
          </span>
          <span className="place-tool lit">
            <ExternalLinkIcon size={14} />
          </span>
        </div>
        <Rows />
        <Menu
          className="place-open-menu"
          items={[
            {
              label: t("common.openOnSite", { site }),
              icon: <ExternalLinkIcon />,
            },
            {
              label: isMac ? t("common.showInFinder") : t("common.showInExplorer"),
              icon: <FolderIcon />,
            },
            { label: name, icon, separated: true, lit: true },
            {
              label: t("openMenu.copyTheFoldersPath"),
              icon: <CopyIcon />,
              separated: true,
            },
          ]}
        />
      </>
    );
  }
  if (place === "commit") {
    const top: Item[] = [
      { label: t("commitMenus.copySha"), icon: <CopyIcon /> },
      { label: t("common.openOnSite", { site }), icon: <ExternalLinkIcon /> },
    ];
    return (
      <>
        <Rows lit={2} />
        <div className="place-menus">
          <Menu className="place-row-menu" items={direct ? [...top, { label: name, icon, separated: true, lit: true }] : [...top, custom]} />
          {!direct && <Menu className="place-submenu" items={submenu} />}
        </div>
      </>
    );
  }
  const branch = "main";
  const top: Item[] = [
    {
      label: t("labelMenus.highlightPillnameSHistory", { pillName: branch }),
      icon: <HistoryIcon />,
    },
    {
      label: t("labelMenus.newBranchFromPillname", { pillName: branch }),
      icon: <BranchPlusIcon />,
    },
  ];
  return (
    <>
      <Rows lit={1} pill={branch} />
      <div className="place-menus">
        <Menu className="place-row-menu" items={direct ? [...top, { label: name, icon, separated: true, lit: true }] : [...top, custom]} />
        {!direct && <Menu className="place-submenu" items={submenu} />}
      </div>
    </>
  );
}

/**
 * A small picture of `place` with the command in it, as wide as there's room for. It's for
 * the eye only: the words beside it say what it is.
 */
export function PlacePicture(props: Props) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  // Drawn at least WIDTH wide, wider when a row's menus need it (a long name, a longer language).
  const [size, setSize] = useState({ scale: 0.6, width: WIDTH });
  useLayoutEffect(() => {
    const element = box.current;
    const drawn = scene.current;
    if (!element || !drawn) return;
    const fit = () => {
      const room = element.clientWidth;
      if (room <= 0) return;
      const ratio = drawn.getBoundingClientRect().width / drawn.offsetWidth || 1;
      const left = drawn.getBoundingClientRect().left;
      const reach = Math.max(0, ...[...drawn.querySelectorAll<HTMLElement>(".place-menus .context-menu")].map((one) => (one.getBoundingClientRect().right - left) / ratio));
      const width = Math.max(WIDTH, Math.ceil(reach) + 16);
      setSize((now) => (now.width === width && now.scale === room / width ? now : { scale: room / width, width }));
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [props.place, props.name, props.direct, props.kind, props.site]);
  return (
    <div ref={box} className="place-picture" aria-hidden="true" inert>
      <div
        ref={scene}
        className={`place-scene place-in-${props.place}`}
        style={{ width: size.width, height: Math.round((size.width * HEIGHT) / WIDTH), transform: `scale(${size.scale})` }}
      >
        <Scene {...props} />
      </div>
    </div>
  );
}
