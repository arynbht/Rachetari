// Claude Code token usage from interactive session transcripts since a point in
// time. Reads only, from your own ~/.claude/projects. Ported from the pilot's
// usage-since.mjs (refit 2.3).
//
//   node scripts/usage-since.mjs [options]
//     --match <text>     project directories whose name contains this (default: Rachetari)
//     --since <time>     messages from this time, ISO 8601 (default: all)
//     --minutes <n>      messages from the last n minutes (overrides --since)
//     --json             one JSON object instead of the table
//
// Reads every *.jsonl under ~/.claude/projects/<dir> whose directory name
// contains --match (worktree and subagent transcripts included). Streaming
// writes the same message id more than once, so each id is counted once, at
// its largest usage. Prints per-session rows and a total.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
  options: {
    match: { type: "string", default: "Rachetari" },
    since: { type: "string" },
    minutes: { type: "string" },
    json: { type: "boolean", default: false },
  },
});
const match = args.match;
const since = args.minutes
  ? new Date(Date.now() - Number(args.minutes) * 60_000)
  : new Date(args.since ?? 0);
if (Number.isNaN(since.getTime())) {
  console.error(
    "usage-since: --since needs an ISO time and --minutes a number",
  );
  process.exit(2);
}
const asJson = args.json;

const root = join(homedir(), ".claude", "projects");
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p);
    else if (name.endsWith(".jsonl") && s.mtime >= since) files.push(p);
  }
};
for (const dir of readdirSync(root))
  if (dir.includes(match)) walk(join(root, dir));

const fields = [
  "input_tokens",
  "cache_creation_input_tokens",
  "cache_read_input_tokens",
  "output_tokens",
];
const size = (u) => fields.reduce((n, f) => n + (u[f] ?? 0), 0);
const byMessage = new Map();
for (const file of files) {
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.includes('"usage"')) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    const usage = row.message?.usage;
    const id = row.message?.id;
    if (!usage || !id || !row.timestamp || new Date(row.timestamp) < since)
      continue;
    const prev = byMessage.get(id);
    if (!prev || size(usage) > size(prev.usage)) {
      byMessage.set(id, {
        usage,
        session: row.sessionId ?? file,
        model: row.message.model,
        sidechain: !!row.isSidechain,
      });
    }
  }
}

const empty = () =>
  Object.fromEntries([...fields.map((f) => [f, 0]), ["messages", 0]]);
const total = empty();
const sessions = new Map();
for (const { usage, session, sidechain } of byMessage.values()) {
  const key = `${session}${sidechain ? " (subagent)" : ""}`;
  const s = sessions.get(key) ?? empty();
  for (const f of fields) {
    s[f] += usage[f] ?? 0;
    total[f] += usage[f] ?? 0;
  }
  s.messages += 1;
  total.messages += 1;
  sessions.set(key, s);
}

if (asJson) {
  console.log(
    JSON.stringify(
      {
        since: since.toISOString(),
        match,
        total,
        sessions: Object.fromEntries(sessions),
      },
      null,
      2,
    ),
  );
} else {
  const k = (n) =>
    n >= 1e6
      ? `${(n / 1e6).toFixed(2)}M`
      : n >= 1e3
        ? `${(n / 1e3).toFixed(1)}k`
        : String(n);
  const row = (name, s) =>
    `${name.padEnd(48)} msgs ${String(s.messages).padStart(4)} · in ${k(s.input_tokens).padStart(7)} · cache write ${k(s.cache_creation_input_tokens).padStart(7)} · cache read ${k(s.cache_read_input_tokens).padStart(7)} · out ${k(s.output_tokens).padStart(7)}`;
  console.log(
    `Usage since ${since.toISOString()} in projects matching "${match}"`,
  );
  for (const [name, s] of sessions) console.log(row(name.slice(0, 48), s));
  console.log(row("TOTAL", total));
}
