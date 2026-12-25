// A small repo that Rachetari's own command can really run: real git, a real
// `rachetari run`, and stand-ins for `claude` and `gh`, so no agent is ever called,
// nothing is spent and nothing leaves the machine. They come first on PATH; not for
// Windows.
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { gitOptions } from "./git-options";

/** The command as `pnpm build` leaves it. */
export const CLI = fileURLToPath(
  new URL("../../../packages/cli/dist/bin.js", import.meta.url),
);

export interface RealCard {
  id: string;
  title: string;
  risk?: "low" | "needs-you";
  dependsOn?: string[];
}

const card = (c: RealCard) => `---
format: 2
id: ${c.id}
status: ready
risk: ${c.risk ?? "low"}
branch: card/${c.id}
held_by: nobody
created: 2026-12-25
source: prompt
${c.dependsOn ? `depends_on: [${c.dependsOn.join(", ")}]\n` : ""}---
# ${c.id} · ${c.title}

## Why

It is missing.

## Assumptions

- none

## Acceptance criteria

- [ ] A1: Works · check: \`pnpm test\`

## Files in scope

- \`src/${c.id}.ts\`

## Out of scope

- Other things.

## Constraints

- No new dependencies.

## Skills

- none

## Stop and ask

- Anything else.

## Next step

Start at A1.

## Decisions

- none

## Questions for me

- none

## Parked

- none

## Done

- [ ] Every criterion ticked
- [ ] Draft PR opened: #

### Evidence

none
`;

/** Builds the card's one file, asks when told to, and waits while it's told to. */
const STAND_IN = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const brief = readFileSync(0, "utf8");
const say = (result) => console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result, num_turns: 1, total_cost_usd: 0.25, usage: {} }));
const told = (name) => existsSync(join(__dirname, name));
(async () => {
  if (brief.includes("Commit to review")) return say(JSON.stringify({ approved: true, findings: [] }));
  while (told("wait")) await new Promise((r) => setTimeout(r, 50));
  const id = /T-\\d{4}/.exec(process.cwd())[0];
  mkdirSync("src", { recursive: true });
  writeFileSync("src/" + id + ".ts", "export const built = true;\\n");
  execFileSync("git", ["add", "-A"]);
  execFileSync("git", ["commit", "-q", "--allow-empty", "-m", "feat: build " + id]);
  say(told("ask-" + id) && !brief.includes("Allow files") && !brief.includes("The site's") ? "STOPPED: Is the footer the site's or the page's?" : "built");
})();
`;

/** Opens every pull request at the same made-up address. */
export const PR_URL = "https://github.com/example/demo-app/pull/7";
const GH = `#!/usr/bin/env node
console.log("${PR_URL}");
`;

export interface RealRun {
  repo: string;
  /** What a process needs to find the stand-in and this repo's machine limits. */
  env: Record<string, string>;
  /** Tells the stand-in something ("wait", "ask-T-0001"), or takes it back. */
  tell(what: string, on?: boolean): void;
  git(...args: string[]): string;
  writeCard(c: RealCard): void;
  remove(): void;
}

export function realRun(cards: RealCard[]): RealRun {
  if (!existsSync(CLI)) throw new Error(`run \`pnpm build\` first: no ${CLI}`);
  const root = mkdtempSync(join(tmpdir(), "rachetari-real-run-"));
  const repo = join(root, "app");
  const bin = join(root, "bin");
  const home = join(root, "home");
  for (const d of [
    bin,
    home,
    join(repo, "cards"),
    join(repo, ".claude/agents"),
  ])
    mkdirSync(d, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      ...gitOptions(),
      cwd: repo,
      encoding: "utf8",
    }).trim();
  const file = (path: string, value: unknown) =>
    writeFileSync(
      join(repo, path),
      typeof value === "string" ? value : JSON.stringify(value),
    );

  for (const [name, script] of [
    ["claude", STAND_IN],
    ["gh", GH],
  ] as const) {
    writeFileSync(join(bin, name), script);
    chmodSync(join(bin, name), 0o755);
  }
  writeFileSync(
    join(home, "machine.json"),
    JSON.stringify({
      version: 1,
      slots: 1,
      limitPercent: 1000,
      agent: { cpuPercent: 1, ramGb: 0 },
    }),
  );
  execFileSync("git", ["init", "-q", "--bare", "-b", "develop", "o.git"], {
    cwd: root,
  });
  git("init", "-q", "-b", "develop");
  for (const [k, v] of [
    ["user.email", "fixture@example.test"],
    ["user.name", "Fixture"],
    ["commit.gpgsign", "false"],
  ] as const)
    git("config", k, v);
  file("rachetari.json", {
    version: 1,
    riskPaths: {},
    reviewBudget: { linesPerRun: 1500, cardsPerRun: 5 },
    commands: { lint: [], typecheck: [], tests: [] },
  });
  file(".gitignore", ".rachetari/\nnode_modules/\n");
  for (const role of ["builder", "reviewer"])
    file(`.claude/agents/rachetari-${role}.md`, "Role rules.\n");
  for (const c of cards) file(`cards/${c.id}.md`, card(c));
  git("add", "-A");
  git("commit", "-q", "-m", "chore: base");
  git("remote", "add", "origin", join(root, "o.git"));
  git("push", "-q", "origin", "develop");

  return {
    repo,
    env: {
      PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`,
      RACHETARI_HOME: home,
    },
    tell(what, on = true) {
      if (on) writeFileSync(join(bin, what), "");
      else rmSync(join(bin, what), { force: true });
    },
    git,
    writeCard(c) {
      file(`cards/${c.id}.md`, card(c));
      git("add", "-A");
      git("commit", "-q", "-m", `docs: ${c.id}`);
      git("push", "-q", "origin", "develop");
    },
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
