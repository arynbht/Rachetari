// One week's table against the targets in docs/refit-plan.md section 2
// (refit work package 2.2). Reads only: metrics/*.ndjson (format in
// metrics/README.md), git, and optionally Claude Code transcripts and CI.
//
//   node scripts/report-week.mjs [options]
//     --week YYYY-MM-DD    any day of the week to report, Monday to Monday UTC
//                          (default: this week)
//     --ref <ref>          branch whose log counts Fixes-card trailers and
//                          whose merged branches count as stale
//                          (default: origin/develop)
//     --ci <owner/repo>    add that repo's Actions minutes for the month to
//                          date, through scripts/ci-minutes.mjs (gh, slow)
//     --no-usage           skip average context (scripts/usage-since.mjs
//                          reads this machine's transcripts)
//     --metrics <dir>      read the records from here (default: metrics/)
//     --json               print the rows as JSON instead of the table
//
// A record belongs to the week its `end` falls in; for a corrected record the
// line with the latest `recorded` wins. Missing values show as "—": the report
// never fills in a guess. Rows whose measure has no field yet say so.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DAY = 24 * 60 * 60 * 1000;
const USAGE = `usage: node scripts/report-week.mjs [--week YYYY-MM-DD] [--ref <ref>]
  [--ci <owner/repo>] [--no-usage] [--metrics <dir>] [--json]`;

const exec = promisify(execFile);

async function run(command, args) {
  const { stdout } = await exec(command, args, {
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
    timeout: 600_000,
    windowsHide: true,
  });
  return stdout;
}

/** Monday 00:00 UTC of the week holding `day`, and the Monday after. */
function weekOf(day) {
  const d = new Date(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(d.getTime())) {
    throw new Error(`--week wants a day, YYYY-MM-DD: ${day}`);
  }
  const start = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY);
  return { start, end: new Date(start.getTime() + 7 * DAY) };
}

/**
 * The records of one file, the last line per id by `recorded`. Unreadable
 * lines are counted, not fatal: the files are hand-mergeable.
 */
function readRecords(file, kind, warnings) {
  if (!existsSync(file)) {
    warnings.push(`${file} is missing: read as empty`);
    return [];
  }
  const byId = new Map();
  let bad = 0;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      bad += 1;
      continue;
    }
    if (record?.kind !== kind || typeof record.id !== "string") {
      bad += 1;
      continue;
    }
    const prev = byId.get(record.id);
    if (!prev || String(record.recorded) >= String(prev.recorded)) {
      byId.set(record.id, record);
    }
  }
  if (bad) warnings.push(`${file}: ${bad} unreadable line(s) skipped`);
  return [...byId.values()];
}

function inWeek(record, week) {
  const end = Date.parse(record.end);
  return end >= week.start.getTime() && end < week.end.getTime();
}

const numbers = (records, field) =>
  records.map((r) => r[field]).filter((n) => typeof n === "number");
const sum = (ns) => ns.reduce((s, n) => s + n, 0);
const avg = (ns) => (ns.length ? sum(ns) / ns.length : null);

/** Average of a field over the records that have it, with the coverage. */
function averageOf(records, field, show) {
  const ns = numbers(records, field);
  const value = avg(ns);
  return {
    value,
    text: value === null ? "—" : show(value),
    note: records.length
      ? `${ns.length} of ${records.length} cards recorded`
      : "no cards this week",
  };
}

function judge(value, limit) {
  if (value === null || value === undefined) return "—";
  return value <= limit ? "met" : "missed";
}

/** Fixes-card trailers on the ref's commits in the week. */
async function postMergeDefects(ref, week) {
  try {
    const out = await run("git", [
      "log",
      ref,
      `--since=${week.start.toISOString()}`,
      `--until=${week.end.toISOString()}`,
      "--format=%(trailers:key=Fixes-card,valueonly)",
    ]);
    return out.split(/\r?\n/).filter((l) => l.trim()).length;
  } catch {
    return null;
  }
}

/** Remote branches merged into the ref whose tip is older than a day, now. */
async function staleBranches(ref) {
  const remote = ref.includes("/") ? ref.slice(0, ref.indexOf("/")) : "origin";
  const keep = new Set(["HEAD", "develop", "main", "staging"]);
  try {
    const out = await run("git", [
      "for-each-ref",
      `refs/remotes/${remote}`,
      `--merged=${ref}`,
      "--format=%(refname:lstrip=3) %(committerdate:unix)",
    ]);
    const old = Date.now() / 1000 - DAY / 1000;
    return out
      .split(/\r?\n/)
      .map((l) => l.trim().split(" "))
      .filter(([name, at]) => name && !keep.has(name) && Number(at) < old)
      .length;
  } catch {
    return null;
  }
}

/**
 * Average context per request this week, from usage-since.mjs. It has no end
 * time, so only the current week is read.
 */
async function averageContext(week, skip) {
  if (skip) return { value: null, note: "skipped (--no-usage)" };
  if (week.end.getTime() <= Date.now()) {
    return {
      value: null,
      note: "past week: usage-since.mjs has no end time",
    };
  }
  const out = await run(process.execPath, [
    join(ROOT, "scripts", "usage-since.mjs"),
    "--json",
    "--since",
    week.start.toISOString(),
  ]);
  const { total } = JSON.parse(out);
  const context =
    total.input_tokens +
    total.cache_creation_input_tokens +
    total.cache_read_input_tokens;
  return {
    value: total.messages ? context / total.messages : null,
    note: `${total.messages} requests in Rachetari transcripts on this machine`,
  };
}

/** Actions minutes for the month to date of the week's last day. */
async function actionsSpend(repo, week) {
  if (!repo) return { value: null, text: "—", note: "not read (give --ci)" };
  const last = new Date(Math.min(week.end.getTime() - DAY, Date.now()));
  const until = last.toISOString().slice(0, 10);
  const out = await run(process.execPath, [
    join(ROOT, "scripts", "ci-minutes.mjs"),
    repo,
    "--since",
    `${until.slice(0, 7)}-01`,
    "--until",
    until,
  ]);
  const line = out
    .split(/\r?\n/)
    .find((l) => l.startsWith(until.slice(0, 7)) && l.includes("% of $"));
  if (!line) {
    return { value: 0, text: "0%", note: `${repo}: no runs this month` };
  }
  const percent = Number(/= (\d+)% of/.exec(line)[1]);
  const billed = out.includes("public repo: not billed")
    ? "public, not billed, as if private"
    : "billed";
  return {
    value: percent,
    text: `${percent}%`,
    note: `${repo} (${billed}): ${line.replace(/\s+/g, " ").trim()}`,
  };
}

const usd = (n) => `$${n.toFixed(2)}`;
const k = (n) => `${(n / 1000).toFixed(0)}K`;
const NO_FIELD = { text: "—", status: "—" };

/** The rows of section 2's table, in its order, with this week's values. */
function rows(cards, refits, extra) {
  const mine = averageOf(cards, "mine", (m) => `${m.toFixed(0)} min`);
  const cost = averageOf(cards, "cost_usd", usd);
  const ci = averageOf(cards, "ci_minutes", (m) => `${m.toFixed(1)} min`);
  const verdicts = cards.filter((c) => typeof c.verdict === "string");
  const blocks = verdicts.filter((c) => c.verdict === "block").length;
  const cardLines = sum(numbers(cards, "reviewable_lines"));
  const refitLines = sum(numbers(refits, "reviewable_lines"));
  const defects = extra.defects === null ? "—" : extra.defects;
  return [
    {
      measure: "Your attention per card",
      target: "≤ 10 min",
      text: mine.text,
      status: judge(mine.value, 10),
      note: mine.note,
    },
    {
      measure: "Review load",
      target: "≤ 45 min of review a day",
      text: `${cardLines + refitLines} reviewable lines`,
      status: "—",
      note: `cards ${cardLines}, refit ${refitLines}; review minutes not recorded`,
    },
    {
      measure: "Cost per merged card",
      target: "≤ $3",
      text: cost.text,
      status: judge(cost.value, 3),
      note: cost.note,
    },
    {
      measure: "Average context per request",
      target: "≤ 60K",
      text: extra.context.value === null ? "—" : k(extra.context.value),
      status: judge(extra.context.value, 60_000),
      note: extra.context.note,
    },
    {
      measure: "Fresh reviewer blocks",
      target: "Tracked; post-merge defects trend down",
      text: `${blocks} blocks of ${verdicts.length} verdicts; ${defects} post-merge defects`,
      status: "—",
      note: "defects: Fixes-card trailers this week",
    },
    {
      measure: "Integration breaks",
      target: "None reach develop",
      ...NO_FIELD,
      note: "no field in the record",
    },
    {
      measure: "Open questions inside merged cards",
      target: "0",
      ...NO_FIELD,
      note: "no field in the record",
    },
    {
      measure: "CI billed minutes per card PR",
      target: "≤ 5 Linux minutes",
      text: ci.text,
      status: judge(ci.value, 5),
      note: `${ci.note}; all OSes (the record has no split)`,
    },
    {
      measure: "Pilot e2e",
      target: "No timeouts; ≤ 10 min",
      ...NO_FIELD,
      note: "not recorded",
    },
    {
      measure: "Actions spend",
      target: "≤ 60% of the allowance per month",
      text: extra.actions.text,
      status: judge(extra.actions.value, 60),
      note: extra.actions.note,
    },
    {
      measure: "Local test suite (Windows)",
      target: "Green 3 runs in a row; ≤ 6 min",
      ...NO_FIELD,
      note: "not recorded",
    },
    {
      measure: "Shell freshness",
      target: "Every runner step on screen within 2 s",
      ...NO_FIELD,
      note: "not recorded",
    },
    {
      measure: "Stale branches",
      target: "No merged branch older than a day",
      text: extra.stale === null ? "—" : String(extra.stale),
      status: extra.stale === null ? "—" : extra.stale === 0 ? "met" : "missed",
      note: `now, merged into ${extra.ref} (remote refs as of the last fetch)`,
    },
    {
      measure: "Tool vs product work",
      target: "≤ 1 card in 4 on the tool after Phase 8",
      ...NO_FIELD,
      note: "no field in the record",
    },
    {
      measure: "Cards used on the pilot",
      target: "Phase 0.6 records why",
      ...NO_FIELD,
      note: "not recorded",
    },
  ];
}

/** Cards and refit packages that ended this week, for the lines under it. */
function summary(cards, refits, allRefits) {
  const refitList = refits.length
    ? refits
        .map((r) => {
          const cost = typeof r.cost_usd === "number" ? usd(r.cost_usd) : "—";
          return `${r.id} (PR ${r.pr ?? "—"}, map ${r.map ?? "—"}, ${cost})`;
        })
        .join(", ")
    : "none";
  return [
    `Cards merged: ${cards.length}${cards.length ? ` (${cards.map((c) => c.id).join(", ")})` : ""}`,
    `Refit packages: ${refits.length}: ${refitList}`,
    `Gate 2 (3 refit packages with metrics lines): ${allRefits.length} of 3 so far`,
  ];
}

function table(week, list, notes, warnings) {
  const last = new Date(week.end.getTime() - DAY).toISOString().slice(0, 10);
  const cell = (s) => String(s).replace(/\|/g, "\\|");
  const lines = [
    `Week ${week.start.toISOString().slice(0, 10)} to ${last} (UTC)`,
    "",
    "| Measure | Target | This week | Status | Note |",
    "| --- | --- | --- | --- | --- |",
    ...list.map(
      (r) =>
        `| ${[r.measure, r.target, r.text, r.status, r.note].map(cell).join(" | ")} |`,
    ),
    "",
    ...notes,
  ];
  for (const w of warnings) lines.push(`warning: ${w}`);
  return lines.join("\n");
}

function readArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      week: { type: "string" },
      ref: { type: "string", default: "origin/develop" },
      ci: { type: "string" },
      "no-usage": { type: "boolean", default: false },
      metrics: { type: "string", default: join(ROOT, "metrics") },
      json: { type: "boolean", default: false },
    },
  });
  if (positionals.length) throw new Error(USAGE);
  if (values.ci !== undefined && !/^[\w.-]+\/[\w.-]+$/.test(values.ci)) {
    throw new Error(`--ci wants <owner/repo>: ${values.ci}`);
  }
  return values;
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  const week = weekOf(args.week ?? new Date().toISOString().slice(0, 10));
  const warnings = [];
  const allCards = readRecords(
    join(args.metrics, "cards.ndjson"),
    "card",
    warnings,
  );
  const allRefits = readRecords(
    join(args.metrics, "refit.ndjson"),
    "refit",
    warnings,
  );
  const cards = allCards.filter((r) => inWeek(r, week));
  const refits = allRefits.filter((r) => inWeek(r, week));
  const [defects, stale, context, actions] = await Promise.all([
    postMergeDefects(args.ref, week),
    staleBranches(args.ref),
    averageContext(week, args["no-usage"]),
    actionsSpend(args.ci, week),
  ]);
  const list = rows(cards, refits, {
    defects,
    stale,
    context,
    actions,
    ref: args.ref,
  });
  if (args.json) {
    const out = {
      week: { start: week.start.toISOString(), end: week.end.toISOString() },
      rows: list,
      cards: cards.map((c) => c.id),
      refits: refits.map((r) => r.id),
      gate2: allRefits.length,
      warnings,
    };
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  const notes = summary(cards, refits, allRefits);
  console.log(table(week, list, notes, warnings));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
