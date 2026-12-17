// Flat ESLint config (ESLint 10 / typescript-eslint 8). typescript-eslint parses with the
// `typescript` 6.0 package; the type check itself runs on TypeScript 7 (`typescript7`, see
// package.json "check") until typescript-eslint supports 7.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["dist/", "node_modules/", ".test-build/", "tools/*/out/"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Tests share the source rules: they fake Foundry objects, so `any` is the honest type there too.
    files: ["src/**/*.ts", "test/**/*.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Node-run build/config scripts (not bundled into the browser module).
    files: ["**/*.mjs", "**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        process: "readonly",
        console: "readonly",
        URL: "readonly",
        Buffer: "readonly",
        fetch: "readonly",
      },
    },
  },
);
