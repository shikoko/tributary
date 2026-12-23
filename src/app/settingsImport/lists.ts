// Custom commands and identities from another computer: added to the ones here, never in
// place of them. One that's here already isn't added again, whatever it's called, and one
// that was changed on one of the two computers is there both ways, like a theme is
// (lib/themes/merge.ts).
import { describeCommand, moveCommands, readCommands, typedLine, type CustomCommand } from "../../lib/customCommands";
import { describeIdentity, readIdentities, type Identity } from "../../lib/identities";
import { siteName } from "../useAccounts";
import { same, type Added } from "./setting";

const asTyped = (name: string) => name.trim().toLowerCase();

/** `name`, or if it's taken, the first of "name 2", "name 3" that isn't. */
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map(asTyped));
  const start = name.trim().replace(/ \d{1,2}$/, "");
  let next = name;
  for (let count = 2; used.has(asTyped(next)); count++) next = `${start} ${count}`;
  return next;
}

/** `id`, or if one of `items` has it, one made from it that none has. */
function freeId(id: string, items: readonly { id: string }[]): string {
  let next = id;
  for (let count = 2; items.some((item) => item.id === next); count++) next = `${id}-${count}`;
  return next;
}

interface Named<T> {
  nameOf: (item: T) => string;
  renamed: (item: T, name: string) => T;
}

/** `here`, with those of `others` that aren't there yet at the end. */
export function addedTo<T extends { id: string }>(here: T[], others: T[], { nameOf, renamed }: Named<T>): { all: T[]; added: T[] } {
  const all = [...here];
  const added: T[] = [];
  const contentOf = (item: T) => renamed({ ...item, id: "" }, "");
  /** The ones that were here, until one brought in turns out to be the same. */
  const unmatched = new Set(here);
  for (const other of others) {
    const alike = [...unmatched].filter((item) => same(contentOf(item), contentOf(other)));
    const match = alike.find((item) => nameOf(item) === nameOf(other)) ?? alike[0];
    if (match) {
      unmatched.delete(match);
      continue;
    }
    const name = nameOf(other);
    const item = renamed({ ...other, id: freeId(other.id, all) }, name && freeName(name, all.map(nameOf)));
    all.push(item);
    added.push(item);
  }
  return { all, added };
}

/** The custom commands here with the file's, and those that are new. The repositories they're kept to are the ones with the same folder names here. */
export function addCommands(here: unknown, others: unknown, repositories: string[]) {
  return addedTo<CustomCommand>(readCommands(here), moveCommands(readCommands(others), repositories), {
    nameOf: (command) => command.name,
    renamed: (command, name) => ({ ...command, name }),
  });
}

export const commandAdded = (command: CustomCommand): Added => ({ id: command.id, name: command.name, code: typedLine(command), detail: describeCommand(command) });

export function addIdentities(here: unknown, others: unknown) {
  return addedTo<Identity>(readIdentities(here), readIdentities(others), {
    nameOf: (identity) => identity.label,
    renamed: (identity, label) => ({ ...identity, label }),
  });
}

export const identityAdded = (identity: Identity): Added => ({ id: identity.id, name: identity.label, detail: describeIdentity(identity, siteName) });
