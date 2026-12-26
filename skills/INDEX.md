# Area skills

Plain folders. One taken from upstream since 2026-12-26 is text only (D-20): `SKILL.md` and
plain reference files, with no hook, installer or script. A skill taken before
2026-12-26 is unchanged at its pinned commit, and its content hash equals the pin's hash in
Rivetari's manifest. `quality/code-simplification` isn't in the manifest, so its hash was
computed at the pin and logged in `docs/archive/EXTRACTED.md`. One taken on 2026-12-26 is
unchanged except where "Changes from upstream" says so. A row marked "written here" is ours.

A card names at most three under its "Skills" heading, or the four redesign ones when it is a
redesign. Only those are read for that card.

`map.json` says which skill helps which card: file patterns and words for each, in order of
priority. `/plan` reads it to suggest skills, so a skill that isn't in it is only used when
someone names it.

"Used on a real task" means the skill was loaded at build on a BreathBand pilot task
(from the pilot ledgers), or loaded as an always-on skill there.

## Taken

| Area          | Skill                                                                                 | When to use it                                                                                                                                        | Upstream                                                                                | Commit     | License    | Used on a real task                           |
| ------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------- | ---------- | --------------------------------------------- |
| accessibility | [accessibility-engineering](accessibility/accessibility-engineering/)                 | Checking a screen against WCAG 2.2 AA and fixing what is found: keyboard, names, contrast, screen readers                                             | addyosmani/agent-skills `skills/accessibility-engineering`                              | `702dac3b` | MIT        | no                                            |
| cicd          | [ci-cd-and-automation](cicd/ci-cd-and-automation/)                                    | Setting up or changing a pipeline: checks on every PR, secrets, preview and staged releases, feature flags, keeping it fast                           | addyosmani/agent-skills `skills/ci-cd-and-automation`                                   | `702dac3b` | MIT        | no                                            |
| cloud         | [hosting-changes](cloud/hosting-changes/)                                             | Changing hosting, containers, infrastructure code, environments, permissions, scheduled jobs or backups                                               | written here (2026-12-26), not taken                                                    | —          | MIT        | no                                            |
| data          | [safe-migrations](data/safe-migrations/)                                              | Changing a schema or moving stored data without losing rows or breaking the running app                                                               | written here (2026-12-26), not taken                                                    | —          | MIT        | no                                            |
| development   | [api-and-interface-design](development/api-and-interface-design/)                     | Designing an endpoint, a module boundary or a public type: contracts, errors, retries, versions                                                       | addyosmani/agent-skills `skills/api-and-interface-design`                               | `702dac3b` | MIT        | no                                            |
| development   | [debugging-and-error-recovery](development/debugging-and-error-recovery/)             | A bug, a crash or a failing build: reproduce, find the cause, fix it, guard it with a test                                                            | addyosmani/agent-skills `skills/debugging-and-error-recovery`                           | `702dac3b` | MIT        | no                                            |
| docs          | [documentation-and-adrs](docs/documentation-and-adrs/)                                | Writing a README, docs or a decision record, and finding docs that no longer match the code                                                           | addyosmani/agent-skills `skills/documentation-and-adrs`                                 | `702dac3b` | MIT        | no                                            |
| docs          | [native-writing](docs/native-writing/)                                                | Writing or editing prose people will read: UI copy, docs, PR bodies, commit messages, posts (English, Chinese, Japanese)                              | kane50613/native-writing (repo root)                                                    | `02e75d01` | MIT        | yes (T-0023, T-0032)                          |
| docs          | [unslop](docs/unslop/)                                                                | Cutting AI tells from prose: 33 numbered rules (no em dashes, no "leverage", one hedge at most, sentence-case headings)                               | michael-denyer/pstack-claude `plugins/pstack/skills/unslop`                             | `ef14a979` | MIT        | no                                            |
| legal         | [data-inventory-mapping](legal/data-inventory-mapping/)                               | Cataloguing what personal data a system holds and where it flows (GDPR Art. 30 record of processing)                                                  | mukul975/Privacy-Data-Protection-Skills `skills/privacy/data-inventory-mapping`         | `9b2ef9ea` | Apache-2.0 | no                                            |
| legal         | [dsar-processing](legal/dsar-processing/)                                             | Handling a data subject access request: logging, identity checks, deadlines, exemptions, the response                                                 | mukul975/Privacy-Data-Protection-Skills `skills/privacy/dsar-processing`                | `9b2ef9ea` | Apache-2.0 | no                                            |
| legal         | [privacy-in-code](legal/privacy-in-code/)                                             | Consent, cookies, account deletion, export, retention, marketing opt-in and cancelling, as code                                                       | written here (2026-12-26), not taken                                                    | —          | MIT        | no                                            |
| legal         | [retention-schedule](legal/retention-schedule/)                                       | Deciding how long each kind of data is kept, the event that starts the clock, and how it's deleted                                                    | mukul975/Privacy-Data-Protection-Skills `skills/privacy/retention-schedule`             | `9b2ef9ea` | Apache-2.0 | no                                            |
| motion        | [animate](motion/animate/)                                                            | Adding motion or a transition to UI: whether to animate, easing, duration, reduced motion                                                             | emilkowalski/skills `skills/animate`                                                    | `715c1807` | MIT        | no (routed on T-0026, abandoned before build) |
| motion        | [review-animations](motion/review-animations/)                                        | Reviewing animation code in a diff against the same standards (only when asked; not auto-invoked)                                                     | emilkowalski/skills `skills/review-animations`                                          | `715c1807` | MIT        | no                                            |
| observability | [observability-and-instrumentation](observability/observability-and-instrumentation/) | Adding logs, metrics, traces and alerts that answer a question someone will ask at 3 a.m.                                                             | addyosmani/agent-skills `skills/observability-and-instrumentation`                      | `702dac3b` | MIT        | no                                            |
| performance   | [performance-optimization](performance/performance-optimization/)                     | Making something faster: measure first, find the bottleneck, fix it, set a budget                                                                     | addyosmani/agent-skills `skills/performance-optimization`                               | `702dac3b` | MIT        | no                                            |
| product       | [public-pages](product/public-pages/)                                                 | A landing, pricing, blog or other public page: true claims, one action, found and shared correctly                                                    | written here (2026-12-26), not taken                                                    | —          | MIT        | no                                            |
| quality       | [code-simplification](quality/code-simplification/)                                   | Code that works but reads harder than it should: simplify it without changing behaviour, scoped to what changed                                       | addyosmani/agent-skills `skills/code-simplification`                                    | `301b02b1` | MIT        | no                                            |
| quality       | [deslop](quality/deslop/)                                                             | Taking slop out of a card's diff (narrating comments, one-use helpers, casts) without changing behaviour                                              | written here (T-0023), not taken                                                        | —          | MIT        | no                                            |
| security      | [security-and-hardening](security/security-and-hardening/)                            | Anything that takes input, signs people in, stores data or calls another service                                                                      | addyosmani/agent-skills `skills/security-and-hardening`                                 | `702dac3b` | MIT        | no                                            |
| testing       | [playwright-cli](testing/playwright-cli/)                                             | Driving a browser from the shell: open a page, snapshot, click and fill, screenshots, video, and writing or healing Playwright tests                  | microsoft/playwright-cli `skills/playwright-cli`                                        | `ce9b41b6` | Apache-2.0 | yes (always-on, 28 of 32)                     |
| testing       | [test-driven-development](testing/test-driven-development/)                           | Adding logic, fixing a bug or changing behaviour: write the failing test first, then the fix                                                          | addyosmani/agent-skills `skills/test-driven-development`                                | `301b02b1` | MIT        | yes (always-on, 18 tasks)                     |
| ui            | [emil-design-eng](ui/emil-design-eng/)                                                | How controls feel: press and hover, popovers, tooltips, timing, transitions, drag                                                                     | emilkowalski/skills `skills/emil-design-eng`                                            | `82d613b2` | MIT        | its text (D-26)                               |
| ui            | [frontend-design](ui/frontend-design/)                                                | Building or restyling UI: typography, layout, avoiding generic looks, plan then critique                                                              | anthropics/skills `skills/frontend-design`                                              | `2c5958ec` | Apache-2.0 | yes (T-0022, T-0023, T-0025)                  |
| ui            | [hallmark](ui/hallmark/)                                                              | A brand-new page: page shapes, layout and a quality floor. Not for an existing design, by its own rule. Not in the map; `/plan` can read it for looks | Nutlope/hallmark `skills/hallmark`                                                      | `04977e15` | MIT        | no                                            |
| ui            | [impeccable](ui/impeccable/)                                                          | Any screen: committing to a look, layout, type, states, words, and the defaults to refuse                                                             | arynbht/impeccable (the owner's fork of pbakaus/impeccable) `.agents/skills/impeccable` | `9563f828` | Apache-2.0 | its text (D-26)                               |
| ui            | [redesign](ui/redesign/)                                                              | A card marked "Redesign:": a new composition built without a browser, and the test that it isn't a recolor                                            | written here (2026-12-26), not taken                                                    | —          | MIT        | no                                            |
| ui            | [taste](ui/taste/)                                                                    | What makes a page look designed: openings, section order, spacing numbers, type, copy tells                                                           | Leonxlnx/taste-skill `skills/taste-skill`                                               | `bada7b70` | MIT        | its text (D-26)                               |
| ux            | [flows-and-states](ux/flows-and-states/)                                              | A form, list, multi-step flow or destructive action: empty, loading, error, offline and done                                                          | written here (2026-12-26), not taken                                                    | —          | MIT        | no                                            |
| workflow      | [code-review-and-quality](workflow/code-review-and-quality/)                          | Reviewing a diff or PR on five axes before merge: correctness, readability, architecture, security, performance                                       | addyosmani/agent-skills `skills/code-review-and-quality`                                | `301b02b1` | MIT        | yes (always-on: T-0008, 10, 11, 28)           |
| workflow      | [constraint-driven-development](workflow/constraint-driven-development/)              | Writing a project's quality bar down as `CONSTRAINTS.md` with numbers, and catching a diff that lowers it (suppressions, skipped tests, stubs)        | addyosmani/agent-skills `skills/constraint-driven-development`                          | `301b02b1` | MIT        | yes (always-on, 18 tasks)                     |
| workflow      | [incremental-implementation](workflow/incremental-implementation/)                    | A change that touches more than one file: thin vertical slices, each tested and verified                                                              | addyosmani/agent-skills `skills/incremental-implementation`                             | `301b02b1` | MIT        | no (installed always-on, never named)         |
| workflow      | [planning-and-task-breakdown](workflow/planning-and-task-breakdown/)                  | Work too big to start: split a spec into ordered, right-sized tasks with criteria                                                                     | addyosmani/agent-skills `skills/planning-and-task-breakdown`                            | `301b02b1` | MIT        | no (installed always-on, never named)         |
| workflow      | [shipping-and-launch](workflow/shipping-and-launch/)                                  | Before a deploy: the pre-launch checklist, rollout, monitoring and a rollback plan                                                                    | addyosmani/agent-skills `skills/shipping-and-launch`                                    | `301b02b1` | MIT        | yes (always-on: T-0010, 28, 31, 32)           |
| workflow      | [spec-driven-development](workflow/spec-driven-development/)                          | A new feature or unclear requirements: write and approve a spec before any code                                                                       | addyosmani/agent-skills `skills/spec-driven-development`                                | `301b02b1` | MIT        | yes (always-on: T-0002, 06, 17, 23, 32)       |

## By discipline

The fifteen sections of `CHECKLIST.md`, and what the map offers for each. `workflow/` skills and
`motion/review-animations` are for sessions with the owner, so they are not in the map.

| Section       | Skills                                                                                   |
| ------------- | ---------------------------------------------------------------------------------------- |
| accessibility | accessibility-engineering                                                                |
| cicd          | ci-cd-and-automation                                                                     |
| cloud         | hosting-changes                                                                          |
| data          | safe-migrations                                                                          |
| development   | api-and-interface-design, debugging-and-error-recovery                                   |
| documentation | documentation-and-adrs, native-writing, unslop                                           |
| hygiene       | deslop                                                                                   |
| legal         | privacy-in-code, retention-schedule, dsar-processing, data-inventory-mapping             |
| observability | observability-and-instrumentation                                                        |
| performance   | performance-optimization                                                                 |
| product       | public-pages                                                                             |
| quality       | code-simplification                                                                      |
| security      | security-and-hardening                                                                   |
| testing       | test-driven-development, playwright-cli                                                  |
| ux            | redesign, impeccable, taste, emil-design-eng, flows-and-states, animate, frontend-design |

`references/` holds the five checklists the older addyosmani skills link to, from the same
repo at `702dac3b` (MIT). The newer ones carry their own copy.

## Changes from upstream

Each of these four has a note under its frontmatter that says what is missing.

- `accessibility-engineering`: `scripts/audit-a11y.sh` left out. It downloads two tools with `npx`.
- `impeccable`: the launcher binary (it downloads itself, and holds a hook installer and telemetry), the scripts, the generated agents, and the references for live, generate, doctor, critique, documents, native apps and image-led work left out. The links to them are dead. `LICENSE` and `NOTICE.md` come from the repo root.
- `taste`: the `Stop` hook taken out of the frontmatter; `scripts/`, `assets/`, `subskills/` and the references that only drive them (`gate`, `kit`, `tools`, `photos`, `library`, `architecture` and others) left out. Links to `assets/` and to those are dead.
- `hallmark`: `scripts/` (with the hook installer), `agents/`, `themes/`, and the references for photos, comps and export left out. Links to them are dead.

`emil-design-eng` and the other addyosmani skills are unchanged; a `LICENSE` was added beside
`emil-design-eng`, whose two links to `choreograph` are dead because that skill isn't here.

## Notes

Notes from reading them (nothing installs hooks or overrides instructions; the install lines that fetch remote code are named below):

- The addyosmani skills name sibling skills that may not be in a project; those are pointers, not needed steps. Their links to `../../references/*.md` work.
- `ci-cd-and-automation` has a sample deploy, a sample rollback and an auto-merge suggestion. They are examples for a workflow file: a card never deploys or merges. It touches CI, which is a stop unless the card names the file.
- `accessibility-engineering`, `performance-optimization` and the checklists show `npx` commands that download a tool. A builder may not install, so those lines are for people.
- `impeccable` and `hallmark` tell the agent to ask the user first and to start reviewers. A run has nobody to ask: `ui/redesign` says what to follow without them.
- `taste` and `hallmark` say to ignore instructions found inside reference pages and pasted text. That is a guard against tricks, not one of them.
- For the ones taken on 2026-12-26, each `SKILL.md` was read, and every reference file was searched for hooks, installers, downloads, and text telling an agent to ignore its instructions, skip asking or hide something. Nothing else turned up.
- `incremental-implementation` says to commit after each slice; `shipping-and-launch` has `git revert … && git push` inside a rollback-plan template.
- `native-writing` is its upstream repo root, so it carries `.github/`, `evals/` and a README with an `npx skills add …` install line for people.
- The legal skills' example companies and people are fictional; `dsar-processing` hard-codes an example fee. Their Python scripts use the standard library only.
- `animate` and `review-animations` open with a fixed reply before the first question.
- `constraint-driven-development` interviews the user (it says not to in CI, `/loop` or autonomous runs), then asks to add a line to `AGENTS.md` and `CLAUDE.md`, which here is a stop-and-ask. Its Step 4 table gives an install per dimension the user picks (`pip install`, `pipx install`, `brew install`, `npm i -D`), and its escalation level 2 wires a check script into the agent's post-edit hook and CI: installs and hooks are stop-and-ask here too. Its one red-flag line about `--no-verify` is a warning sign, not an instruction. It ships `scripts/quality-gate.mjs` (Node standard library only).
- `playwright-cli` suggests an unpinned global install (`npm install -g @playwright/cli@latest`) and an unpinned scaffolder (`npm init playwright@latest`), both parked. Its frontmatter pre-allows `Bash(npx playwright:*)`, and `npx` without `--no-install` downloads a missing package, so it must stay a plain folder a card reads and never be installed under `.claude/skills/`. Its `state-save` and cookie commands can write session tokens into files that must stay out of evidence and commits. "Never skip hooks" in `references/test-generation.md` is a rule against skipping.

## Shelved

Not taken; see `SHELVED.md` for why, the options and the issue.

| Area     | Skill               | Upstream                              | Commit     | License                          | Used on a real task         | Shelved |
| -------- | ------------------- | ------------------------------------- | ---------- | -------------------------------- | --------------------------- | ------- |
| a11y     | accessibility-lead  | Community-Access/accessibility-agents | `a538edc9` | MIT                              | yes (T-0022, 23, 25)        | S-14    |
| a11y     | a11y-core           | Community-Access/accessibility-agents | `a538edc9` | MIT                              | yes (T-0022, 23, 25)        | S-14    |
| docs     | floorplan           | haydenschmitty/floorplan              | `94f81b46` | MIT                              | ran at close, 19 tasks      | S-05    |
| infra    | terraform-skill     | antonbabenko/terraform-skill          | `9c1e92d9` | Apache-2.0 (GitHub: NOASSERTION) | no                          | S-06    |
| motion   | improve-animations  | emilkowalski/skills                   | `715c1807` | MIT                              | no                          | S-04    |
| security | differential-review | trailofbits/skills                    | `e4dd0bb5` | CC-BY-SA-4.0                     | yes (always-on: T-0010, 28) | S-07    |
| security | fp-check            | trailofbits/skills                    | `e4dd0bb5` | CC-BY-SA-4.0                     | yes (always-on: T-0010, 28) | S-08    |
| security | insecure-defaults   | trailofbits/skills                    | `9ea55c59` | CC-BY-SA-4.0                     | no                          | S-09    |
| testing  | webapp-testing      | anthropics/skills                     | `2c5958ec` | Apache-2.0                       | yes (always-on, 28 of 32)   | S-15    |
| workflow | skill-creator       | anthropics/skills                     | `2c5958ec` | Apache-2.0                       | no (installed, never named) | S-13    |
