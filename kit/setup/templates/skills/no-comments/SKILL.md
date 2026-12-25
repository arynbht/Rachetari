---
name: no-comments
description: Delete comments that narrate, excuse or restate code, keeping only a short list of kinds, and name the code a deleted excuse was covering for. Use when the user types /no-comments, with files, a folder or nothing (the current diff).
disable-model-invocation: true
---

Sweep comments out of code. Change no behaviour.

Scope from me: $ARGUMENTS

1. **Scope.** The files or folders I named. With none, the files the current branch
   changed against its base: `git diff --name-only <base>...HEAD`, where `<base>` is the
   branch the PR targets (`develop` or its like, else the default branch). On a card,
   edit only files in "Files in scope". Skip generated files, vendored code and anything
   the repo's formatter or `.gitattributes` marks as generated.
2. **Keep only these.** Every other comment goes.
   - License and copyright headers.
   - A rule set by something we can't change: a dependency, platform, vendor, protocol
     or OS ("Windows holds the file open until the handle closes"). Check the rule
     against that thing's docs or source when you can reach them. If what you read
     refutes the rule, delete the comment and cite the page. If you can't settle it,
     keep it and mark it `HOLD` in your report.
   - Doc comments that define a public API: an exported function, type or option that
     callers outside this module read.
   - A link to an issue, ticket, decision record or finding that explains a constraint
     the code can't express (`see DECISIONS.md D-12`, `trial F15`).
   - Formatter and lint directives (`prettier-ignore`, `eslint-disable-next-line`) whose
     rule is style-only or wrong for that line.
3. **Delete without a second look:** narration ("now we", "added", "fix for"), comments
   that restate the next line, banners and section dividers, commented-out code, TODOs
   without an owner or a link, and change history ("was X, now Y").
4. **Excuses are evidence.** A comment that explains a surprise in our own code ("this
   is weird because", "IMPORTANT: do not remove", "hack", "fine for now") goes, and the
   code it excused gets a `MUST FIX` line in your report: the `file:line` and the change
   that would make the code obvious without the comment (a rename, an extracted
   function, a type). Don't make that change in this step unless it is a rename inside
   the scope.
5. **Suppressions.** For each `eslint-disable`, `@ts-ignore`, `@ts-expect-error` or
   `@ts-nocheck` in scope, look up the rule. If it catches real bugs, delete the
   suppression and report the line as `MUST FIX`. If it is style-only, keep it.
6. **When in doubt, delete,** except for a `HOLD` rule from step 2.
7. **Check.** Run the repo's lint, typecheck and tests (one test file or package when
   that covers the scope). A deletion never breaks them. If one fails, the cause is a
   directive you removed: put it back and report it.
8. **Report.**
   - Files touched, with comment lines deleted per file.
   - Each `HOLD`: the rule it states and where to check it.
   - Each `MUST FIX`: `file:line` and the change.
   - The check results.

   Commit on its own, as `refactor: remove comments in <scope>`, with the report as the
   body. Don't push.
