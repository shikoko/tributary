// One kind of setting on the import page: a checkbox to leave it out, and a row that opens to
// what's added and what changes. Only the checkbox turns it on or off; the row only opens.
import type { ReactNode } from "react";
import { changeCount, type ImportKind } from "../../app/settingsImport/plan";
import type { Added, Change, KindId } from "../../app/settingsImport/setting";
import type { Appearance } from "../../lib/appearance";
import { lookOf } from "../../lib/themes/look";
import { usePresence } from "../../lib/usePresence";
import { list, t } from "../../i18n";
import { ChevronDownIcon, ChevronRightIcon, ColumnsIcon, ContrastIcon, DiffIcon, FetchIcon, FolderIcon, ForkIcon, GearIcon, HistoryIcon, LockIcon, PaletteIcon, AiIcon, SidebarIcon, TerminalIcon, UserIcon, WindowIcon } from "../Icons";
import { IdentityBadge } from "../IdentityBadge";
import { ThemePicture } from "../themes/ThemePicture";

/** As Settings calls each kind, with its icon there. */
export const KIND_NAMES: Record<KindId, { title: string; icon: ReactNode }> = {
  themes: { title: t("themes.themes"), icon: <PaletteIcon size={16} /> },
  commands: { title: t("customCommands.customCommands"), icon: <TerminalIcon size={16} /> },
  identities: { title: t("settingsSections.identities"), icon: <UserIcon size={16} /> },
  appearance: { title: t("settingsSections.appearance"), icon: <ContrastIcon size={16} /> },
  commitList: { title: t("settingsSections.commitList"), icon: <ColumnsIcon size={16} /> },
  sidebar: { title: t("settingsSections.sidebar"), icon: <SidebarIcon size={16} /> },
  general: { title: t("settingsSections.general"), icon: <GearIcon size={16} /> },
  accounts: { title: t("settingsSections.accounts"), icon: <UserIcon size={16} /> },
  forks: { title: t("settingsSections.forks"), icon: <ForkIcon size={16} /> },
  fetching: { title: t("settingsSections.fetching"), icon: <FetchIcon size={16} /> },
  history: { title: t("common.localHistory"), icon: <HistoryIcon size={16} /> },
  files: { title: t("settingsSections.largeFilesAndGitLfs"), icon: <LockIcon size={16} /> },
  diffs: { title: t("settingsImport.diffs"), icon: <DiffIcon size={16} /> },
  ai: { title: t("settingsSections.ai"), icon: <AiIcon size={16} /> },
  layout: { title: t("settingsImport.panelsAndSizes"), icon: <WindowIcon size={16} /> },
  repositories: { title: t("customCommandDialog.repositories"), icon: <FolderIcon size={16} /> },
};

/** The kind in a line, while its row is closed: "Harbour, Paper Lantern", or "Compact rows: On, Dates: Exact". */
function summary({ added, changes }: ImportKind): string {
  if (added.length > 0) return list(added.map(({ name }) => name));
  const changing = changes.filter(({ stays }) => stays === undefined);
  if (changing.length === 0) return changes[0]?.stays ?? "";
  return changing.map(({ label, to }) => (to === undefined ? label : t("settingsImport.labelValue", { label, value: to }))).join(" · ");
}

const Dot = ({ colour }: { colour: string }) => <i className="import-dot" style={{ background: colour }} />;

function ChangeLine({ change: { label, from, to, colours, stays } }: { change: Change }) {
  return (
    <div className="import-line">
      <dt>{label}</dt>
      <dd>
        {stays}
        {from !== undefined && (
          <>
            <span className="import-from">
              {colours?.from && <Dot colour={colours.from} />}
              {from}
            </span>
            <span className="import-arrow">→</span>
          </>
        )}
        {to !== undefined && (
          <span className="import-to">
            {colours?.to && <Dot colour={colours.to} />}
            {to}
          </span>
        )}
      </dd>
    </div>
  );
}

const Picture = ({ appearance, id }: { appearance: Appearance; id: string }) => (
  <span className="import-theme">
    <ThemePicture look={lookOf(appearance, id)} />
  </span>
);

function AddedLine({ kind, item, themes }: { kind: KindId; item: Added; themes: Appearance }) {
  return (
    <li className="import-added">
      {kind === "themes" && <Picture appearance={themes} id={item.id} />}
      {kind === "identities" && <IdentityBadge identity={{ id: item.id, label: item.name }} size={22} />}
      <span className="import-added-text">
        <span>{item.name}</span>
        {item.code && <code>{item.code}</code>}
        {item.detail && <small>{item.detail}</small>}
      </span>
    </li>
  );
}

interface Props {
  kind: ImportKind;
  /** The appearance with the new themes in it, for their pictures. */
  themes: Appearance;
  on: boolean;
  onTick: () => void;
  open: boolean;
  onOpen: () => void;
  /** Above the list of what changes: how the window will look. */
  children?: ReactNode;
}

export function ImportRow({ kind, themes, on, onTick, open, onOpen, children }: Props) {
  const { title, icon } = KIND_NAMES[kind.id];
  const details = (
    <div className="import-details" id={`import-${kind.id}`}>
      {children}
      {kind.added.length > 0 && (
        <ul className={kind.id === "themes" ? "import-themes" : undefined}>
          {kind.added.map((item) => (
            <AddedLine key={item.id} kind={kind.id} item={item} themes={themes} />
          ))}
        </ul>
      )}
      {kind.changes.length > 0 && (
        <dl>
          {kind.changes.map((change, index) => (
            <ChangeLine key={`${index}:${change.label}`} change={change} />
          ))}
        </dl>
      )}
    </div>
  );
  const shown = usePresence(open, details, 180);
  const changed = changeCount(kind);
  return (
    <section className={`import-row${on ? "" : " off"}`} aria-label={title}>
      <div className="import-row-head">
        <input type="checkbox" checked={on} onChange={onTick} aria-label={t("settingsImport.importName", { name: title })} />
        <button type="button" className="import-row-open" aria-expanded={open} aria-controls={open ? `import-${kind.id}` : undefined} onClick={onOpen}>
          <span className="import-row-icon">{icon}</span>
          <span className="import-row-text">
            <span>{title}</span>
            {!open && <small>{summary(kind)}</small>}
          </span>
          {!open && kind.id === "themes" && <span className="import-row-themes">{kind.added.slice(0, 3).map(({ id }) => <Picture key={id} appearance={themes} id={id} />)}</span>}
          {kind.added.length > 0 && <Count text={t("settingsImport.countNew", { count: kind.added.length })} isNew />}
          {changed > 0 && <Count text={t("settingsImport.countChanged", { count: changed })} />}
          <span className="import-row-arrow">{open ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}</span>
        </button>
      </div>
      {shown.shown && (
        <div className={`slide-down${shown.closing ? " closing" : ""}`}>
          <div>{shown.content}</div>
        </div>
      )}
    </section>
  );
}

/** "2 new", in a chip. */
const Count = ({ text, isNew = false }: { text: string; isNew?: boolean }) => (
  <span className={`import-chip${isNew ? " new" : ""}`}>
    <span className="chip-text">{text}</span>
  </span>
);
