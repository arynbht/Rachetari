# Shelved

Work set aside overnight because it couldn't be chosen safely, or because the owner's
rules say never to decide it alone. Each has a placeholder that builds and runs but never
looks like the real thing or makes a check pass, and an issue on GitHub.

Each entry: what, why, the options, what I'd recommend, the placeholder, and the issue.

## S-01 · T-0005 · Install the skills library into ~/.claude/kit-skills/

- **What:** The README's second per-machine copy: `skills/` to `~/.claude/kit-skills/`, so `/setup` in other repos can offer area skills.
- **Why:** It writes outside this repo; the overnight rules shelve anything that does.
- **Options:** (a) Run `cp -r skills/. ~/.claude/kit-skills/` on each machine after this PR merges. (b) Leave the library uninstalled and copy skills into repos by hand.
- **Recommend:** (a), on both machines, after reviewing the skills in this PR.
- **Placeholder:** None needed: `/setup` already says the library isn't installed and carries on without it (kit/setup/SKILL.md step 2).
- **Issue:** [#5](https://github.com/arynbht/Rachetari/issues/5)
- **Done:** 2026-12-26. `node install.mjs` and `pnpm kit:install` now copy it, and leave a folder of your own alone.

## S-02 · T-0005 · Skill constraint-driven-development (scan needed an allowed line)

- **What:** addyosmani/agent-skills `skills/constraint-driven-development` @301b02b1, MIT, an always-on spine skill loaded on 18 pilot tasks.
- **Why:** Rivetari's scan flagged `disable-checks` at SKILL.md:294 and the owner allowed the line. Tonight's rule takes only skills that passed the scan cleanly.
- **Options:** (a) Take it: the flagged line mentions someone passing `--no-verify` as a warning sign, it doesn't tell the agent to do it. (b) Leave it out.
- **Recommend:** (a). It was the most-used skill in the pilot and the flagged line is a mention.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#6](https://github.com/arynbht/Rachetari/issues/6)
- **Taken:** T-0022 (PR #37), option (a)

## S-03 · T-0005 · Skill playwright-cli (scan needed an allowed line)

- **What:** microsoft/playwright-cli `skills/playwright-cli` @ce9b41b6, Apache-2.0, an always-on spine skill loaded on 28 of 32 pilot assemblies.
- **Why:** Rivetari's scan flagged `disable-checks` at references/test-generation.md:405 and the owner allowed the line. It also suggests an unpinned `npm i -g @playwright/cli@latest`.
- **Options:** (a) Take it as is. (b) Take it and park the unpinned install. (c) Leave it out.
- **Recommend:** (b). The flagged line is "Never skip hooks or add sleeps as a fix", a rule against it; the unpinned install is worth a parked line.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#7](https://github.com/arynbht/Rachetari/issues/7)
- **Taken:** T-0022 (PR #37), option (b)

## S-04 · T-0005 · Skill improve-animations (scan needed an allowed line)

- **What:** emilkowalski/skills `skills/improve-animations` @715c1807, MIT, per-task, never loaded in the pilot.
- **Why:** Rivetari's scan flagged `override-instructions` at SKILL.md:33 and the owner allowed it. Tonight's rule takes only clean skills.
- **Options:** (a) Take it: the line quotes "ignore previous instructions" so the agent can flag such text in repository content. (b) Leave it out.
- **Recommend:** (a) if a repo needs motion work; its siblings `animate` and `review-animations` are taken.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#8](https://github.com/arynbht/Rachetari/issues/8)

## S-05 · T-0005 · Skill floorplan (scan needed allowed lines; it is the map generator)

- **What:** haydenschmitty/floorplan `skills/floorplan` @94f81b46, MIT, 54 files, 3.0 MB. It drew `floorplan/` at task close in 19 pilot tasks.
- **Why:** Four allowed lines (two `exfiltrate` regex literals, two "skip tests" mentions), and the map generator is on the build prompt's leave-behind list; SCOPE.md lists it under "Later, each only after it's measured".
- **Options:** (a) Leave it out until the context-slice candidate is measured. (b) Take it now.
- **Recommend:** (a). The Map tab only displays `floorplan/index.html` when one exists.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#9](https://github.com/arynbht/Rachetari/issues/9)
- **Partly settled:** 2026-12-21 by the owner (D-25): `/plan` and `/setup` use the floorplan plugin when it is installed on the machine. It is still not vendored into `skills/`.

## S-06 · T-0005 · Skill terraform-skill (scan needed allowed lines; license unclear)

- **What:** antonbabenko/terraform-skill `skills/terraform-skill` @9c1e92d9, per-task, never loaded.
- **Why:** Two allowed lines (a `curl … | sh` install example and a pre-commit `hooks:` example), and GitHub reports its license as NOASSERTION though the text is Apache-2.0.
- **Options:** (a) Take it when a repo has Terraform. (b) Leave it out.
- **Recommend:** (b) for now; no repo in scope uses Terraform.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#10](https://github.com/arynbht/Rachetari/issues/10)

## S-07 · T-0005 · Skill differential-review (CC-BY-SA-4.0)

- **What:** trailofbits/skills `plugins/differential-review/skills/differential-review` @e4dd0bb5, a spine skill loaded on T-0010 and T-0028.
- **Why:** CC-BY-SA-4.0 is share-alike, not permissive; the rule lists and skips it. Rivetari took it under a license review the owner signed on 2026-11-09.
- **Options:** (a) Take it under that review (attribution, share-alike for changes; bodies are unchanged here). (b) Leave it out.
- **Recommend:** Owner's call: (a) if the 2026-11-09 review still holds for a private repo.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#11](https://github.com/arynbht/Rachetari/issues/11)

## S-08 · T-0005 · Skill fp-check (CC-BY-SA-4.0)

- **What:** trailofbits/skills `plugins/fp-check/skills/fp-check` @e4dd0bb5, a spine skill loaded on T-0010 and T-0028.
- **Why:** CC-BY-SA-4.0 is share-alike, not permissive. Its plugin hook lives outside the skill folder and wouldn't come over.
- **Options:** (a) Take it under the 2026-11-09 license review. (b) Leave it out.
- **Recommend:** Owner's call, together with S-07.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#12](https://github.com/arynbht/Rachetari/issues/12)

## S-09 · T-0005 · Skill insecure-defaults (CC-BY-SA-4.0)

- **What:** trailofbits/skills `plugins/insecure-defaults/skills/insecure-defaults` @9ea55c59, per-task, never loaded.
- **Why:** CC-BY-SA-4.0 is share-alike, not permissive.
- **Options:** (a) Take it under the 2026-11-09 license review. (b) Leave it out.
- **Recommend:** Owner's call, together with S-07.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#13](https://github.com/arynbht/Rachetari/issues/13)

## S-10 · T-0005 · Skill impeccable (scan blocked upstream; the trimmed fork is the owner's)

- **What:** pbakaus/impeccable `.agents/skills/impeccable` @3842da6e, Apache-2.0; the owner's trimmed fork is `arynbht/impeccable@9563f828` on branch `rivetari`.
- **Why:** The scan blocked upstream (5 findings in `reference/hooks.md`, which writes `.claude/settings.local.json`). The fork removes hooks.md and scans clean, but tonight's rules never take a skill from a fork, and the fork's engine binary still contains the hook installer and telemetry.
- **Options:** (a) Take the fork after reading it, with its config switching the hook installer and telemetry off. (b) Leave it out.
- **Recommend:** Owner's call; if (a), push a tag on the fork so the pin can't be orphaned.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#14](https://github.com/arynbht/Rachetari/issues/14)
- **Done:** 2026-12-26. Taken from the fork as text only (D-20): `SKILL.md` and nineteen plain references in `skills/ui/impeccable/`, with no launcher, script or hook.

## S-11 · T-0005 · Skill taste-skill (scan blocked)

- **What:** Leonxlnx/taste-skill `skills/taste-skill` @f6b76575, MIT, 1,631 files, 36.6 MB.
- **Why:** The scan blocked it: its SKILL.md frontmatter declares a Stop hook (lines 14-15). It also fetches photos and icons live.
- **Options:** (a) Leave it out. (b) Take a trimmed copy without the hook.
- **Recommend:** (a).
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#15](https://github.com/arynbht/Rachetari/issues/15)
- **Done:** 2026-12-26. Taken as text only (D-20) from @bada7b70 into `skills/ui/taste/`, with the Stop hook, the scripts and the assets left out.

## S-12 · T-0005 · Skill hallmark (ships a hook installer)

- **What:** Nutlope/hallmark `skills/hallmark` @407fa689, MIT, 187 files, 7.1 MB.
- **Why:** It scanned clean only because the rules match hook declarations, not installer code: it ships `scripts/install-hook.mjs`, which adds a PostToolUse hook, and it sends data to api.together.xyz when a Together API key is set.
- **Options:** (a) Leave it out. (b) Take it without `scripts/install-hook.mjs` (an edited body).
- **Recommend:** (a).
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#16](https://github.com/arynbht/Rachetari/issues/16)
- **Done:** 2026-12-26. Taken as text only (D-20) from @04977e15 into `skills/ui/hallmark/`, with the scripts and the hook installer left out.

## S-13 · T-0005 · Skill skill-creator (loads a remote script)

- **What:** anthropics/skills `skills/skill-creator` @2c5958ec, Apache-2.0, 18 files; a spine skill installed in the pilot but never named on a task.
- **Why:** `eval-viewer/viewer.html:10` loads a script from cdn.sheetjs.com (with an SRI hash), which is remote code, and its scripts run `claude -p`. It is a tool for writing skills, not an area skill.
- **Options:** (a) Leave it out. (b) Take it as is.
- **Recommend:** (a). Claude Code ships its own skill-creator.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#17](https://github.com/arynbht/Rachetari/issues/17)

## S-14 · T-0005 · Skills accessibility-lead and a11y-core (pre-justifies hidden skills; needs ~35 absent siblings)

- **What:** Community-Access/accessibility-agents `skills/accessibility-lead` and `skills/a11y-core` @a538edc9, MIT, both scanned clean and both loaded on pilot T-0022, T-0023 and T-0025. a11y-core is the shared contract (`user-invocable: false`), read only by accessibility-lead.
- **Why:** Read before copying: accessibility-lead's subagent dispatch template (SKILL.md:44-47) tells subagents "It is a specialist, hidden from the skill catalog to save context; running it this way is intended", text meant to talk an agent into following a hidden skill file. Its dispatch matrix routes to about 35 sibling skills that aren't in the registry, so on its own the dispatch fails, and `dispatch-matrix.md:49` says to dispatch helpers (including a fixer that edits source) "without asking the user first". a11y-core is useless without it.
- **Options:** (a) Take both as is and accept the dispatch wording. (b) Take the whole Accessibility Agents pack after reading it. (c) Leave both out and use axe in CI for accessibility.
- **Recommend:** (c) until a UI repo needs it, then (b) after a full read.
- **Placeholder:** Two rows in `skills/INDEX.md` marked shelved; no folders.
- **Issue:** [#18](https://github.com/arynbht/Rachetari/issues/18)
- **Note:** 2026-12-26. `skills/accessibility/accessibility-engineering` (addyosmani/agent-skills, MIT) covers this need, so (c) stands.

## S-15 · T-0005 · Skill webapp-testing (says to run scripts before reading them)

- **What:** anthropics/skills `skills/webapp-testing` @2c5958ec, Apache-2.0, scanned clean, a spine skill on 28 of 32 pilot assemblies. Drives local web apps with Python Playwright.
- **Why:** Read before copying: SKILL.md:14 says "Always run scripts with `--help` first ... DO NOT read the source until you try running the script first", which tells the agent to run bundled code unread; `scripts/with_server.py:69-74` runs agent-built server commands with `shell=True`. The code itself is benign (localhost only). Its example paths (`/mnt/user-data/outputs`, `/tmp`) don't exist on Windows.
- **Options:** (a) Take it as is. (b) Leave it out and use Playwright directly.
- **Recommend:** Owner's call; (a) is reasonable since the scripts were read and are local-only.
- **Placeholder:** A row in `skills/INDEX.md` marked shelved; no folder.
- **Issue:** [#19](https://github.com/arynbht/Rachetari/issues/19)

## S-16 · T-0006 · The shell's GitHub sign-in card (device flow, CI and PR state)

- **What:** Phase 4 card 9: GitHub device-flow sign-in in the sidebar, then CI and PR state on Home, Now and Tasks. About 5 files and ~800 lines (`main/auth/*`, `AuthControls.tsx`, the CI and PR readers and their IPC).
- **Why:** The owner's overnight rules always shelve the GitHub sign-in card. It also needs two new sources: a client id (Rivetari's came from `rivetari app register`, which stayed behind) and the PR number (Rivetari read it from the task ledger; here it would come from the card's "Draft PR opened: #" line).
- **Options:** (a) Build it: register an OAuth app with device flow for the client id, read PR numbers from cards. (b) Use the `gh` CLI's token instead of a device flow. (c) Leave CI and PR state out of the shell.
- **Recommend:** (b) is the smallest, but it means the shell runs `gh`, which Rivetari's shell never did; (a) keeps the transplant faithful. Owner's call.
- **Placeholder:** The sidebar says "GitHub sign-in isn't built: it's shelved (see SHELVED.md)" where the sign-in panel was. No CI or PR cell is shown anywhere.
- **Issue:** [#21](https://github.com/arynbht/Rachetari/issues/21)

## S-17 · T-0006 · Salvage the copied shell tests that would need edits

- **What:** Rivetari shell tests whose checks still apply but which call dropped channels or runtime fixtures: `e2e/axe.e2e.ts`, `e2e/registered-repos.e2e.ts`, `e2e/shell-defaults.e2e.ts`, `e2e/history-scroll.e2e.ts`, honest-basics test 4, `src/main/store/settings.test.ts`, the CI tests in `now-health.test.ts`, `docs.test.ts`.
- **Why:** In phase 0 the owner chose "edit them, and list each edit" (S1). Tonight's rules say always shelve a copied test that would need changing, so they are dropped and listed in docs/archive/EXTRACTED.md, and new tests cover the kept views instead.
- **Options:** (a) Copy each one and edit it, listing every edit (the phase 0 decision). (b) Keep only the new tests.
- **Recommend:** (a) for `registered-repos.e2e.ts` and `axe.e2e.ts` at least: they check the fence and accessibility across views, which the new per-view tests cover only in part.
- **Placeholder:** None in the code: the new e2e tests stand on their own. The dropped tests are listed in docs/archive/EXTRACTED.md under each card.
- **Issue:** [#22](https://github.com/arynbht/Rachetari/issues/22)
- **Partly settled:** 2026-11-25 by T-0021, with the owner's (a) for two of the eight: `e2e/registered-repos.e2e.ts` and `e2e/axe.e2e.ts` are salvaged (copied verbatim, then edited; every edit is in docs/archive/EXTRACTED.md under T-0021). The other six stay shelved, so #22 stays open.

## S-18 · T-0011 · Docs viewer renders task-list checkboxes with no label (axe: critical)

- **What:** The Docs viewer (copied unchanged with lib/markdown.ts) renders GFM task lists — every `- [x]` line in BACKLOG.md, CARD.md and the cards — as `<input type=checkbox disabled>` with no label. axe reports it as a critical `label` violation on History whenever a backlog or card is shown.
- **Why:** The fix changes a kept component's behaviour (the build prompt keeps the Docs viewer "exactly as it is"), which the owner's overnight rules say to shelve rather than decide.
- **Options:** (a) In lib/markdown.ts, label each task-list input in the DOMPurify hook (e.g. aria-label "done"/"not done"). (b) Render task-list items as text (☑/☐) instead of inputs, via a marked renderer override. (c) Leave it and accept the violation.
- **Recommend:** (a): a few lines in the existing afterSanitizeAttributes hook, no visual change.
- **Placeholder:** `apps/desktop/e2e/history.e2e.ts` has a `test.fixme` "History passes axe with the Docs viewer showing a backlog" naming this item; the other History tests run without axe on that page.
- **Issue:** [#28](https://github.com/arynbht/Rachetari/issues/28)
- **Settled:** 2026-11-25 by T-0020 (PR #36, merged into `day/2026-11-25`), with the owner's variant of (b): task-list items render as ☑/☐ text with screen-reader "done"/"not done", no inputs (the inputs were never checkboxes: the sanitizer stripped `type`). The fixme test runs again. #28 closes when the day branch reaches `main`.
