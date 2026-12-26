import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "node_modules", "pipeline/.cache", "pipeline/.out", ".vite", ".wrangler"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ["src/**/*.{ts,tsx}"], plugins: { "react-hooks": reactHooks }, rules: reactHooks.configs.recommended.rules, languageOptions: { globals: globals.browser } },
  { files: ["pipeline/**/*.mjs", "tests/**/*.mjs", "e2e/**/*.mjs", "demo/**/*.mjs"], languageOptions: { globals: globals.node } },
);
