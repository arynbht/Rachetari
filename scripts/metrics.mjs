// Appends one metrics record (one JSON line) to metrics/cards.ndjson or
// metrics/refit.ndjson. The record format is in metrics/README.md.
//
//   node scripts/metrics.mjs card  <id> [options]   -> metrics/cards.ndjson
//   node scripts/metrics.mjs refit <wp> [options]   -> metrics/refit.ndjson
//
//     --pr <n>             fill start, end, files, lines and reviewable lines
//                          from the PR through the gh CLI (flags below win)
//     --repo <owner/repo>  the PR's repo (default: gh's current repo)
//     --start <iso>        when work began (default with --pr: first commit)
//     --end <iso>          when it ended (default with --pr: merged at, else now)
//     --mine <minutes>     the owner's own minutes on it
//     --agent <name>=<x>   cost per agent, repeatable; <x> is a dollar amount
//                          (from /cost) or the path of the JSON that
//                          `claude -p --output-format json` printed
//     --cost <usd>         total cost (default: the agents' sum)
//     --files <n>  --lines <n>  --reviewable <n>  --ci-minutes <n>
//     --check <text>       a check that was run, repeatable
//     --fix-rounds <n>  --verdict <text>   (cards)
//     --map yes|no         used the floorplan query (refit lines need it)
//     --dry-run            print the line, append nothing
//     --out <path>         append here instead (for trying it out)
//
// Run it after the merge, or (refit work packages) as the last commit of the
// PR. Lines are only ever appended; .gitattributes merges these files by union.
import { execFile } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILES = {
  card: join(ROOT, "metrics", "cards.ndjson"),
  refit: join(ROOT, "metrics", "refit.ndjson"),
};
const USAGE = `usage: node scripts/metrics.mjs card|refit <id> [--pr <n>] [--repo <owner/repo>]
  [--start <iso>] [--end <iso>] [--mine <min>] [--agent <name>=<usd|file.json>]...
  [--cost <usd>] [--files <n>] [--lines <n>] [--reviewable <n>] [--ci-minutes <n>]
  [--check <text>]... [--fix-rounds <n>] [--verdict <text>] [--map yes|no]
  [--dry-run] [--out <path>]`;

const exec = promisify(execFile);

/**
 * Not reviewable: lockfiles, JSON and NDJSON, Markdown, seeds and cards, as
 * counted for docs/refit-plan.md section 2's review-load baseline.
 */
function isReviewable(path) {
  const p = path.replace(/\\/g, "/").toLowerCase();
  const name = p.slice(p.lastIndexOf("/") + 1);
  if (/(^|-)lock\.(json|ya?ml)$|\.lock$|^pnpm-lock\.yaml$/.test(name)) {
    return false;
  }
  if (/\.(json|ndjson|jsonc|md|mdx)$/.test(name)) return false;
  if (/(^|\/)(seeds?|cards)\//.test(p) || /^seeds?\./.test(name)) return false;
  return true;
}

/** Facts about one PR from gh: times, files and line counts. */
async function fromPr(pr, repo) {
  const fields = "createdAt,mergedAt,commits,files,additions,deletions";
  const args = ["pr", "view", pr, "--json", fields];
  if (repo) args.push("--repo", repo);
  const { stdout } = await exec("gh", args, {
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000,
    windowsHide: true,
  });
  const view = JSON.parse(stdout);
  const firstCommit = view.commits
    .map((c) => c.authoredDate)
    .filter(Boolean)
    .sort()[0];
  const touched = view.files.map((f) => ({
    path: f.path,
    lines: f.additions + f.deletions,
  }));
  return {
    pr: Number(pr),
    start: iso(firstCommit ?? view.createdAt, "the PR's start"),
    end: iso(view.mergedAt ?? new Date().toISOString(), "the PR's end"),
    files: touched.length,
    lines: view.additions + view.deletions,
    reviewable_lines: touched
      .filter((f) => isReviewable(f.path))
      .reduce((sum, f) => sum + f.lines, 0),
  };
}

/** `name=1.23` or `name=result.json` from `claude -p --output-format json`. */
function readAgent(spec) {
  const at = spec.indexOf("=");
  const name = spec.slice(0, at).trim();
  const value = spec.slice(at + 1).trim();
  if (at < 1 || !value) throw new Error(`--agent wants <name>=<x>: ${spec}`);
  if (/^\d+(\.\d+)?$/.test(value)) {
    return [name, { cost_usd: Number(value), usage: null }];
  }
  const result = JSON.parse(readFileSync(value, "utf8"));
  const cost = result.total_cost_usd;
  if (typeof cost !== "number") {
    throw new Error(`${value} has no total_cost_usd`);
  }
  return [name, { cost_usd: cost, usage: result.usage ?? null }];
}

function number(text, flag) {
  if (text === undefined) return undefined;
  const n = Number(text);
  if (text.trim() === "" || !Number.isFinite(n) || n < 0) {
    throw new Error(`${flag} wants a number of 0 or more: ${text}`);
  }
  return n;
}

function iso(text, flag) {
  if (text === undefined) return undefined;
  const time = new Date(text);
  if (Number.isNaN(time.getTime())) {
    throw new Error(`${flag} wants an ISO time: ${text}`);
  }
  return time.toISOString();
}

const round = (usd) => Math.round(usd * 10_000) / 10_000;

/** A flag's value, parsed; else the PR's; else null. */
function field(values, flag, parse, fromPr) {
  return parse(values[flag], `--${flag}`) ?? fromPr ?? null;
}

/** Total cost: --cost, else the agents' sum, else null. */
function totalCost(values, agents) {
  const given = number(values.cost, "--cost");
  if (given !== undefined) return given;
  const costs = Object.values(agents).map((a) => a.cost_usd);
  return costs.length ? round(costs.reduce((s, c) => s + c, 0)) : null;
}

/** The fields only one kind of record has. */
function kindFields(kind, values) {
  if (kind === "card") {
    return {
      fix_rounds: field(values, "fix-rounds", number),
      verdict: values.verdict ?? null,
    };
  }
  if (values.map !== "yes" && values.map !== "no") {
    throw new Error("refit lines need --map yes|no");
  }
  return { map: values.map };
}

/** The record, from the parsed flags and (with --pr) the PR's facts. */
function buildRecord(kind, id, values, pr = {}) {
  const agents = Object.fromEntries((values.agent ?? []).map(readAgent));
  const record = {
    v: 1,
    kind,
    id,
    pr: pr.pr ?? null,
    start: field(values, "start", iso, pr.start),
    end: field(values, "end", iso, pr.end),
    mine: field(values, "mine", number),
    cost_usd: totalCost(values, agents),
    agents,
    files: field(values, "files", number, pr.files),
    lines: field(values, "lines", number, pr.lines),
    reviewable_lines: field(values, "reviewable", number, pr.reviewable_lines),
    ci_minutes: field(values, "ci-minutes", number),
    checks: values.check ?? [],
    ...kindFields(kind, values),
  };
  if (!record.start || !record.end) {
    throw new Error("give --start and --end, or --pr <n>");
  }
  if (record.end < record.start) throw new Error("--end is before --start");
  record.recorded = new Date().toISOString();
  return record;
}

function readArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      pr: { type: "string" },
      repo: { type: "string" },
      start: { type: "string" },
      end: { type: "string" },
      mine: { type: "string" },
      agent: { type: "string", multiple: true },
      cost: { type: "string" },
      files: { type: "string" },
      lines: { type: "string" },
      reviewable: { type: "string" },
      "ci-minutes": { type: "string" },
      check: { type: "string", multiple: true },
      "fix-rounds": { type: "string" },
      verdict: { type: "string" },
      map: { type: "string" },
      "dry-run": { type: "boolean" },
      out: { type: "string" },
    },
  });
  const [kind, id] = positionals;
  if (positionals.length !== 2 || !(kind in FILES) || !id.trim()) {
    throw new Error(USAGE);
  }
  if (values.pr !== undefined && !/^\d+$/.test(values.pr)) {
    throw new Error(`--pr wants a PR number: ${values.pr}`);
  }
  return { kind, id: id.trim(), values };
}

async function main() {
  const { kind, id, values } = readArgs(process.argv.slice(2));
  const pr = values.pr ? await fromPr(values.pr, values.repo) : {};
  const line = JSON.stringify(buildRecord(kind, id, values, pr));
  if (values["dry-run"]) {
    console.log(line);
    return;
  }
  const file = values.out ?? FILES[kind];
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${line}\n`);
  console.log(`appended to ${file}:\n${line}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
