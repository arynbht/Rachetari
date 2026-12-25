# Design

The UI is the desktop shell in `apps/desktop`: an Electron app with a React renderer
(`src/renderer`). The owner picked this look from pictures on 2026-12-25 (D-26). This page
says what the code does and the rules a change keeps to.

## The idea

Open it and know in five seconds whether something needs you. **Now** puts one card at the
top, in the colour of what it needs, with a headline that says it in a sentence. Every
other card is on the board under it.

- It opens on what needs you, oldest first. With nothing waiting it says "Nothing needs
  you."
- A click on any row brings that card to the top. "Back to ..." returns.
- A run starts in two clicks. The first shows the plan at the top, in yellow since it
  waits for your yes; the second starts exactly the cards listed. A run that ended with
  cards left says so there, with the button that carries it on.
- What there is to see goes at the right: the card's saved pictures, else what failed, else
  what has happened to it. Pictures run on under the board, which cuts them off.
- The checklist's fifteen areas are always in sight at the bottom, the clear ones too, so
  none is forgotten. A click opens that area in **Health**.
- No button that does nothing. A step the shell can't take is said in words.

## Colour

Colours are `r g b` variables in `src/renderer/index.css`, named in `tailwind.config.ts`.
No component uses a palette colour (`amber-400`) or a hex value.

| State  | Means                              | Names                                   |
| ------ | ---------------------------------- | --------------------------------------- |
| Yellow | It needs you; unchecked            | `need`, `need-tint`, `need-strong`      |
| Blue   | It's running                       | `run`, `run-tint`, `run-strong`         |
| Grey   | It's next, or there's nothing here | `next-tint`, `next-strong`, `secondary` |
| Green  | It merged or passed; nothing waits | `ok`, `ok-tint`, `ok-strong`            |
| Red    | It failed, or it can't be read     | `bad`, `bad-tint`                       |

- Plain is text, `-tint` a row, `-strong` the top of Now and the row on show.
- Red has no strong colour: a screen where something failed opens yellow, since that
  needs you.
- `data-tone="need"` (or `run`, `next`, `ok`) paints an area its strong colour and turns
  everything in it to ink, in both themes. `tone-page` inside one goes back to the page's
  own colours.
- A card has one colour everywhere: on Now, Cards and in its record. `itemTone` in
  `lib/tones.ts` decides it. A checklist area takes its worst check's colour.
- Colour never says something alone: a word or an icon says it too.
- Text is at least 4.5:1 on what it sits on. axe checks every colour in both themes.

## Type and shape

- Figtree, shipped with the app in `src/renderer/fonts/` (`OFL.txt`). Code is monospace.
- A headline is 43px up to 60 characters, 32px up to 130 and 22px past that. A screen's
  sentence is 32px, or 22px with a card open, a row 15px, a note 14px.
- Sentence case everywhere: no tracked capitals, no small label above a heading.
- Radius 16px for the sheet, 11px for a row, 9px for a button. No shadow except on what
  opens over the page. No gradient, no glass, no stripe down a side, no card in a card.
- Icons are `lucide-react` outlines, in the colour of the text beside them.

## Motion

From `skills/motion/`. Nothing you do many times a day moves: no fade between cards, tabs
or colours. A button presses to 0.97 in 150 ms; a chevron turns. Only `transform` and
`opacity` move, with `cubic-bezier(0.23, 1, 0.32, 1)`. The OS "reduce motion" setting turns
all of it off.

## Layout

- The window opens at 1280x800 and goes down to 860x560.
- A 64px header has the name, the tabs Now, Cards, Health, History and Map, the repo, "All
  repos" with how many items wait in the others, and the theme.
- Every screen opens on a coloured top: its name, one sentence that says its state ("4
  cards need you."), and its one or two buttons. The header shares the colour. Under it a
  sheet in the page's own colour scrolls, and the top stays in sight.
- With a card open, the top of Cards shrinks to one line, so the record gets the room.
- The top of Now is as tall as its text; the board takes the rest and scrolls inside it.
- The tabs are an ARIA tablist with arrow, Home and End keys. A panel stays mounted once
  opened, so switching tabs keeps its state.

## Where things are

- `components/now/`: the top (`TopCard`, `PlanTop`, `Frame`, `Shots`), the board (`NowBoard`) and the
  areas (`HealthBar`). `lib/now-cards.ts` decides which column a card is in, and its words.
- `components/Page.tsx`: the coloured top and sheet of every screen but Now.
  `lib/tones.ts` has each screen's colour and sentence. `Ticks.tsx` is one mark per
  counted thing.
- `components/ui/`: `button.tsx` (default, secondary, outline, ghost; default, sm, lg,
  icon) and `card.tsx`. `components/tasks/` has the Cards view's parts.
- Components are `PascalCase.tsx`; `components/ui/` and `lib/` files are lower case. `@/`
  is `src/renderer/`. Types shared with the main process are in `src/shared/`.

## Before you change it

Try it with a long title, an empty repo, nothing waiting, and the smallest window, in both
themes: `e2e/now-states.e2e.ts` and `e2e/screens.e2e.ts` open each. `SCREENSHOT_DIR=<folder>` saves pictures.
