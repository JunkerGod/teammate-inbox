import js from "@eslint/js";
import globals from "globals";

export default [
  js.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: { eqeqeq: "error", "prefer-const": "error", "no-var": "error" },
  },
  {
    files: ["src/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "node:child_process", message: "Run programs through src/exec.mjs, which never uses a shell." }] }],
    },
  },
  { files: ["src/exec.mjs"], rules: { "no-restricted-imports": "off" } },
];
