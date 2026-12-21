// The types of release-pictures.mjs, for vite.config.ts.
import type { Plugin } from "vite";

export const BUILT_IN: number;
export function compareVersions(a: string, b: string): number;
export function builtIn(notes: string[], files: string[], keep?: number): string[];
export function readNotes(folder: string): { notes: string[]; files: string[] };
export function moduleCode(folder: string, kept: string[], files: string[]): string;
export function releasePictures(): Plugin;
