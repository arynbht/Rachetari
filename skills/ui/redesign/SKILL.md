---
name: redesign
description: Redesign an existing screen or page as a new composition, without a browser and with nobody to ask. Use on a card marked "Redesign:", or when a full design overhaul is asked for. Not for a small restyle.
---

# Redesign

A redesign changes how the page is put together. New colours on the old layout are not a
redesign, however good the colours are, and the run refuses them. Colour comes last here,
because it is the easiest thing to change and the first thing to hide behind.

You can't see the page and you can't ask. So you decide on paper first, build from what
you wrote, and prove it from the code.

## What stays and what goes

**Stays, all of it:** every fact, price, name and sentence; every link, form, field,
handler, route, `id`, `name`, `key` and `data-testid`; roles and labels a screen reader
uses; what every control does. Copy changes only when a criterion says so.

**Goes:** the old look. Read it to learn what the page does, then treat it as the thing not
to make again. If a section keeps its old arrangement, that is a decision you write down
with a reason, not something left over.

## 1. Read the picked look

1. `DESIGN.md`, then the picked page in `design/directions/` when there is one. The owner
   chose it from pictures. Open its HTML and CSS and take its layout, type sizes, spacing
   and shapes, not only its palette.
2. The files in scope, and the tests that render them.
3. No picked look? Choose one direction that fits the product, and record it under
   "Decisions" in the card. Don't fall back to a tidier version of the old page.

## 2. Write it down before you edit

Put this table in the card under "Decisions". Every row must change, or say why it stays.

| | Before | After |
| --- | --- | --- |
| What leads (the first thing seen) | | |
| Grid (columns, widths, where edges line up) | | |
| Order and grouping of the parts | | |
| Type (faces, sizes, the jump between them) | | |
| Density (space between and inside groups) | | |
| Shape (radius, borders, cards or none) | | |
| Signature (the one idea people would remember) | | |

Write real values: "three equal cards under a centred heading" becomes "one wide item at
eight columns, the rest a list beside it". "Cleaner" and "more modern" are not values.

Count what must survive too: links, buttons, fields, headings, test ids.

## 3. Read the design skills, each at its step

Paths are from `skills/ui/`. Skip a file whose subject isn't in this card.

| Step | Read | For |
| --- | --- | --- |
| Composition | `impeccable/reference/new-work.md` sections 4 and 6; `impeccable/reference/mode-operate.md`, `mode-persuade.md` or `mode-read.md` | committing to the look; what this kind of page needs |
| | `taste/references/layouts.md` (public page) | which form suits which content |
| Layout | `impeccable/reference/layout.md`, `taste/references/layout-v4.md` | grouping, edges, air |
| Type | `impeccable/reference/typeset.md` | roles, scale, line length |
| Before the first edit | `impeccable/reference/craft-floor.md` | the defaults to refuse |
| Controls and motion | `emil-design-eng/SKILL.md` | press, hover, popovers, timing |
| States and phones | `impeccable/reference/harden.md`, `adapt.md` | long text, errors, small screens |

Where they disagree: the card, then `DESIGN.md`, then this file, then the others.

## 4. Build, colour last

1. **Markup.** Write the new structure from the "After" column. Change the elements, their
   order and their nesting. Editing class names on the old tree gives the old page back.
2. **Layout and space.** Grid, widths, gaps, at phone and desktop size. Recompose for the
   phone; don't only stack.
3. **Type.** Clear steps between sizes, so the leading thing leads without colour.
4. **Shape and controls.** Every button, field and link in the new style, with hover,
   focus, disabled, loading, empty and error.
5. **The signature.** Build it fully, and keep the rest quiet around it.
6. **Colour,** through the project's tokens, at 4.5:1 or more for text.

Refuse the usual ways out: three equal icon cards, a small label above every heading,
cards in cards, gradient text, a coloured stripe down one side, one centred column.

## 5. The test: take the colour away

With every colour stripped from the old page and the new one, would someone still see two
different designs? Answer from the diff:

- Ignore every line that only changes a colour, a shadow or a gradient. What is left must
  include markup, layout (grid, flex, width, order), type sizes and spacing.
- At least four rows of the table changed, "What leads" and "Grid" among them.
- Each "After" cell points at a file and line that does it.

If any of these fails, it isn't done. Go back to step 4.1 and rebuild the structure; more
colour won't fix it.

## Prove it

Run these and paste the results under "Evidence":

- **It moved.** `git diff --stat <base>...HEAD`, and the table with a `file:line` on each
  "After" cell.
- **Nothing was lost.** Count links, buttons, fields, headings and test ids in the old and
  new files (`git show <base>:<file>`, then the new one) with the same `rg` command. The
  numbers match, or the card says why.
- **It still works.** The tests that cover the screen pass with their queries unchanged. A
  test that pinned the old layout is changed and named in the commit message.
- **No loose colours.** Search the changed files for hex values and palette names; each
  colour goes through a token.
- **What you couldn't see.** Mark the rendered look `UNTESTED` and name the two sizes a
  person should open (390 and 1440 wide).
