// What /plan and the runner leave in a repo, on top of the kit fixture: v2
// cards in cards/ on develop, one of them merged, one on its own branch, and
// the runner's .rachetari/run.json and events.ndjson.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { gitOptions } from "./git-options";
import type { KitFixture } from "./kit-fixture";

export const RUN_ID = "run-1";

export interface PlannedSpec {
  id: string;
  title: string;
  status?: string;
  risk?: string;
  dependsOn?: string[];
  evidence?: string;
}

/** A card as /plan writes it: format 2, its fields in the frontmatter. */
export function plannedCard(spec: PlannedSpec): string {
  return [
    "---",
    "format: 2",
    `id: ${spec.id}`,
    `status: ${spec.status ?? "ready"}`,
    `risk: ${spec.risk ?? "low"}`,
    `branch: card/${spec.id}`,
    "held_by: nobody",
    "created: 2026-12-24",
    "source: days/2026-12-24-plan.md",
    ...(spec.dependsOn ? [`depends_on: [${spec.dependsOn.join(", ")}]`] : []),
    "---",
    `# ${spec.id} · ${spec.title}`,
    "",
    "## Why",
    "",
    "The day doc asks for it.",
    "",
    "## Acceptance criteria",
    "",
    "- [ ] A1: It works · check: `pnpm test`",
    "",
    "## Files in scope",
    "",
    "- `src/app.ts`",
    "",
    "## Decisions",
    "",
    "- none",
    "",
    "## Questions for me",
    "",
    "- none",
    "",
    "## Done",
    "",
    "- [ ] Every criterion ticked, with the command run and its result pasted below",
    "",
    "### Evidence",
    "",
    ...(spec.evidence ? [spec.evidence, ""] : []),
  ].join("\n");
}

function onBranch(fx: KitFixture, branch: string, act: () => void): void {
  const back = git(fx, "rev-parse", "--abbrev-ref", "HEAD").trim();
  git(fx, "checkout", "-q", branch);
  act();
  git(fx, "checkout", "-q", back);
}

function git(fx: KitFixture, ...args: string[]): string {
  return execFileSync("git", args, {
    ...gitOptions(),
    cwd: fx.repo,
    encoding: "utf8",
  });
}

/** Commit cards to local develop, one commit each. */
export function planCards(fx: KitFixture, cards: PlannedSpec[]): void {
  for (const c of cards)
    fx.commitOnDevelop("local", `cards/${c.id}.md`, plannedCard(c));
}

/** Cut `card/<id>` from develop as the runner does, with one commit on it. */
export function buildCard(fx: KitFixture, spec: PlannedSpec): void {
  git(fx, "branch", `card/${spec.id}`, "develop");
  onBranch(fx, `card/${spec.id}`, () => {
    writeFileSync(join(fx.repo, `cards/${spec.id}.md`), plannedCard(spec));
    writeFileSync(join(fx.repo, `${spec.id}.txt`), "built\n");
    git(fx, "add", "-A");
    git(fx, "commit", "-q", "--no-verify", "-m", `feat: build ${spec.id}`);
  });
}

/** Merge `card/<id>` into develop with the message the runner's merge gives. */
export function mergeCard(fx: KitFixture, id: string, keepBranch = false) {
  onBranch(fx, "develop", () => {
    git(fx, "merge", "-q", "--no-ff", "--no-edit", `card/${id}`);
    if (!keepBranch) git(fx, "branch", "-q", "-D", `card/${id}`);
  });
}

export interface RunCardSpec extends PlannedSpec {
  state?: "pending" | "running" | "done";
  step?: string;
  outcome?: Record<string, unknown>;
  costUsd?: number;
}

/** run.json as the runner writes it. */
export function runJson(
  cards: RunCardSpec[],
  over: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    v: 1,
    runId: RUN_ID,
    startedAt: Date.parse("2026-12-25T02:00:00Z"),
    status: "running",
    usage: { cards: 1, reviewableLines: 40 },
    cards: cards.map((c) => ({
      card: {
        cardId: c.id,
        cardPath: `cards/${c.id}.md`,
        cardText: plannedCard(c),
        filesInScope: ["src/app.ts"],
        gate: "low",
        ...(c.dependsOn ? { dependsOn: c.dependsOn } : {}),
      },
      status: c.state ?? "pending",
      ...(c.step ? { step: c.step } : {}),
      ...(c.outcome ? { outcome: c.outcome } : {}),
      ...(c.costUsd === undefined ? {} : { costUsd: c.costUsd }),
    })),
    ...over,
  });
}

/** One line of events.ndjson. */
export function eventLine(
  t: string,
  type: string,
  cardId?: string,
  rest: Record<string, unknown> = {},
  run = RUN_ID,
): string {
  return `${JSON.stringify({ t, run, type, ...(cardId ? { cardId } : {}), ...rest })}\n`;
}

/** Write the run's files, or (with null) take one away. */
export function writeRun(
  repo: string,
  files: { run?: string | null; events?: string | null },
): void {
  const dir = join(repo, ".rachetari");
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of [
    ["run.json", files.run],
    ["events.ndjson", files.events],
  ] as const) {
    if (text === null) rmSync(join(dir, name), { force: true });
    else if (text !== undefined) writeFileSync(join(dir, name), text);
  }
}
