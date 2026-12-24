/// <reference types="vite/client" />

/** The release notes' pictures (tools/release-pictures.mjs). */
declare module "virtual:release-pictures" {
  /** The pictures built into the app, the newest releases': their address in it, by their path in docs/release-notes ("v0.26.0/fedora.webp"). */
  export const builtIn: Record<string, string>;
  /** Every picture in docs/release-notes, by its path there. */
  export const pictures: string[];
}
