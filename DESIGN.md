Status: draft, written by /setup

# Design

The UI is the desktop shell in `apps/desktop`: an Electron app with a React renderer
(`src/renderer`), transplanted from Rivetari. This page records what the code does today.

## The idea

A ratchet: work clicks forward one tooth at a time and doesn't slip back. The shell is a
tool, so the idea lends it four things only: type, colour, density and one signature
move. Layout, navigation and controls stay the ones everybody knows.

The signature move, for the Inbox and Today (refit 7.4), is the step track: a card's
steps drawn as teeth that fill as each gate passes, with the pawl at the current one.
When a step passes, the pawl moves one tooth, and that is the only movement on screen.

## Tokens

- Tailwind, with shadcn/ui settings in `components.json`. Colours are HSL variables in
  `src/renderer/index.css`, mapped to names in `tailwind.config.ts`.
- **Colour says what something means.** Never use a palette class (`text-amber-300`):

  | Role      | Meaning                                         |
  | --------- | ----------------------------------------------- |
  | `needs`   | It waits on the owner, or isn't checked. Orange |
  | `live`    | It is running, or it is a link                  |
  | `ok`      | It passed                                       |
  | `bad`     | It failed or can't be read                      |
  | `primary` | The main action and the current tab. Petrol     |
  | `muted`   | Everything that supports the thing being read   |

- Orange is kept for `needs`. If a screen has no orange, nothing waits on the owner.
- The sidebar is petrol in both themes: `.rail` recolours whatever sits in it.
- Every text role clears 4.5:1 in both themes. `e2e/axe.e2e.ts` checks each screen in
  dark and in light.
- `:root` is the light palette, `.dark` the dark one. The theme setting is system, light
  or dark (`src/renderer/lib/theme.ts`).

## Type

- Instrument Sans for everything, self-hosted in `src/renderer/fonts/` (OFL). Monospace
  only for ids, paths, commands and code.
- 24px repo name, 18 to 20px screen title, 16px section, 14px body, 13px (`text-xs`)
  detail. Nothing is smaller than 13px. Sentence case; no capitals-only labels.
- Numbers that change or line up use `tabular-nums`.

## Motion

From `skills/motion/animate`. Nothing moves for decoration, and nothing on page load.

- A press scales a button to 0.97 over 150 ms. Hover changes colour only.
- Keyboard moves (tabs, the board) change at once, with no animation.
- `transform` and `opacity` only, under 300 ms, with the `ease-out` and `ease-in-out`
  curves from `tailwind.config.ts`. Never `transition-all`.
- The OS "reduce motion" setting turns animations and transitions off.

## Don't

- No card inside a card, and no border plus shadow on the same box.
- No row of big-number tiles, gradient, glow, or coloured stripe down one side.
- No label above a heading to introduce it.
- An empty state says what will appear there and how, not only "none".

## Components

- Primitives in `src/renderer/components/ui/`: `button.tsx` (variants default, secondary,
  outline, ghost; sizes default, sm, icon) and `card.tsx`.
- Views in `src/renderer/components/`; the Tasks view's parts in `components/tasks/`.
- Icons from `lucide-react`. Rendered Markdown uses the `.doc-prose` class.

## Layout

- The window opens at 1140×780.
- A `w-64` sidebar (Add, Home, the registered repos, the theme button) beside the main
  area.
- The main area shows Home or the picked repo.
- A repo has the tabs Now, Tasks, Checklist, History and Map, and opens on Now. Content is
  `max-w-4xl`, and `max-w-7xl` on Map.
- The tab bar is an ARIA tablist with arrow, Home and End keys. A panel stays mounted once
  opened, so switching tabs keeps its state.

## Naming

- Components are `PascalCase.tsx`; `components/ui/` and `lib/` files are lower case.
- `@/` is `src/renderer/`. Types shared with the main process are in `src/shared/`.
