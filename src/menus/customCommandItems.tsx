// Custom commands in the commit and branch menus: a "Custom commands" submenu with those
// offered there, each showing what it would run, and a way to change them.
import type { RepoSnapshot } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import { GearIcon, TerminalIcon } from "../components/Icons";
import { commandsFor, missingValue, placeholdersOf, previewLine, valuesFor, type CommandRepository, type CommandTarget } from "../lib/customCommands";
import type { MenuContext } from "./context";
import { t } from "../i18n";

/** What a run's values come from in the repository. */
export function commandRepository(snapshot: RepoSnapshot): CommandRepository {
  return { path: snapshot.path, headCommit: snapshot.headCommit, headBranch: snapshot.headBranch, upstream: snapshot.upstream?.name ?? null, remotes: snapshot.remotes };
}

/**
 * The commands offered in the commit or branch menu, for `target`: in a submenu, with "Edit
 * custom commands…" after them, or, when there are none, one item to set one up.
 */
export function customCommandItems(ctx: MenuContext, place: "commit" | "branch", target: CommandTarget): MenuItem[] {
  const custom = ctx.customCommands;
  if (!custom) return [];
  const commands = commandsFor(custom.list, place, ctx.snapshot.path);
  if (commands.length === 0) return [{ label: t("customCommands.setUpACustomCommand"), icon: <TerminalIcon />, onSelect: () => custom.add(place) }];
  const values = valuesFor(commandRepository(ctx.snapshot), target, custom.addresses);
  return [
    {
      label: t("customCommands.customCommands"),
      icon: <TerminalIcon />,
      onSelect: () => {},
      submenu: [
        ...commands.map((command): MenuItem => {
          const missing = missingValue(command, values);
          return {
            // One that asks for something first says so, like a dialog's item.
            label: placeholdersOf(command).asks.length > 0 ? `${command.name}…` : command.name,
            icon: <TerminalIcon />,
            detail: missing ?? previewLine(command, values),
            disabled: missing !== null,
            onSelect: () => custom.pick(command, target),
          };
        }),
        { label: t("customCommands.editCustomCommands"), icon: <GearIcon />, separated: true, onSelect: custom.manage },
      ],
    },
  ];
}
