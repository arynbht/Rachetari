---
name: flows-and-states
description: Design what happens around the happy path - empty, loading, error, offline and done - and make a flow easy to finish. Use on a card that adds or changes a form, a list, a multi-step flow, onboarding, search or a destructive action.
---

# Flows and states

Most screens get built for the one case where everything loads and nobody makes a mistake.
People meet the other cases first: a new account is empty, a phone loses signal, a form
comes back with an error. Those are part of the screen, not extras.

## 1. Walk the flow

Write it in the card as short steps: where the person comes from, what they want, each
thing they do, and where they end up. Then:

- Take out a step that only serves the system. Ask for a field only when it is needed now.
- Each screen has one main action, named by what it does: "Save address", not "Submit".
- Say what will happen before anything that costs money, sends a message or can't be
  undone.
- Give a way back at every step. What was typed is still there.

## 2. Fill in the states

Copy this table into the card for each screen or component you touch. A blank row is work
left to do; "can't happen" needs a reason.

| State | What the person sees |
| --- | --- |
| Loading | The shape of what is coming, at its real size so nothing jumps. Nothing flashes for a fast answer |
| Empty, first time | What this place is for, and the one action that fills it |
| Empty, after a search or filter | What was searched for, and a way to clear it |
| Some | One item, and an ordinary number |
| Lots | Paging or a limit; long names wrap or shorten and can still be read in full |
| Error, theirs | Beside the field: what is wrong and how to fix it. Their input stays |
| Error, ours | What failed, whether their work is safe, and "Try again". No codes or stack traces |
| Offline or slow | What still works. A slow save says it is still saving |
| Working | The button says so and can't be pressed twice |
| Done | It says so where they are looking, and what comes next |
| Not allowed | What they can't do and who can change that. No dead end |

## 3. Forms

- Every field has a label that stays. A placeholder is an example, not a label.
- Check a field when the person leaves it, not on each key. Check everything again on the
  server.
- On a failed send, put focus on the first problem and tell a screen reader
  (`aria-describedby`, `aria-invalid`, a live region).
- Use the right `type`, `inputmode` and `autocomplete`, so phones and password managers
  help. Never block paste.
- Accept what people type: spaces in a card number, a `+` in an email, a name with one
  word.

## 4. Destructive actions

- Prefer undo to "Are you sure?". Where undo is impossible, the confirmation names the
  thing and what is lost, and its button says "Delete project", not "OK".
- Keep it away from the main action, and don't make it the default.

## 5. Words and size

- Say it the way the person would. One name per thing across the product.
- Colour never says something alone; add a word or an icon.
- It works at 320 px wide, at 200% zoom and with a keyboard only. Touch targets are at
  least 24 px, better 44.
- Movement explains a change. It stops for people who ask for less motion.

## Prove it

Tests that render the component, in the repo's own test tool. Paste the results under
"Evidence".

- **One test per state** in the table: give the component that data (nothing, one, many, a
  failed request, a request that never ends) and look for the words the person reads.
- **Failed send:** what was typed is still in the fields, the message is tied to its field,
  and focus is on the first problem.
- **Double press:** two quick clicks send one request.
- **Try again** works after a failure.
- **Keyboard:** the flow can be finished with Tab, Enter, Space and Escape in a test that
  uses no mouse events; focus returns to where it was when a dialog closes.
- **Long content:** a 200-character name and a 0 don't break the test render.
- **Not checked here:** how it looks at each size. Mark it `UNTESTED` and name the screen
  and the state a person should open.
