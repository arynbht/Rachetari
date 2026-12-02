Status: draft, written by /setup

# Design

The UI is the desktop shell in `apps/desktop`: an Electron app with a React renderer
(`src/renderer`), transplanted from Rivetari. This page records what the code does today.

## Tokens

- Tailwind, with shadcn/ui settings in `components.json` (`new-york` style, `slate` base).
- Colours are HSL CSS variables in `src/renderer/index.css`, mapped to Tailwind names in
  `tailwind.config.ts`: background, foreground, card, primary, secondary, muted, accent,
  destructive, border, input, ring. `--radius` is 0.5rem.
- `:root` holds the light palette and `.dark` the dark one. The theme setting is system,
  light or dark (`src/renderer/lib/theme.ts`).
- `--primary` is darker than sky-500 so white button text clears 4.5:1.
- Some states use Tailwind palette colours directly (sky for the active tab, amber for the
  needs-you badge, rose for errors).
- The OS "reduce motion" setting turns animations and transitions off.

## Components

- Primitives in `src/renderer/components/ui/`: `button.tsx` (variants default, secondary,
  outline, ghost; sizes default, sm, icon) and `card.tsx`.
- Views in `src/renderer/components/`; the Tasks view's parts in `components/tasks/`.
- Icons from `lucide-react`. Rendered Markdown uses the `.doc-prose` class.

## Layout

- The window opens at 1140×780.
- A `w-72` sidebar (Add, Home, the registered repos, Settings) beside the main area.
- The main area shows Home, Settings or the picked repo.
- A repo has the tabs Now, Tasks, Checklist, History and Map, and opens on Now. Content is
  `max-w-4xl`, and `max-w-7xl` on Map.
- The tab bar is an ARIA tablist with arrow, Home and End keys. A panel stays mounted once
  opened, so switching tabs keeps its state.

## Naming

- Components are `PascalCase.tsx`; `components/ui/` and `lib/` files are lower case.
- `@/` is `src/renderer/`. Types shared with the main process are in `src/shared/`.
