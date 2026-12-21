Status: draft, written by /setup

# Constraints

What the code and config already do. Everything here is read from the repo as it stands
(the skeleton from T-0001 and the kit from T-0002), not a wish list.

## Workspace and dependencies

- One pnpm workspace (`pnpm@10.32.1`, Node 22 per `.nvmrc`): `packages/*` and `apps/*`.
- Package names are `@arynbht/rachetari` (packages/cli, bin `rachetari`), `-engine`,
  `-runtime`, `-card`, `-runner` and `-desktop` (apps/desktop). The last Rivetari names
  were renamed at the owner's request on 2026-12-21 (D-22); the judge still reads the
  old PR-comment marker and `.rivetari/` state.
- The lockfile is committed and CI installs with `--frozen-lockfile`. Dependency versions
  come from Rivetari's lockfile at `32f4b88`; a dependency arrives only with the code that
  needs it, at the version Rivetari used.
- `pnpm.onlyBuiltDependencies` allows install scripts for `esbuild` and `electron` only.

## Layering (`.dependency-cruiser.mjs`, run by `pnpm boundaries`)

- `packages/engine` never imports `packages/runtime` or `packages/cli`.
- Only `packages/runtime`, `packages/cli` and `apps/desktop/src/main` import the runtime.
- No circular imports.

## TypeScript

- `tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, ES2023, `NodeNext`
  modules (so relative imports end in `.js`). Composite project references; `tsc --build`
  is both the build and the typecheck.
- Tests (`*.test.ts`) are excluded from the build; `tsconfig.test.json` typechecks the
  package tests without emitting. `pnpm typecheck` runs both, plus the desktop's two
  configs.

## Style

- Prettier: 80 columns, double quotes, semicolons, trailing commas (`.prettierrc.json`).
- ESLint: `@eslint/js` and `typescript-eslint` recommended; React rules for the desktop
  renderer.
- LF line endings everywhere (`.gitattributes`, `.editorconfig`), two-space indent.
- Kept exactly as written, never reformatted: `SCOPE.md`, `kit/**`, `docs/archive/**`
  (`.prettierignore`).

## Tests

- Vitest, files named `*.test.ts` beside the code. A test that starts a child process
  (real git, the CLI, the kit's scripts) runs in the single fork listed in
  `vitest.config.ts` `poolMatchGlobs`; add it there.
- Coverage is off for a one-file run. `pnpm test` and CI's full runs turn it on and fail
  under the floor in `vitest.config.ts` `thresholds`.
- `pnpm check` runs everything CI does.

## CI (`.github/workflows/ci.yml`)

- `ci` is the one required check. A draft PR runs nothing. A ready PR runs one Ubuntu
  job: gitleaks, then typecheck, lint, format, boundaries and tests for the packages
  `scripts/ci-scope.mjs` finds affected, without coverage. A docs-only PR stops after
  gitleaks.
- Pushes to `develop`, `staging` and `main` run `ci` over everything with coverage, plus
  a Windows job (typecheck and tests). Nightly does the same on `develop` if it changed
  in the last 24 h.
- `desktop-e2e` runs on `develop` pushes that touch the app, on `staging` pushes,
  nightly, and on ready PRs labelled `e2e`.

## What must not change without a card that says so

- The files transplanted from Rivetari: each is copied verbatim, then cut in a separate
  commit, and listed in `docs/archive/EXTRACTED.md`.
- The kit files and `SCOPE.md` (exactly as the owner wrote them).
- Package names and internal names such as `window.rachetari`.
