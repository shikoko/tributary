// Putting a long menu in order: runs of items that go together under one row that opens them
// beside it, and lines between the parts.
import type { ReactNode } from "react";
import type { MenuItem, MenuNote } from "../components/ContextMenu";

interface GroupOptions {
  /** A line above it. */
  separated?: boolean;
  /** Its items say why they can't be picked ("… (check out a branch first)"): it opens even
   *  when none of them can be, so the reason can be read. */
  showsWhy?: boolean;
}

/**
 * `items` under one row named `label` that opens them beside it. A group of one is that item
 * itself (a submenu of one is only a detour), and an empty group is nothing. The row can't be
 * picked when none of its items can (unless they say why).
 */
export function group(label: string, icon: ReactNode, items: MenuItem[], options: GroupOptions = {}): MenuItem[] {
  if (items.length === 0) return [];
  if (items.length === 1) return [{ ...items[0], separated: options.separated ?? false }];
  return [
    {
      label,
      icon,
      separated: options.separated,
      disabled: !options.showsWhy && items.every((item) => item.disabled),
      onSelect: () => {},
      submenu: items.map((item, index) => (index === 0 && item.separated ? { ...item, separated: false } : item)),
    },
  ];
}

/** The parts of a menu one after the other, a line between each two (empty parts left out). */
export function sections(...parts: MenuItem[][]): MenuItem[] {
  const items: MenuItem[] = [];
  for (const part of parts) {
    if (part.length === 0) continue;
    const [first, ...rest] = part;
    items.push({ ...first, separated: items.length > 0 }, ...rest);
  }
  return items;
}

/** A menu with something to know about what it's for at its top, above a line. */
export function noted(note: MenuNote, items: MenuItem[]): MenuItem[] {
  return items.map((item, index) => (index === 0 ? { ...item, note } : item));
}

/** Every item that can be picked, those in submenus included, in order. */
export function flatItems(items: MenuItem[]): MenuItem[] {
  return items.flatMap((item) => (item.submenu ? flatItems(item.submenu) : [item]));
}
