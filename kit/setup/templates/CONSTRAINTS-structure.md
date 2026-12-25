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
