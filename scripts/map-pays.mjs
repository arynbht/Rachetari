// Does the floorplan map pay? (refit plan, work package 2.4)
//
// Reads metrics/refit.ndjson, keeps the last line per work package (by
// `recorded`), groups the packages by size band and by `map` (yes|no), and
// prints, per group: how many, median files and lines, median tokens, median
// cost and median minutes (end - start).
//
//   node scripts/map-pays.mjs [--file <path>] [--json]
//
// How to read it: compare `map: yes` against `map: no` only within one size
// band. A band gives a verdict only when both sides have at least MIN_PER_SIDE
// packages with the measure; otherwise it says what is missing. Tokens come
// from `agents.*.usage` (`claude -p --output-format json`); lines from `/cost`
// have no usage, so for them only cost and minutes can be compared.
// SCOPE.md adds the map as standing context only when map sessions use fewer
// tokens than sessions without it.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MIN_PER_SIDE = 3;
/** Size bands by `lines` (added plus deleted): upper bounds, exclusive. */
const BANDS = [
  { name: "small (<300 lines)", max: 300 },
  { name: "medium (300-999)", max: 1000 },
  { name: "large (1000+)", max: Infinity },
];
const MEASURES = ["tokens", "cost_usd", "minutes"];

const { values } = parseArgs({
  options: {
    file: { type: "string", default: join(ROOT, "metrics", "refit.ndjson") },
    json: { type: "boolean", default: false },
  },
});

/** The last line per id, by `recorded`. */
function latest(text) {
  const byId = new Map();
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(raw);
    } catch {
      console.error(`${values.file}:${i + 1}: not JSON`);
      process.exit(1);
    }
    if (rec.kind !== "refit") continue;
    const prev = byId.get(rec.id);
    if (!prev || String(rec.recorded) >= String(prev.recorded)) {
      byId.set(rec.id, rec);
    }
  }
  return [...byId.values()];
}

/** Total tokens over all agents, or null when no agent has usage. */
function tokens(rec) {
  let total = null;
  for (const agent of Object.values(rec.agents ?? {})) {
    const u = agent?.usage;
    if (!u) continue;
    total =
      (total ?? 0) +
      (u.input_tokens ?? 0) +
      (u.output_tokens ?? 0) +
      (u.cache_creation_input_tokens ?? 0) +
      (u.cache_read_input_tokens ?? 0);
  }
  return total;
}

function minutes(rec) {
  const ms = Date.parse(rec.end) - Date.parse(rec.start);
  return Number.isFinite(ms) ? Math.round(ms / 60000) : null;
}

function median(nums) {
  const xs = nums.filter((x) => typeof x === "number").sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

function band(rec) {
  if (typeof rec.lines !== "number") return "unknown size";
  return BANDS.find((b) => rec.lines < b.max).name;
}

const rows = latest(readFileSync(values.file, "utf8")).map((rec) => ({
  id: rec.id,
  map: rec.map === "yes" || rec.map === "no" ? rec.map : "unset",
  band: band(rec),
  files: rec.files,
  lines: rec.lines,
  tokens: tokens(rec),
  cost_usd: rec.cost_usd,
  minutes: minutes(rec),
}));

const bandNames = [...BANDS.map((b) => b.name), "unknown size"];
const groups = [];
const verdicts = [];
for (const name of bandNames) {
  const inBand = rows.filter((r) => r.band === name);
  if (!inBand.length) continue;
  const side = {};
  for (const map of ["yes", "no", "unset"]) {
    const g = inBand.filter((r) => r.map === map);
    if (!g.length && map === "unset") continue;
    side[map] = g;
    groups.push({
      band: name,
      map,
      n: g.length,
      ids: g.map((r) => r.id),
      files: median(g.map((r) => r.files)),
      lines: median(g.map((r) => r.lines)),
      tokens: median(g.map((r) => r.tokens)),
      cost_usd: median(g.map((r) => r.cost_usd)),
      minutes: median(g.map((r) => r.minutes)),
      with: Object.fromEntries(
        MEASURES.map((m) => [m, g.filter((r) => r[m] != null).length]),
      ),
    });
  }
  if (name === "unknown size") continue; // no size, nothing to compare
  for (const m of MEASURES) {
    const have = (s) => side[s].filter((r) => r[m] != null);
    const yes = have("yes");
    const no = have("no");
    if (yes.length < MIN_PER_SIDE || no.length < MIN_PER_SIDE) {
      verdicts.push({
        band: name,
        measure: m,
        verdict: "none",
        need: {
          yes: Math.max(0, MIN_PER_SIDE - yes.length),
          no: Math.max(0, MIN_PER_SIDE - no.length),
        },
      });
      continue;
    }
    const y = median(yes.map((r) => r[m]));
    const n = median(no.map((r) => r[m]));
    verdicts.push({
      band: name,
      measure: m,
      verdict: y < n ? "map lower" : y > n ? "map higher" : "same",
      yes: y,
      no: n,
    });
  }
}

if (values.json) {
  console.log(JSON.stringify({ min_per_side: MIN_PER_SIDE, groups, verdicts }));
  process.exit(0);
}

const fmt = (x) =>
  x == null ? "-" : Number.isInteger(x) ? String(x) : x.toFixed(2);
const table = [
  ["band", "map", "n", "files", "lines", "tokens", "cost $", "minutes", "ids"],
  ...groups.map((g) => [
    g.band,
    g.map,
    String(g.n),
    fmt(g.files),
    fmt(g.lines),
    `${fmt(g.tokens)} (${g.with.tokens})`,
    `${fmt(g.cost_usd)} (${g.with.cost_usd})`,
    `${fmt(g.minutes)} (${g.with.minutes})`,
    g.ids.join(" ") || "-",
  ]),
];
const widths = table[0].map((_, c) =>
  Math.max(...table.map((r) => r[c].length)),
);
const line = (r) => r.map((cell, c) => cell.padEnd(widths[c])).join("  ");
console.log(`${values.file}: ${rows.length} work packages (last line per id)`);
console.log("Medians; (n) is how many lines in the group have that measure.\n");
console.log(line(table[0]));
console.log(line(widths.map((w) => "-".repeat(w))));
for (const r of table.slice(1)) console.log(line(r));
console.log(
  `\nVerdict per band (needs ${MIN_PER_SIDE}+ yes and ${MIN_PER_SIDE}+ no with the measure):`,
);
for (const v of verdicts) {
  console.log(
    v.verdict === "none"
      ? `  ${v.band}, ${v.measure}: no verdict; need ${v.need.yes} more map:yes and ${v.need.no} more map:no`
      : `  ${v.band}, ${v.measure}: ${v.verdict} (yes ${fmt(v.yes)}, no ${fmt(v.no)})`,
  );
}
