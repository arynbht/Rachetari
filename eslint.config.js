// @ts-check
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import eslint from "@eslint/js";
import reactPlugin from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

// No rule here may read another file (typed linting does): `pnpm lint` caches each
// file's result by its own content, and would miss a finding another file caused.

// The line limits count code only: blank lines and comments don't count.
/**
 * @param {number} max
 * @returns {import("eslint").Linter.RuleEntry}
 */
const maxLines = (max) => [
  "error",
  { max, skipBlankLines: true, skipComments: true },
];

// Files with a function over 100 lines on the day that limit was set (2026-12-25), each
// held at its longest function's size, rounded up to the next ten. Lower or delete an
// entry when its function is split; never add one.
const longFunctions = {
  "apps/desktop/src/main/index.ts": 110,
  "apps/desktop/src/renderer/App.tsx": 320,
  "apps/desktop/src/renderer/components/History.tsx": 230,
  "apps/desktop/src/renderer/components/Now.tsx": 160,
  "apps/desktop/src/renderer/components/Tasks.tsx": 170,
  "apps/desktop/src/renderer/components/tasks/Board.tsx": 150,
  "apps/desktop/src/renderer/components/tasks/MarkReady.tsx": 140,
  "apps/desktop/src/renderer/components/tasks/Record.tsx": 170,
  "apps/desktop/src/renderer/components/tasks/SelectedList.tsx": 140,
  "apps/desktop/test/kit-fixture.ts": 130,
  "docs/prototypes/T-0028/shoot.mjs": 250,
  "packages/cli/src/cli.ts": 130,
  "packages/runner/src/loop/recovery.ts": 140,
  "packages/runner/src/loop/run-loop.ts": 430,
  "packages/runner/src/pipeline/run-card.ts": 270,
  "packages/runtime/src/judge/review.ts": 120,
  "packages/runtime/src/judge/tier2.ts": 120,
  "scripts/report-week.mjs": 110,
};

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/out/**",
      "**/node_modules/**",
      "**/*.tsbuildinfo",
      "**/coverage/**",
      // Claude Code's own worktrees: whole copies of the repo (kit worktrees.md).
      ".claude/worktrees/**",
    ],
  },
  {
    // `pnpm lint` keeps results by each file's content and this config. eslint
    // can't tell every plugin's version, so a new lockfile starts them afresh.
    settings: {
      lockfile: createHash("sha256")
        .update(readFileSync(new URL("pnpm-lock.yaml", import.meta.url)))
        .digest("hex"),
    },
  },
  {
    // A disable comment that no longer silences anything is a stale excuse: fail on it.
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Plain JS/MJS tooling scripts run on Node.
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        URL: "readonly",
      },
    },
  },
  {
    // Electron main + preload: Node/Electron context, no DOM.
    files: [
      "apps/desktop/src/main/**/*.ts",
      "apps/desktop/src/preload/**/*.ts",
    ],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // Electron renderer: React + browser globals, new JSX transform.
    files: ["apps/desktop/src/renderer/**/*.{ts,tsx}"],
    plugins: {
      react: reactPlugin,
      "react-hooks": reactHooks,
    },
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: "detect" } },
    rules: {
      ...reactPlugin.configs.flat.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      // TypeScript covers prop types; the new runtime needs no React in scope.
      "react/prop-types": "off",
      "react/react-in-jsx-scope": "off",
    },
  },
  {
    // Size limits for every linted file (T-0043).
    rules: {
      complexity: ["error", 20],
      "max-lines": maxLines(500),
      "max-lines-per-function": maxLines(100),
    },
  },
  {
    // Tests (unit and e2e): longer files allowed, no complexity or function limit.
    files: ["**/*.{test,spec,e2e}.{ts,tsx,js,mjs,cjs}"],
    rules: {
      complexity: "off",
      "max-lines": maxLines(800),
      "max-lines-per-function": "off",
    },
  },
  // Exceptions: code over the limits on the day they were set, each held at its
  // size then plus room (complexity +2, lines +50) so it can't grow. Each names
  // the Next up line that will shrink it; delete the block when that lands.
  {
    // Shrink Now (Now.tsx) under the lint limits (complexity 28).
    files: ["apps/desktop/src/renderer/components/Now.tsx"],
    rules: { complexity: ["error", 30] },
  },
  ...Object.entries(longFunctions).map(([file, max]) => ({
    files: [file],
    rules: { "max-lines-per-function": maxLines(max) },
  })),
);
