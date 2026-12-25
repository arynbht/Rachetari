import { join } from "node:path";

const ROLES = ["builder", "reviewer"] as const;

const rolePath = (repo: string, name: string) =>
  join(repo, ".claude", "agents", name);

/** Roles with neither the current file nor the old one: their agent cannot start. */
export async function missingRoles(
  fs: { exists(path: string): Promise<boolean> },
  repo: string,
): Promise<string[]> {
  const out: string[] = [];
  for (const role of ROLES)
    if (
      !(await fs.exists(rolePath(repo, `rachetari-${role}.md`))) &&
      !(await fs.exists(rolePath(repo, `${role}.md`)))
    )
      out.push(role);
  return out;
}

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
    const has = (name: string) => fs.exists(rolePath(repo, name));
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
