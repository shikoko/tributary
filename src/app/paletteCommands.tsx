import { fullRefName, type Action, type RepoSnapshot } from "../api";
import type { Command } from "../components/CommandPalette";
import type { LabelPlace } from "../components/commitList/layout";
import {
  ActivityIcon,
  BranchIcon,
  CloudIcon,
  EyeIcon,
  EyeOffIcon,
  GearIcon,
  MergeIcon,
  RebaseIcon,
  SidebarIcon,
  TerminalIcon,
  UserIcon,
  ViewIcon,
} from "../components/Icons";
import { canStageAll, filesToUnstage } from "../lib/conflictedFiles";
import { labelledRows } from "../lib/refs";
import { commandsFor, placeholdersOf, typedLine, type CustomCommand } from "../lib/customCommands";
import { splitRemoteBranch } from "../menus";
import { commandsIn, shortcutLabel } from "./appCommand";
import type { AppMenuDefinition } from "./appMenus";
import type { Focus } from "./constants";
import type { Preferences } from "./usePreferences";
import { KindIcon } from "../components/PlacePicture";
import { t } from "../i18n";

/** What the command palette needs from the app. */
export interface PaletteContext {
  menus: AppMenuDefinition[];
  snapshot: RepoSnapshot;
  tabs: { path: string; name: string }[];
  canChange: boolean;
  /** Local branch names, to know which remote branches can be checked out. */
  localBranches: Set<string>;
  /** The checked-out branch, or "HEAD". */
  branchLabel: string;
  /** Something is highlighted. */
  focused: boolean;
  preferences: Preferences;
  run: (action: Action, options?: { quiet?: boolean }) => void;
  switchTab: (path: string) => void;
  setFocus: (focus: Focus | null) => void;
  setHidden: (names: string[], hidden: boolean) => void;
  openSettings: () => void;
  highlightMine: () => void;
  /** Your custom commands: those offered in the palette run on what's checked out. */
  customCommands?: {
    list: CustomCommand[];
    pick: (command: CustomCommand) => void;
    /** Make a new one, offered in the palette. */
    add: () => void;
    /** Settings, at Custom commands. */
    manage: () => void;
  };
}

/** Everything the command palette can do: the menu bar's commands, plus one for each branch and tab. */
export function paletteCommands(ctx: PaletteContext): Command[] {
  const { menus, snapshot, tabs, canChange, localBranches, branchLabel, preferences } = ctx;
  const { activityOpen, setActivityOpen, sidebarOpen, setSidebarOpen, dense, setDense, columnOptions, setColumnOptions } = preferences;
  const run = (action: Action, options?: { quiet?: boolean }) => ctx.run(action, options);
  const list: Command[] = [];
  const seen = new Set<string>();
  const add = (command: Command, enabled = true) => {
    if (!enabled || seen.has(command.id)) return;
    seen.add(command.id);
    list.push(command);
  };
  for (const m of menus) {
    for (const entry of commandsIn(m.entries)) {
      if (entry.enabled === false) continue;
      const label = entry.checked === undefined ? entry.label : `${entry.checked ? t("paletteCommands.turnOff") : t("paletteCommands.turnOn")}: ${entry.label}`;
      add({ id: entry.id, label, icon: entry.icon, keywords: entry.keywords, group: m.id === "repository" || m.id === "view" ? m.label : undefined, shortcut: entry.keys && shortcutLabel(entry.keys), run: entry.run });
    }
  }
  for (const tab of tabs) {
    if (tab.path !== snapshot.path) add({ id: `tab:${tab.path}`, label: t("paletteCommands.switchToTabname", { tabName: tab.name }), group: t("paletteCommands.tab"), run: () => ctx.switchTab(tab.path) });
  }
  if (snapshot.worktree && canChange) {
    add({ id: "stage-all", label: t("paletteCommands.stageAllChanges"), group: t("paletteCommands.changes"), run: () => run({ kind: "stageAll" }, { quiet: true }) }, canStageAll(snapshot.worktree));
    add({ id: "unstage-all", label: t("paletteCommands.unstageAllChanges"), group: t("paletteCommands.changes"), run: () => run({ kind: "unstageAll" }, { quiet: true }) }, filesToUnstage(snapshot.worktree).length > 0);
  }
  if (snapshot.operation && snapshot.operation.kind !== "other" && canChange) {
    add({ id: "continue", label: t("paletteCommands.continueTheKind", { kind: snapshot.operation.kind }), group: t("paletteCommands.inProgress"), run: () => run({ kind: "continueOperation" }) });
    add({ id: "abort", label: t("paletteCommands.abortTheKind", { kind: snapshot.operation.kind }), group: t("paletteCommands.inProgress"), run: () => run({ kind: "abortOperation" }) });
  }
  for (const commit of labelledRows(snapshot)) {
    for (const ref of commit.refs) {
      if (ref.kind === "branch" && !ref.current && canChange) {
        add({ id: `checkout:${ref.name}`, label: t("paletteCommands.checkOutRefname", { refName: ref.name }), icon: <BranchIcon />, group: t("common.branch"), run: () => run({ kind: "checkoutBranch", name: ref.name }) });
      }
      if (ref.kind === "remote" && canChange) {
        const { branch } = splitRemoteBranch(ref.name, snapshot.remotes);
        if (!localBranches.has(branch)) {
          add({ id: `track:${ref.name}`, label: t("paletteCommands.checkOutBranchTrackingRefname", { branch, refName: ref.name }), icon: <CloudIcon />, group: t("common.branch"), run: () => run({ kind: "checkoutRemoteBranch", name: ref.name }) });
        }
      }
      if ((ref.kind === "branch" || ref.kind === "remote" || ref.kind === "tag") && !ref.current) {
        if (canChange && snapshot.headBranch && !snapshot.operation) {
          add({ id: `merge:${ref.name}`, label: t("paletteCommands.mergeRefnameIntoBranchlabel", { refName: ref.name, branchLabel }), icon: <MergeIcon />, group: t("common.branch"), run: () => run({ kind: "merge", target: ref.name }) });
          add({ id: `rebase:${ref.name}`, label: t("paletteCommands.rebaseBranchlabelOntoRefname", { branchLabel, refName: ref.name }), icon: <RebaseIcon />, group: t("common.branch"), run: () => run({ kind: "rebase", onto: ref.name }) });
        }
        add({ id: `focus:${ref.name}`, label: t("paletteCommands.highlightRefnameSHistory", { refName: ref.name }), icon: <EyeIcon />, group: t("common.view"), run: () => ctx.setFocus({ kind: "history", name: ref.name, commitId: commit.id }) });
        const name = fullRefName(ref);
        if (name) add({ id: `hide:${name}`, label: t("paletteCommands.hideRefname", { refName: ref.name }), icon: <EyeOffIcon />, group: t("common.view"), run: () => ctx.setHidden([name], true) });
      }
    }
  }
  for (const ref of snapshot.hiddenRefs) {
    const name = fullRefName(ref);
    if (name) add({ id: `show:${name}`, label: t("paletteCommands.showRefname", { refName: ref.name }), icon: <EyeIcon />, group: t("common.view"), run: () => ctx.setHidden([name], false) });
  }
  if (ctx.customCommands) {
    const custom = ctx.customCommands;
    const group = t("customCommands.customCommand");
    for (const command of commandsFor(custom.list, "palette", snapshot.path)) {
      const asks = placeholdersOf(command).asks.length > 0;
      add({
        id: `custom:${command.id}`,
        label: asks ? `${command.name}…` : command.name,
        icon: <KindIcon kind={command.kind} />,
        group,
        keywords: typedLine(command),
        run: () => custom.pick(command),
      });
    }
    if (custom.list.length > 0) add({ id: "custom-edit", label: t("customCommands.editCustomCommands"), icon: <TerminalIcon />, group, run: custom.manage });
    else add({ id: "custom-add", label: t("customCommands.setUpACustomCommand"), icon: <TerminalIcon />, group, run: custom.add });
  }
  add({ id: "settings", label: t("paletteCommands.settings"), icon: <GearIcon />, shortcut: shortcutLabel("CmdOrCtrl+,"), run: ctx.openSettings });
  if (ctx.focused) add({ id: "unfocus", label: t("paletteCommands.stopHighlighting"), icon: <EyeIcon />, group: t("common.view"), run: () => ctx.setFocus(null) });
  add({ id: "activity", label: activityOpen ? t("paletteCommands.hideActivity") : t("paletteCommands.showActivity"), icon: <ActivityIcon />, group: t("common.view"), run: () => setActivityOpen(!activityOpen) });
  add({ id: "mine", label: t("paletteCommands.highlightMyCommits"), icon: <UserIcon />, group: t("common.view"), run: ctx.highlightMine }, Boolean(snapshot.user));
  add({ id: "sidebar", label: sidebarOpen ? t("paletteCommands.hideBranchesSidebar") : t("paletteCommands.showBranchesSidebar"), icon: <SidebarIcon />, group: t("common.view"), run: () => setSidebarOpen(!sidebarOpen) });
  add({ id: "dense", label: dense ? t("paletteCommands.normalRows") : t("paletteCommands.compactRows"), icon: <ViewIcon />, group: t("common.view"), run: () => setDense(!dense) });
  // The places the branch labels aren't in now.
  const labels = columnOptions.labels ?? "column";
  const placeLabels = (place: LabelPlace, label: string) =>
    add({ id: `labels-${place}`, label, icon: <ViewIcon />, group: t("common.view"), run: () => setColumnOptions({ ...columnOptions, labels: place }) }, labels !== place);
  placeLabels("column", t("paletteCommands.branchLabelsInAColumn"));
  placeLabels("message", t("paletteCommands.branchLabelsBesideTheMessage"));
  placeLabels("under", t("paletteCommands.branchLabelsUnderTheMessage"));
  return list;
}
