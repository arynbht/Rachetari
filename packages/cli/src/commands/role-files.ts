import { join } from "node:path";

const ROLES = ["builder", "reviewer"] as const;

/**
 * One line per runner role whose current file, `.claude/agents/rachetari-<role>.md`, is
 * missing: the old name `readRoleFile` falls back to, or no file at all (trials F35, F40).
 */
export async function roleFileProblems(
  fs: { exists(path: string): Promise<boolean> },
  repo: string,
): Promise<string[]> {
  const out: string[] = [];
  for (const role of ROLES) {
    const has = (name: string) =>
      fs.exists(join(repo, ".claude", "agents", name));
    if (await has(`rachetari-${role}.md`)) continue;
    const found = (await has(`${role}.md`))
      ? `uses the old .claude/agents/${role}.md, which may be out of date`
      : "no role file, so its agent cannot start";
    out.push(
      `${role}: ${found}; copy ~/.claude/skills/setup/templates/agents/${role}.md to .claude/agents/rachetari-${role}.md and commit it`,
    );
  }
  return out;
}
