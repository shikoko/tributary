// Linting the frontend: TypeScript's recommended checks, and React's rules of hooks (hooks
// called in the same order every render, and effects listing what they use).
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "src-tauri", "node_modules", "docs", "tools/preview/out", "site/assets"] },
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      // Unused names are already errors in TypeScript's own check (noUnusedLocals).
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  // The scripts: the preview, the smoke test and the recordings (tools/), the workflows'
  // scripts (.github/scripts) and the website (site/). JavaScript's recommended checks, so a
  // mistake in a script that only runs on a release shows here first. The preview's scripts
  // run in Node and hand callbacks to the page (page.evaluate), so they know both.
  {
    files: ["tools/**/*.{js,mjs}", ".github/scripts/**/*.mjs"],
    extends: [js.configs.recommended],
    languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: { ...globals.node, ...globals.browser } },
    rules: {
      // A step's arguments name what it's given, used or not; and "_" marks one left unused.
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none", ignoreRestSiblings: true, varsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["tools/preview/shim.js", "tools/preview/shim/*.js", "site/**/*.js"],
    extends: [js.configs.recommended],
    languageOptions: { ecmaVersion: "latest", sourceType: "script", globals: globals.browser },
    rules: { "no-unused-vars": ["error", { args: "none", caughtErrors: "none", ignoreRestSiblings: true, varsIgnorePattern: "^_" }] },
  },
  // The website's script is ES modules: site.js and a module for each part of the page in js/.
  { files: ["site/**/*.js"], languageOptions: { sourceType: "module" } },
);
