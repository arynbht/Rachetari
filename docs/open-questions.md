# Open questions

## T-0067 · feat(kit): an installer, a version stamp and an update mode

Installing Rachetari today means copying `kit/setup` into `~/.claude/skills/setup` by hand on each machine; that copy goes stale and nothing records which kit version a repo got. T-0067 (part 1 of 4) adds `kit/install.mjs` (installs or replaces the machine's copy and stamps it with `.kit-version`; `--check` reports a stale copy), a `pnpm kit:install` script, its tests (temp HOME) and the README. It writes into `~/.claude` (agent config), so it needs you. Parts 2–4 are queued in Next up: the kit's Rivetari wording, `/setup`'s repo stamp and update mode, and `/setup`'s gaps from the pilot.

1. (answer individually) How should Rachetari install on a machine? — Recommended: a `pnpm kit:install` script now, since it's small, tested and needs nothing new; a Claude Code plugin can come later once its format is checked. Other options: a Claude Code plugin now; both.

Answer: the recommended (owner, 2026-12-02): `pnpm kit:install` first, then the plugin. It is built as refit work package 3.7 in `docs/refit-plan.md`, not as card T-0067, because the line is frozen until Phase 8.

## T-0070 · docs(scope): night-mode rules from the breathband-console pilot

The pilot night bent its written rules on 11 of 38 cards because the rules had no answer (second fix rounds, scope widened, an unlisted type let through while another card was held for the same thing). T-0070 writes those answers into SCOPE.md "Night mode" and docs/army-mode.md. SCOPE.md is your spec, so it needs you.

1. The pilot ran width 3 for 25 cards in one night, and its one held card was held for a contract field, not a file conflict. Does that meet "Parallel night cards", so the row leaves "Later" and SCOPE rule 3 allows `width` night cards? — Recommended: yes, width 3 as the ceiling, held to 2 while builders share a machine under 4 GB free. Other options: keep one card a night until you've reviewed the pilot's merge; yes, with no ceiling.

Answer: the recommended (owner, 2026-12-02): width 3 as the ceiling, 2 while the machine has under 4 GB free. One lane is the default, and the review budget limits a run before the machine does. Now in `SCOPE.md` "Limits" and rule 3.

2. The pilot night held read-write Turso credentials and migrated and seeded the shared database, although "Later" says sandboxed night sessions come first on any repo with real credentials or data. Should SCOPE.md say a night may write to a shared database only through the lead, with each write listed in the report, until sandboxing exists? — Recommended: yes. Other options: no shared-database writes at night at all; leave the row as it is.

Answer: the recommended (owner, 2026-12-02), with the runner in the lead's place: until runs are sandboxed, a run may write to a shared database only through the runner, never from an agent session, and every write is listed in the report. Now in `SCOPE.md` "Limits".

3. Should a card with one part needing you merge the rest and turn the held part into a follow-up card (the lead did this by hand on T-0116)? — Recommended: yes, the held part becomes a drafted card with its question. Other options: hold the whole card, as now.

Answer: the recommended (owner, 2026-12-02): yes, the held part becomes a drafted card carrying its question. Now in `SCOPE.md` "Per card", step 6.

## T-0071 · docs(kit): park only outside scope, and reviewers judge what a fix broke nearby

It edits `CLAUDE.md` and `.claude/agents/inspector.md` (agent config), so it needs you. No questions; it waits only for "ready".

Not marked ready (2026-12-02): the line is frozen until Phase 8 of `docs/refit-plan.md`. Its two rules move into refit work package 5.5, which rewrites the same role files.

## Dinner test PR 1 (#128) · runner: outcome classes and recovery

PR 1 of the six in the dinner-test task. A held card no longer stops the run. Every hold has a class: infra, check, review, scope, question or blocked. A real run on a throwaway WorkStep clone passed. Four choices in it are yours; the PR waits for your review.

1. When the main checkout is dirty, the runner stashes the changes under a named entry (`rachetari <run> before <card>`) and retries. Nothing is lost, but if another session works in that checkout, its changes vanish into the stash until popped. Keep it? — Recommended: keep the stash, and list it in the question list so you see it on return. Other options: hold the card as infra without touching the checkout; stash only files the runner itself wrote.

Answer: the recommended (owner, 2026-12-21): keep the stash, and list it in the question list so it's seen on return.

2. Evidence and screenshot folders that are always in a card's scope are a fixed list in code (`**/evidence/**`, `**/screenshots/**`, `**/ui-shots/**`, `**/shots/**`). Make it a `rachetari.json` field? — Recommended: keep the fixed list for now and add the field in PR 2 with the kit's validator. Other options: add the field now (schema change); leave it fixed for good.

Answer: the recommended (owner, 2026-12-21): keep the fixed list for now; the `rachetari.json` field comes with PR 2 and the kit's validator.

3. A merge conflict with develop is classed as infra: drop the card's work and rebuild from a fresh develop, once. Decided for you. Keep it? — Recommended: keep it; in one lane a conflict means develop moved under the card. Other options: class it as check (a fix round resolves the conflict in place).

Answer: the recommended (owner, 2026-12-21): keep it as infra. Revisit when lanes land, since with several lanes a conflict can mean two cards touched the same file.

4. Your rule "no bookkeeping commits" conflicts with refit rule §1's "append one line to metrics/refit.ndjson" at the end of each work package. No line was added for #128. Which wins? — Recommended: no refit line now; PR 5 writes metrics on merge, which replaces it. Other options: add the refit line as the PR's last commit.

Answer: the recommended (owner, 2026-12-21): no refit line for #128; PR 5 writes metrics on merge, which replaces the per-package line.

Also yours, no question: merge #125 (the trial findings), then #127 (the postmortem, the parked lines and this section). Rotate the Turso token if you haven't; it was pasted in chat on 2026-12-09.

## Postmortem decisions (owner, 2026-12-21)

1. SCOPE.md rule 3 changes: lanes by default, as many as the machine's slots allow, at most 3. One lane is no longer the default. Now in `SCOPE.md` "Limits" and rule 3; built as refit 4.16.
2. Design skills that ship hooks: install their text without the hooks (the lightweight option). No skill's hook or hook installer is copied, run or allow-listed. Now in `DECISIONS.md` D-20.
3. The judge runs at the end of a run: every runnable card is built and pre-checked first, then all are reviewed in one batch, then delivered. Now in `SCOPE.md` "Per card"; built as refit 4.18.
4. Still yours: merging #125, #127 and #128, and confirming the Turso token was rotated.
