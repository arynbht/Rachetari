Status: draft, written by /setup

# Constraints

What the code and config already do. Everything here is read from the repo as it stands
(the skeleton from T-0001 and the kit from T-0002), not a wish list. The exceptions are
"Structure" and "Slop" at the end: those say how new code should be written.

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
- Two compilers. The root's `typescript` 5 builds the packages, and eslint and
  dependency-cruiser use its API, which 7 doesn't have. The desktop's `typescript` 7
  (native, several times faster) only checks: the desktop's two configs and, in
  `pnpm typecheck`, the package tests, which CI checks with 5. So in `apps/desktop`,
  `tsc` is 7. Don't build with it: its `.d.ts` files and source maps differ from 5's.

## Style

- Prettier: 80 columns, double quotes, semicolons, trailing commas (`.prettierrc.json`).
- ESLint: `@eslint/js` and `typescript-eslint` recommended; React rules for the desktop
  renderer.
- `pnpm lint` keeps each file's result by content in `node_modules/.cache/eslint.json`;
  CI calls eslint itself, uncached. So no rule may read another file: turning on typed
  linting means dropping the cache first.
- Size limits (`eslint.config.js`, blank lines and comments not counted): 100 lines per
  function, 500 per file (800 for tests), complexity 20. Older code over a limit is listed
  there at its own size and can't grow.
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

## Structure

How code here is laid out. Defaults from the direction kit, for you to edit for this
repo. The runner's builder follows this list, and its reviewer reports a miss as a note.

- A function does one thing at one level of detail: a high-level function reads as a
  short list of named steps, and the detail sits in the functions it calls.
- Extract a function when its name makes the caller easier to read, never to get under a
  size limit.
- Code that changes together stays together. Split a file only when each part makes sense
  on its own.
- Files and folders are named for what they do in the product, not for the kind of code
  they hold (`utils`, `helpers`, `misc`).
- One name per idea, taken from the repo's glossary or the product's own words.
- Add a type or interface when it names an idea or rules out a wrong state. Write the
  plain function first; a pattern waits for a second real case.

## Slop

Defaults from the direction kit, for you to edit for this repo: delete a line that
doesn't apply here and add any this repo needs. The `deslop` skill removes what this list
names from a card's diff.

- comments that restate the code, or narrate the change ("added", "now we", "fix")
- try/catch that only logs, rethrows or swallows
- null and type checks on values the types already guarantee
- a helper, wrapper or abstraction used once, unless its name makes the caller clearer
- unused exports, parameters, variables and branches; leftover debug logging
- `any`, casts and suppressions used to quiet the type checker or linter
- logic that duplicates an existing utility (search before writing)
- fallbacks, flags and compatibility shims nobody asked for
- renaming or reformatting lines the card didn't need to touch
- a new dependency for something small
- tests that assert the mock or the implementation, not the behaviour
- docs, READMEs, banners and emoji nobody asked for
