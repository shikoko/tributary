// Custom commands in the commit and branch menus: a "Custom commands" submenu with those
// offered there, each showing what it would run, and a way to change them. In the toolbar's
// Open menu, those offered there, by name.
import type { RepoSnapshot } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import { GearIcon, TerminalIcon } from "../components/Icons";
import { KindIcon } from "../components/PlacePicture";
import { commandsFor, missingValue, placeholdersOf, previewLine, shortLine, valuesFor, type CommandRepository, type CommandTarget, type CustomCommand } from "../lib/customCommands";
import type { MenuContext } from "./context";
import { t } from "../i18n";

/** What a run's values come from in the repository. */
export function commandRepository(snapshot: RepoSnapshot): CommandRepository {
  return { path: snapshot.path, headCommit: snapshot.headCommit, headBranch: snapshot.headBranch, upstream: snapshot.upstream?.name ?? null, remotes: snapshot.remotes };
}

/**
 * The commands offered in the commit or branch menu, for `target`: those set to be in the menu
 * itself first, then a "Custom commands" submenu with the rest and "Edit custom commands…";
 * when there are none, one item to set one up. Each shows what it would run, cut short, and
 * all of it when the pointer rests on it.
 */
export function customCommandItems(ctx: MenuContext, place: "commit" | "branch", target: CommandTarget): MenuItem[] {
  const custom = ctx.customCommands;
  if (!custom) return [];
  const commands = commandsFor(custom.list, place, ctx.snapshot.path);
  if (commands.length === 0) return [{ label: t("customCommands.setUpACustomCommand"), icon: <TerminalIcon />, onSelect: () => custom.add(place) }];
  const values = valuesFor(commandRepository(ctx.snapshot), target, custom.addresses);
  const item = (command: CustomCommand, inMenu: boolean): MenuItem => {
    const missing = missingValue(command, values);
    const line = previewLine(command, values);
    // Under its name, a commit's SHA short, as everywhere else, and the line cut short.
    const short = shortLine(previewLine(command, { ...values, sha: values.sha?.slice(0, 7) ?? null }));
    return {
      // One that asks for something first says so, like a dialog's item.
      label: placeholdersOf(command).asks.length > 0 ? `${command.name}…` : command.name,
      icon: <KindIcon kind={command.kind} />,
      // In the menu itself, only its name, like the menu's own items.
      detail: missing ?? (inMenu ? undefined : short),
      title: missing ? undefined : line,
      disabled: missing !== null,
      onSelect: () => custom.pick(command, target),
    };
  };
  return [
    ...commands.filter((command) => command.direct).map((command) => item(command, true)),
    {
      label: t("customCommands.customCommands"),
      icon: <TerminalIcon />,
      onSelect: () => {},
      submenu: [
        ...commands.filter((command) => !command.direct).map((command) => item(command, false)),
        { label: t("customCommands.editCustomCommands"), icon: <GearIcon />, separated: commands.some((command) => !command.direct), onSelect: custom.manage },
      ],
    },
  ];
}

/**
 * The commands offered in the toolbar's Open menu, by name (each with all it does when the
 * pointer rests on it), run on the repository as it is: its checked-out branch and commit.
 */
export function openMenuCommandItems(commands: CustomCommand[], repository: CommandRepository, addresses: Record<string, string>, pick: (command: CustomCommand) => void): MenuItem[] {
  const values = valuesFor(repository, { kind: "head" }, addresses);
  return commandsFor(commands, "open", repository.path).map((command) => {
    const missing = missingValue(command, values);
    return {
      label: placeholdersOf(command).asks.length > 0 ? `${command.name}…` : command.name,
      icon: <KindIcon kind={command.kind} />,
      detail: missing ?? undefined,
      title: missing ? undefined : previewLine(command, values),
      disabled: missing !== null,
      onSelect: () => pick(command),
    };
  });
}
