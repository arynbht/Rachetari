import { FAST_LANE, type LoopCard } from "@arynbht/rachetari-runner";
import { join } from "node:path";

import { type RunEnv, type RunFlags, runRun } from "./run.js";
import { repoDir } from "../repo-dir.js";

export interface FastFlags {
  /** Comma-separated paths or globs the change may touch; default any file. */
  files?: string;
  go?: boolean;
  json?: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");
const ID = /\bT-(\d{4,})\b/g;

/**
 * The next card id not used by a file in `cards/` or a `card/*` branch (local or
 * remote), as `/card` picks it.
 */
export async function nextCardId(env: RunEnv, repo: string): Promise<string> {
  const used = new Set<number>();
  const take = (text: string) => {
    for (const m of text.matchAll(ID)) used.add(Number(m[1]));
  };
  take((await env.fs.listDir(join(repo, "cards"))).join("\n"));
  const branches = await env.git.run(
    ["branch", "-a", "--list", "*card/T-*", "--format=%(refname)"],
    repo,
  );
  if (branches.code === 0) take(branches.stdout);
  const next = used.size === 0 ? 1 : Math.max(...used) + 1;
  return `T-${String(next).padStart(4, "0")}`;
}

const TITLE_MAX = 72;

/** The request, cut between words when it is too long for a title. */
function titleOf(request: string): string {
  if (request.length <= TITLE_MAX) return request;
  const space = request.lastIndexOf(" ", TITLE_MAX);
  return request.slice(0, space > 0 ? space : TITLE_MAX);
}

/** Puts `<...>` in backticks: bare, the card validator reads it as an unfilled template. */
const quoteTags = (text: string) =>
  text.replace(/`[^`]*`|<[^<>]*>/g, (m) =>
    m.startsWith("<") ? `\`${m}\`` : m,
  );

/**
 * The fast lane's card (SCOPE.md, "The fast lane"): the request as its title and its one
 * criterion, checked by the runner's checks, and the files named or any file. The runner
 * commits it on the card branch; a change past the fast-lane size goes to the owner as a
 * PR instead of merging.
 */
export function fastCard(
  id: string,
  request: string,
  files: string[],
  at: Date,
): LoopCard {
  const day = `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
  const oneLine = request.replace(/\s+/g, " ").trim();
  const title = titleOf(oneLine);
  const scope = files.length > 0 ? files : ["**"];
  const text = `---
format: 2
id: ${id}
status: ready
risk: low
branch: card/${id}
held_by: nobody
created: ${day}
source: fast lane
---

# ${id} · ${title}

## Why

A fast-lane request: "${oneLine}"

## Assumptions

- The change is small: up to ${FAST_LANE.lines} lines in ${FAST_LANE.files} files.

## Acceptance criteria

- [ ] A1: ${quoteTags(oneLine)} · check: the runner's checks (lint, typecheck, affected tests) pass

## Files in scope

${scope.map((f) => `- \`${f}\``).join("\n")}

## Out of scope

- Anything bigger than the request. Past ${FAST_LANE.lines} lines or ${FAST_LANE.files} files the runner sends the card to the owner as a PR.

## Constraints

- No new dependencies.

## Skills

- none

## Stop and ask

- The standing list in CLAUDE.md.

## Next step

Build it.

## Decisions

## Questions for me

## Parked

## Done

- [ ] The runner's checks pass

### Evidence

\`\`\`
\`\`\`
`;
  return {
    cardId: id,
    cardPath: `cards/${id}.md`,
    cardText: text,
    filesInScope: scope,
    gate: "low",
    fast: true,
  };
}

/** `rachetari fast "<request>"`: one fast-lane card through the run pipeline. */
export async function runFast(
  path: string,
  request: string,
  flags: FastFlags,
  env: RunEnv,
): Promise<number> {
  if (request.trim() === "") {
    env.err(
      'rachetari fast: say what to change, e.g. rachetari fast "fix the typo in the footer"\n',
    );
    return 1;
  }
  const files = (flags.files ?? "")
    .split(",")
    .map((f) => f.trim().replaceAll("\\", "/"))
    .filter(Boolean);
  if (files.length > FAST_LANE.files) {
    env.err(
      `rachetari fast: ${files.length} files is past the fast lane (${FAST_LANE.files}); write a card with /card instead\n`,
    );
    return 1;
  }
  const id = await nextCardId(env, repoDir(path));
  const run: RunFlags = {
    fastCard: fastCard(id, request, files, new Date(env.now())),
    ...(flags.go ? { go: true } : {}),
    ...(flags.json ? { json: true } : {}),
  };
  return runRun(path, run, env);
}
