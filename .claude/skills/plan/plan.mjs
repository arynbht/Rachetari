#!/usr/bin/env node
// The deterministic half of /plan (refit plan 5.2 and 5.3): risk tier from globs,
// fitting a card list to the review budget, rendering the plan page and cards, and
// reading the one-approval reply. Plain JS with no dependencies, so it installs
// with the skill. The judgment (splitting work into cards) stays in SKILL.md.
//
// Usage: node plan.mjs size|tier|render <plan.json>
//        node plan.mjs approve <plan.json> "<reply>"
//        node plan.mjs map [<repo dir>]   whether floorplan/ has a map, and how stale
//        node plan.mjs look [<repo dir>]  whether DESIGN.md says what screens look like
//
// plan.json:
//   { "date": "2026-12-09",
//     "budget": { "lines": 1500, "cards": 5, "minutes": 45 },   // rachetari.json reviewBudget, or the day doc's
//     "deliver": "merge",                                        // rachetari.json deliver; "pr": I read every card
//     "riskPaths": { "auth": ["**/auth/**"] },                   // rachetari.json riskPaths
//     "cards": [{ "id": "T-0101", "title": "feat(x): ...", "why": "...",
//                 "priority": "must|should|could", "dependsOn": ["T-0100"],
//                 "files": ["src/a.ts"], "criteria": [{ "text": "...", "check": "pnpm test" }],
//                 "assumptions": [], "outOfScope": [], "constraints": [],
//                 "skills": [], "stopAndAsk": [], "lines": 120,
//                 "ui": true,                                    // it adds or changes a screen
//                 "redesign": true,                              // it replaces a design (implies ui)
//                 "disciplines": ["security"] }],                // see skills.mjs, which fills "skills"
//     "questions": [{ "card": "T-0101", "text": "...", "recommended": "..." }] }
// The question that picks a look has "card": "look".
// Exit: 0 ok; 1 the plan needs attention (a card over its limits, a check only an eye can
// make, or a redesign not marked as one) or the reply is not understood; 2 bad arguments.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const LIMITS = { files: 10, criteria: 5, lines: 300 };
export const PRIORITIES = ["must", "should", "could"];

/** A glob as a RegExp: `**` crosses folders, `*` and `?` don't. Dotfiles match. */
export function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      const slash = glob[i + 2] === "/";
      out += slash ? "(?:.*/)?" : ".*";
      i += slash ? 2 : 1;
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

const norm = (p) => p.replace(/\\/g, "/").replace(/^\.\//, "");

/** The risk group each file hits, and the tier: `needs-you` if any file hits, else `low`. */
export function riskTier(files, riskPaths = {}) {
  const groups = Object.entries(riskPaths).map(([group, globs]) => [
    group,
    (globs ?? []).map(globToRegExp),
  ]);
  const hits = [];
  for (const file of files.map(norm))
    for (const [group, res] of groups)
      if (res.some((re) => re.test(file))) hits.push({ file, group });
  return { tier: hits.length > 0 ? "needs-you" : "low", hits };
}

const rank = (p) => {
  const i = PRIORITIES.indexOf(p);
  return i === -1 ? 1 : i;
};

/** Each card's priority rank, raised to that of any card that needs it. */
function effectiveRanks(cards, byId) {
  const eff = new Map(cards.map((c) => [c.id, rank(c.priority)]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const c of cards)
      for (const d of c.dependsOn ?? [])
        if (byId.has(d) && eff.get(d) > eff.get(c.id)) {
          eff.set(d, eff.get(c.id));
          changed = true;
        }
  }
  return eff;
}

/** Cards by priority, then given order; each card's dependencies come before it. */
function judgingOrder(cards, byId, eff) {
  const sorted = cards
    .map((c, i) => ({ c, i }))
    .sort((x, y) => eff.get(x.c.id) - eff.get(y.c.id) || x.i - y.i)
    .map((x) => x.c);
  const order = [];
  const placed = new Set();
  const place = (c) => {
    if (placed.has(c.id)) return;
    placed.add(c.id);
    for (const d of c.dependsOn ?? []) if (byId.has(d)) place(byId.get(d));
    order.push(c);
  };
  sorted.forEach(place);
  return order;
}

/** Cards over the per-card limits, and why. */
function overLimits(cards) {
  const out = [];
  for (const c of cards) {
    const why = [];
    const files = c.files?.length ?? 0;
    const criteria = c.criteria?.length ?? 0;
    if (files > LIMITS.files) why.push(`${files} files`);
    if (criteria > LIMITS.criteria) why.push(`${criteria} criteria`);
    if ((c.lines ?? 0) > LIMITS.lines) why.push(`${c.lines} lines`);
    if (why.length > 0) out.push({ id: c.id, why: why.join(", ") });
  }
  return out;
}

/** At the pace the budget implies; null when it names no pace. */
const readingMinutes = (lines, budget) =>
  budget.lines && budget.minutes ? Math.ceil(lines / (budget.lines / budget.minutes)) : null;

const BY_EYE = /\bscreenshots? of\b|\bby eye\b/i;

/** Criteria a builder can't check: it has no browser, and nobody watches the run. */
const checkedByEye = (cards) =>
  cards.flatMap((c) =>
    (c.criteria ?? [])
      .filter((k) => BY_EYE.test(k.check ?? ""))
      .map((k) => ({ id: c.id, text: k.text })),
  );

const OVERHAUL = /\b(redesign\w*|overhaul\w*|revamp\w*|new look|new design)\b/i;

/** Cards that promise a new design but aren't marked as one: they come back as a recolor. */
const halfRedesigns = (cards) =>
  cards.filter((c) => !c.redesign && OVERHAUL.test(`${c.title}\n${c.why ?? ""}`)).map((c) => c.id);

/** The groups of the risk paths a card touches. */
const riskGroups = (plan, card) =>
  riskTier(card.files ?? [], plan.riskPaths).hits.map((h) => h.group);

/** What steers the agents: a run never changes it (the runner's `preflight/steers.ts`). */
const STEERS_AGENTS = [
  "**/.claude/**",
  "**/.claude",
  "**/CLAUDE.md",
  "**/CLAUDE.local.md",
  "**/AGENTS.md",
  "**/.mcp.json",
  "**/rachetari.json",
];

/** Whether a run refuses the card: it touches a risk path that steers the agents. */
export const refusedByRun = (plan) => (card) => {
  const steering = riskTier(card.files ?? [], { steering: STEERS_AGENTS }).hits;
  return riskTier(steering.map((h) => h.file), plan.riskPaths).hits.length > 0;
};

/**
 * Whether I read a card's pull request: it touches a risk path, or every card opens one
 * (rachetari.json `deliver: "pr"`). The others merge by themselves or are refused, and
 * cost no reading.
 */
export const readByMe = (plan) => (card) =>
  !refusedByRun(plan)(card) && (plan.deliver === "pr" || riskGroups(plan, card).length > 0);

/**
 * Fits cards to the budget, which is my reading: only a card `reads` says I read counts.
 * Order: must, then should, then could, each in the order given. A card needed by a
 * higher-priority card takes that priority. Over the lines or cards cap, a must goes in
 * `later` (planned and approved now, started by the next run) and any other is cut. A card
 * goes where a card it needs went.
 */
export function sizeCheck(cards, budget = {}, reads = () => true) {
  const maxLines = budget.lines ?? Infinity;
  const maxCards = budget.cards ?? Infinity;
  const byId = new Map(cards.map((c) => [c.id, c]));
  const eff = effectiveRanks(cards, byId);
  const kept = new Set();
  const later = [];
  const cut = [];
  let lines = 0;
  let toRead = 0;
  for (const c of judgingOrder(cards, byId, eff)) {
    const n = c.lines ?? 0;
    const row = (reason) => ({ id: c.id, priority: c.priority, lines: n, reason });
    const needs = c.dependsOn ?? [];
    const gone = needs.find((d) => cut.some((x) => x.id === d));
    const waits = needs.find((d) => later.some((x) => x.id === d));
    const mine = reads(c);
    const over = !mine
      ? undefined
      : toRead + 1 > maxCards
        ? `over the ${maxCards}-card cap`
        : lines + n > maxLines
          ? `over the ${maxLines}-line budget (${lines + n})`
          : undefined;
    if (gone) cut.push(row(`needs ${gone}, which was cut`));
    else if (over && eff.get(c.id) !== 0) cut.push(row(over));
    else if (waits) later.push(row(`needs ${waits}`));
    else if (over) later.push(row(over));
    else {
      kept.add(c.id);
      if (mine) {
        toRead += 1;
        lines += n;
      }
    }
  }
  const tooBig = overLimits(cards);
  const byEye = checkedByEye(cards);
  const unmarked = halfRedesigns(cards);
  return {
    kept: cards.filter((c) => kept.has(c.id)).map((c) => c.id),
    later,
    cut,
    tooBig,
    byEye,
    unmarked,
    lines,
    toRead,
    minutes: readingMinutes(lines, budget),
    ok: tooBig.length + byEye.length + unmarked.length === 0,
  };
}

const numOf = (id) => {
  const m = /^T-?0*(\d+)$/i.exec(id.trim());
  return m ? Number(m[1]) : null;
};

const LOOK = "look";
const PICK_A_LOOK = 'say which look in words: "go except look: <1, 2, 3 or a mix>"';

/**
 * Reads the one-approval reply: `go`, or `go except T-3; T-5: <answer>`. Each item
 * after `except` is a card to hold back, or `<id>: <answer>` to answer that card's
 * question and approve it. Ids match by number (T-3 is T-0003). `look: <answer>` picks
 * the look, and approving any card in `needLook` without it is refused. Returns
 * `{ ok, approved, excluded, answers }` or `{ ok: false, error }`.
 */
export function parseApproval(text, cardIds, needLook = []) {
  const bad = (error) => ({ ok: false, error });
  const m = /^\s*go\b\s*(?:except\b(.*))?$/is.exec(text ?? "");
  if (!m) return bad('say "go", or "go except T-3; T-5: <answer>"');
  const byNum = new Map(cardIds.map((id) => [numOf(id), id]));
  const excluded = [];
  const answers = {};
  const rest = (m[1] ?? "").trim();
  if (/\bexcept\b/i.test(text) && rest === "")
    return bad('"except" needs at least one item');
  for (const raw of rest === "" ? [] : rest.split(";")) {
    const item = raw.trim();
    if (item === "") continue;
    const colon = item.indexOf(":");
    const idText = (colon === -1 ? item : item.slice(0, colon)).trim();
    const id = /^look$/i.test(idText) ? LOOK : byNum.get(numOf(idText));
    if (!id) return bad(`"${idText}" is not a card in this plan`);
    if (id === LOOK && colon === -1) return bad(PICK_A_LOOK);
    if (colon === -1) excluded.push(id);
    else {
      const answer = item.slice(colon + 1).trim();
      if (answer === "") return bad(`${id} has an empty answer`);
      answers[id] = answer;
    }
  }
  const dup = excluded.find((id) => id in answers);
  if (dup) return bad(`${dup} is both held back and answered`);
  const held = new Set(excluded);
  if (!answers[LOOK] && needLook.some((id) => !held.has(id))) return bad(PICK_A_LOOK);
  return { ok: true, approved: cardIds.filter((id) => !held.has(id)), excluded, answers };
}

const bullets = (items, empty = "none") =>
  items && items.length > 0 ? items.map((i) => `- ${i}`).join("\n") : `- ${empty}`;

const isScreen = (card) => Boolean(card.ui || card.redesign);

/** The runner looks for this line, and sends back a card that has it and only changes colours. */
const REDESIGN =
  "Redesign: a new composition, not new colours. Layout, type, spacing and shape change; content and behaviour stay.";

const constraintsOf = (card) => [
  ...(card.redesign ? [REDESIGN] : []),
  ...(card.constraints?.length ? card.constraints : card.redesign ? ["No new dependencies."] : []),
];

/** The card's skills, with DESIGN.md first on a UI card: preflight refuses it while that has no look. */
function skillsOf(card) {
  const skills = card.skills ?? [];
  if (!isScreen(card) || skills.some((s) => s.includes("DESIGN.md"))) return skills;
  return ["`DESIGN.md`: the look to build to", ...skills];
}

/** One card in format v2 (packages/card), status `draft` until it is approved. */
export function renderCard(card, { date, tier, status = "draft", source = "plan" } = {}) {
  const t = tier ?? riskTier(card.files ?? [], {}).tier;
  const crit = (card.criteria ?? [])
    .map((c, i) => `- [ ] A${i + 1}: ${c.text} · check: ${c.check}`)
    .join("\n");
  const files = (card.files ?? []).map((f) => `- \`${f}\``).join("\n");
  const questions = (card.questions ?? [])
    .map((q) => `- [ ] ${q.text} — Recommended: ${q.recommended ?? "none"}.`)
    .join("\n");
  const needs = card.dependsOn ?? [];
  const depends = needs.length > 0 ? `\ndepends_on: [${needs.join(", ")}]` : "";
  return `---
format: 2
id: ${card.id}
status: ${status}
risk: ${t}
branch: card/${card.id}
held_by: nobody
created: ${date}
source: ${source}${depends}
---
# ${card.id} · ${card.title}

## Why

${card.why}

## Assumptions

${bullets(card.assumptions)}

## Acceptance criteria

${crit}

## Files in scope

${files}

## Out of scope

${bullets(card.outOfScope)}

## Constraints

${bullets(constraintsOf(card), "No new dependencies.")}

## Skills

${bullets(skillsOf(card))}

## Stop and ask

${bullets(card.stopAndAsk, "A file outside the list above is needed.")}

## Next step

Start at A1.

## Decisions

- none

## Questions for me

${questions || "- none"}

## Parked

- none

## Done

- [ ] Every criterion ticked, with the command run and its result pasted below
- [ ] Tests, lint and typecheck run; output below
- [ ] No edits outside "Files in scope"
- [ ] Anything not run is marked UNTESTED, never "verified"

### Evidence
`;
}

const lead = (n) => (n === null || n === undefined ? "no limit" : n);

function questionLines(qs) {
  if (qs.length === 0) return ["None.", ""];
  const rows = qs.map(
    (q) => `- ${q.card ? `${q.card}: ` : ""}${q.text} Recommended: ${q.recommended ?? "none"}.`,
  );
  return [...rows, ""];
}

function reasonLines(list) {
  if (list.length === 0) return ["Nothing.", ""];
  const rows = list.map(
    (c) => `- ${c.id} (${c.priority ?? "should"}, ${c.lines} lines): ${c.reason}.`,
  );
  return [...rows, ""];
}

function cardLines(kept, tiers) {
  const out = [
    "| Card | Priority | Risk | Depends on | Files | Lines |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const c of kept) {
    const deps = (c.dependsOn ?? []).join(", ") || "none";
    out.push(
      `| ${c.id} · ${c.title} | ${c.priority ?? "should"} | ${tiers.get(c.id).tier} | ${deps} | ${(c.files ?? []).length} | ${c.lines ?? "?"} |`,
    );
  }
  out.push("");
  for (const c of kept) {
    const hits = tiers.get(c.id).hits.map((h) => `${h.file}: ${h.group}`);
    out.push(`### ${c.id} · ${c.title}`, "");
    if (hits.length > 0) out.push(`Risk: needs-you (${hits.join("; ")}).`, "");
    if (c.redesign) out.push("A new design, not new colours: the run sends a recolor back.", "");
    out.push(`Skills: ${skillsOf(c).map((s) => s.split(":")[0]).join(", ") || "none"}`, "");
    out.push("Assumptions", "", bullets(c.assumptions), "");
  }
  return out;
}

/** The plan page: summary against the budget, questions first, then each card. */
export function renderPlan(plan) {
  const budget = plan.budget ?? {};
  const size = sizeCheck(plan.cards, budget, readByMe(plan));
  const cardById = new Map(plan.cards.map((c) => [c.id, c]));
  const kept = [...size.kept, ...size.later.map((c) => c.id)].map((id) => cardById.get(id));
  const tiers = new Map(
    plan.cards.map((c) => [c.id, riskTier(c.files ?? [], plan.riskPaths)]),
  );
  const mins = size.minutes === null ? "" : ` · about ${size.minutes} of ${budget.minutes} min`;
  const refused = new Set(kept.filter(refusedByRun(plan)).map((c) => c.id));
  // The run also holds a card that needs a refused one.
  for (let n = -1; n !== refused.size; ) {
    n = refused.size;
    for (const c of kept) if ((c.dependsOn ?? []).some((d) => refused.has(d))) refused.add(c.id);
  }
  const risky = kept.filter(
    (c) => !refused.has(c.id) && tiers.get(c.id).tier === "needs-you",
  );
  const alone = size.kept.filter((id) => !refused.has(id) && !readByMe(plan)(cardById.get(id)));
  return [
    `# Plan · ${plan.date}`,
    "",
    `${kept.length} card(s); ${alone.length} merge by themselves.`,
    "",
    `For you to read: ${size.lines} of ${lead(budget.lines)} lines · ${size.toRead} of ${lead(budget.cards)} cards${mins}.`,
    "",
    ...(risky.length > 0
      ? [`You merge these (risk path): ${risky.map((c) => c.id).join(", ")}.`, ""]
      : []),
    ...(refused.size > 0
      ? [
          `The run won't build these (they change what steers the agents, or need a card that does). Build them with me in a session: ${[...refused].join(", ")}.`,
          "",
        ]
      : []),
    "## Questions before starting",
    "",
    ...questionLines(plan.questions ?? []),
    ...(size.later.length > 0
      ? ["## Started by the next run, once you have read this one's", "", ...reasonLines(size.later)]
      : []),
    "## Cut to fit",
    "",
    ...reasonLines(size.cut),
    ...size.tooBig.flatMap((c) => [`Too big, split: ${c.id} (${c.why}).`, ""]),
    ...size.byEye.flatMap((c) => [`Not a check a run can make, on ${c.id}: ${c.text}`, ""]),
    "## Cards",
    "",
    ...cardLines(kept, tiers),
    (plan.questions ?? []).some((q) => q.card === LOOK)
      ? "Approve with `go except look: <1, 2, 3 or a mix>`. Add `; T-3` to hold a card back, or `; T-5: <answer>`."
      : "Approve with `go`, or `go except T-3; T-5: <answer>`.",
    "",
  ].join("\n");
}

/**
 * What the floorplan plugin has drawn in `repo/floorplan/`:
 * - `none`: no map and no blueprint;
 * - `blueprint`: only `plan.json`, floorplan's draft of the parts from a product doc;
 * - `fresh`: a map (`architecture.json`, else `index.html`) with no commit after it;
 * - `stale`: a map with `commitsSince` commits after it (null when git can't say).
 * The map's time is its file's mtime: floorplan ignores its folder in git.
 */
export function mapStatus(repo) {
  const dir = join(repo, "floorplan");
  const mapFile = ["architecture.json", "index.html"]
    .map((f) => join(dir, f))
    .find((f) => existsSync(f));
  if (!mapFile) {
    const state = existsSync(join(dir, "plan.json")) ? "blueprint" : "none";
    return { state, drawnAt: null, commitsSince: null };
  }
  const drawn = statSync(mapFile).mtime;
  let commitsSince = null;
  try {
    const out = execFileSync(
      "git",
      ["rev-list", "--count", `--since=@${Math.floor(drawn.getTime() / 1000)}`, "HEAD"],
      { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    commitsSince = Number(out.trim());
  } catch {
    commitsSince = null;
  }
  return {
    state: commitsSince === 0 ? "fresh" : "stale",
    drawnAt: drawn.toISOString(),
    commitsSince,
  };
}

/**
 * Whether a DESIGN.md says anything: a line that isn't a heading, the `Status:` line, a
 * comment, a `<placeholder>` or a label with nothing after it. The runner's preflight has
 * the same rule (packages/runner/src/preflight/checks.ts, `designFilled`).
 */
export function designFilled(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/`[^`\n]*`/g, "code")
    .split(/\r?\n/)
    .filter((l) => !/^\s*#|^Status:|<[^<>]+>/.test(l))
    .some((l) => /[a-z0-9]/i.test(l.replace(/^[^:]*:\W*$/, "")));
}

/** Whether the repo's DESIGN.md gives a look to build to: `ready`, `unfilled` or `missing`. */
export function lookState(repo) {
  const file = join(repo, "DESIGN.md");
  if (!existsSync(file)) return "missing";
  return designFilled(readFileSync(file, "utf8")) ? "ready" : "unfilled";
}

/** The plan's UI cards when a look is still to be picked. The ones cut to fit need none. */
function cardsNeedingLook(plan) {
  const asked = (plan.questions ?? []).some((q) => q.card === LOOK);
  const ready = !asked && lookState(".") === "ready";
  const cut = new Set(sizeCheck(plan.cards, plan.budget, readByMe(plan)).cut.map((c) => c.id));
  const needs = (c) => (ready ? c.redesign : isScreen(c));
  return plan.cards.filter((c) => needs(c) && !cut.has(c.id)).map((c) => c.id);
}

function main(argv) {
  const [cmd, file, reply] = argv;
  if (cmd === "map") {
    console.log(JSON.stringify(mapStatus(resolve(file ?? ".")), null, 2));
    return 0;
  }
  if (cmd === "look") {
    console.log(lookState(resolve(file ?? ".")));
    return 0;
  }
  if (!["size", "tier", "render", "approve"].includes(cmd) || !file) {
    console.error('usage: node plan.mjs size|tier|render <plan.json> | approve <plan.json> "<reply>" | map|look [<repo dir>]');
    return 2;
  }
  const plan = JSON.parse(readFileSync(resolve(file), "utf8"));
  if (cmd === "size") {
    const r = sizeCheck(plan.cards, plan.budget, readByMe(plan));
    console.log(JSON.stringify(r, null, 2));
    return r.ok ? 0 : 1;
  }
  if (cmd === "tier") {
    const r = Object.fromEntries(
      plan.cards.map((c) => [c.id, riskTier(c.files ?? [], plan.riskPaths)]),
    );
    console.log(JSON.stringify(r, null, 2));
    return 0;
  }
  if (cmd === "render") {
    console.log(renderPlan(plan));
    return 0;
  }
  const r = parseApproval(reply, plan.cards.map((c) => c.id), cardsNeedingLook(plan));
  console.log(JSON.stringify(r, null, 2));
  return r.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
