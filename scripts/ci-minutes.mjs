// GitHub Actions minutes for a repo, from the jobs API: each job's run time
// rounded up to a whole minute, split by OS, per run and per month against an
// allowance. Reads only, through the gh CLI on your own sign-in.
//
//   node scripts/ci-minutes.mjs <owner/repo> [options]
//     --since YYYY-MM-DD   runs created from this day (default: 1st of this month, UTC)
//     --until YYYY-MM-DD   runs created up to this day (default: today)
//     --run <id>           one run, job by job (ignores the dates)
//     --allowance <usd>    monthly allowance in dollars (default 12: a Free org)
//
// Every attempt of a re-run counts, as do cancelled jobs. Skipped jobs and
// self-hosted runners count nothing.
import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";

// Dollars per minute: docs/refit-plan.md section 2.
const RATES = { linux: 0.006, windows: 0.01, macos: 0.062 };
const OSES = Object.keys(RATES);
const OS_LABELS = [
  [/^ubuntu/i, "linux"],
  [/^windows/i, "windows"],
  [/^macos/i, "macos"],
];
const PARALLEL = 8;
// GitHub returns at most this many runs for one filtered listing.
const LISTING_CAP = 1000;

const exec = promisify(execFile);

/** One `gh` call, tried again on a 5xx: GitHub's are often passing. */
async function gh(args, path, tries = 4) {
  try {
    return await exec("gh", args, {
      maxBuffer: 64 * 1024 * 1024,
      timeout: 120_000,
      windowsHide: true,
    });
  } catch (error) {
    const why = error.stderr?.trim() || error.message;
    if (tries > 1 && /HTTP 5\d\d/.test(why)) {
      await sleep(2000);
      return gh(args, path, tries - 1);
    }
    throw new Error(`${why}
  on ${path}`);
  }
}

/** `gh api` over every page; `jq` yields one JSON value per line. */
async function ghLines(path, jq) {
  const args = ["api", "--method", "GET", "--paginate", path, "--jq", jq];
  const { stdout } = await gh(args, path);
  return stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function osOf(labels) {
  if (labels.includes("self-hosted")) return "self-hosted";
  for (const label of labels) {
    const hit = OS_LABELS.find(([pattern]) => pattern.test(label));
    if (hit) return hit[1];
  }
  return "unknown";
}

/** A job's billed minutes; 0 if it never ran, null if it hasn't finished. */
function minutesOf(job) {
  if (job.conclusion === "skipped") return 0;
  // Some finished jobs stay "in_progress" in the API: go by the conclusion.
  if (!job.conclusion) return null;
  // A job cancelled while still queued never got a runner.
  if (!job.runner_id) return 0;
  const ms = Date.parse(job.completed_at) - Date.parse(job.started_at);
  return Math.max(0, Math.ceil(ms / 60_000));
}

const emptyTotals = () => ({
  linux: 0,
  windows: 0,
  macos: 0,
  unknown: 0,
  running: 0,
});

function add(totals, job) {
  const minutes = minutesOf(job);
  const os = osOf(job.labels);
  if (minutes === null) totals.running += 1;
  else if (os !== "self-hosted") totals[os] += minutes;
}

const cost = (totals) =>
  OSES.reduce((sum, os) => sum + totals[os] * RATES[os], 0);

function describe(totals) {
  const parts = OSES.map((os) => `${os} ${totals[os]}`);
  if (totals.unknown) parts.push(`unknown OS ${totals.unknown} (not priced)`);
  if (totals.running) parts.push(`${totals.running} job(s) still running`);
  return `${parts.join("  ")}  $${cost(totals).toFixed(2)}`;
}

async function jobsOf(repo, runId) {
  return ghLines(
    `repos/${repo}/actions/runs/${runId}/jobs?filter=all&per_page=100`,
    ".jobs[]",
  );
}

async function runsBetween(repo, since, until) {
  const runs = await ghLines(
    `repos/${repo}/actions/runs?created=${since}..${until}&per_page=100`,
    ".workflow_runs[] | {id, name, event, head_branch, created_at, conclusion}",
  );
  if (runs.length >= LISTING_CAP) {
    throw new Error(
      `${runs.length} runs: GitHub caps the listing at ${LISTING_CAP}, so totals would be short. Use a narrower --since/--until.`,
    );
  }
  return runs.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

async function withJobs(repo, runs) {
  const out = [];
  for (let i = 0; i < runs.length; i += PARALLEL) {
    const batch = runs.slice(i, i + PARALLEL);
    out.push(
      ...(await Promise.all(
        batch.map(async (run) => ({
          ...run,
          jobs: await jobsOf(repo, run.id),
        })),
      )),
    );
  }
  return out;
}

async function reportRun(repo, runId) {
  const jobs = await jobsOf(repo, runId);
  const totals = emptyTotals();
  for (const job of jobs) {
    add(totals, job);
    const minutes = minutesOf(job) ?? "running";
    console.log(
      `${String(minutes).padStart(7)}  ${osOf(job.labels).padEnd(11)} ${job.name} (${job.conclusion ?? job.status}, attempt ${job.run_attempt})`,
    );
  }
  console.log(`\nrun ${runId}: ${describe(totals)}`);
}

function reportRuns(runs) {
  const months = new Map();
  for (const run of runs) {
    const totals = emptyTotals();
    const month = run.created_at.slice(0, 7);
    if (!months.has(month)) months.set(month, emptyTotals());
    for (const job of run.jobs) {
      add(totals, job);
      add(months.get(month), job);
    }
    console.log(
      `${run.created_at.slice(0, 16)}  ${run.id}  ${run.event.padEnd(12)} ${run.head_branch}  [${run.conclusion ?? "running"}]  ${describe(totals)}`,
    );
  }
  return months;
}

function readArgs() {
  const today = new Date().toISOString().slice(0, 10);
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      since: { type: "string", default: `${today.slice(0, 7)}-01` },
      until: { type: "string", default: today },
      run: { type: "string" },
      allowance: { type: "string", default: "12" },
    },
  });
  const [repo] = positionals;
  const allowance = Number(values.allowance);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const valid =
    positionals.length === 1 &&
    /^[\w.-]+\/[\w.-]+$/.test(repo) &&
    day.test(values.since) &&
    day.test(values.until) &&
    /^\d*$/.test(values.run ?? "") &&
    allowance > 0;
  if (!valid) {
    throw new Error(
      "usage: node scripts/ci-minutes.mjs <owner/repo> [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--run <id>] [--allowance <usd>]",
    );
  }
  return { ...values, repo, allowance };
}

async function main() {
  const { repo, since, until, run, allowance } = readArgs();
  if (run) return reportRun(repo, run);

  const [isPrivate] = await ghLines(`repos/${repo}`, ".private");
  const runs = await withJobs(repo, await runsBetween(repo, since, until));
  console.log(
    `${repo}: ${runs.length} runs created ${since}..${until} (UTC)\n`,
  );
  const months = reportRuns(runs);

  console.log(
    isPrivate
      ? "\nPer month (this repo only; the allowance is shared by the account):"
      : "\nPer month (public repo: not billed; figures are what it would cost if private):",
  );
  for (const [month, totals] of months) {
    const percent = (100 * cost(totals)) / allowance;
    console.log(
      `${month}  ${describe(totals)}  = ${percent.toFixed(0)}% of $${allowance}`,
    );
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
