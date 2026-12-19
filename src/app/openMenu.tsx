// The toolbar's Open menu: the repository on its website, its folder, the editor and
// terminal chosen in Settings, and custom commands set to be there.
import type { InstalledApp, RepoSnapshot } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import { CodeIcon, CopyIcon, ExternalLinkIcon, FolderIcon, TerminalIcon } from "../components/Icons";
import { copyText } from "../lib/clipboard";
import { isMac } from "../lib/platform";
import { openInBrowser, siteName, webRemote } from "../lib/weblinks";
import { t } from "../i18n";

export function openMenuItems(options: {
  snapshot: RepoSnapshot;
  editor: InstalledApp | null;
  terminal: InstalledApp | null;
  reveal: () => void;
  openIn: (app: InstalledApp) => void;
  notify: (text: string) => void;
  /** Custom commands offered here, as menu items. */
  custom?: MenuItem[];
}): MenuItem[] {
  const { snapshot, editor, terminal, reveal, openIn, notify, custom = [] } = options;
  const remote = webRemote(snapshot);
  const items: MenuItem[] = [];
  if (remote) items.push({ label: t("common.openOnSite", { site: siteName(remote) }), icon: <ExternalLinkIcon />, url: remote.url, onSelect: () => openInBrowser(remote.url) });
  items.push({ label: isMac ? t("common.showInFinder") : t("common.showInExplorer"), icon: <FolderIcon />, onSelect: reveal });
  if (editor) items.push({ label: t("openMenu.openInEditorname", { editorName: editor.name }), icon: <CodeIcon />, separated: true, onSelect: () => openIn(editor) });
  if (terminal) items.push({ label: t("openMenu.openInTerminalname", { terminalName: terminal.name }), icon: <TerminalIcon />, separated: !editor, onSelect: () => openIn(terminal) });
  // Custom commands, together after the apps.
  items.push(...custom.map((item, index) => (index === 0 ? { ...item, separated: true } : item)));
  items.push({
    label: t("openMenu.copyTheFoldersPath"),
    icon: <CopyIcon />,
    separated: true,
    onSelect: () => {
      void copyText(snapshot.path);
      notify(t("openMenu.copiedTheFoldersPath"));
    },
  });
  return items;
}
