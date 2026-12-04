import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { detectDeploy, renderWorkflow, run } from "./cd-template.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "cd-template-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    const file = join(dir, name);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, text);
  }
  return dir;
}

const pkg = (scripts: Record<string, string>) => JSON.stringify({ scripts });

describe("detectDeploy", () => {
  it("says a repo with no deploy signal does not deploy", () => {
    expect(detectDeploy(repo({ "package.json": pkg({ test: "x", build: "y" }) })).deploys).toBe(false);
  });

  it("reads deploy files, deploy scripts and migrations", () => {
    const d = detectDeploy(
      repo({
        "package.json": pkg({ deploy: "x", "db:migrate": "y" }),
        "pnpm-lock.yaml": "",
        "fly.toml": "",
      }),
    );
    expect(d).toMatchObject({ deploys: true, manager: "pnpm", migrations: true, migrateScript: "db:migrate" });
    expect(d.signals).toEqual(["fly.toml", "script deploy"]);
  });
});

describe("renderWorkflow", () => {
  const base = {
    deploys: true,
    signals: [],
    node: true,
    manager: "pnpm",
    nvmrc: false,
    deployScripts: ["deploy"],
    migrateScript: "db:migrate",
    migrations: true,
  };

  it("deploys staging on a staging push and production on a v tag, each in its environment", () => {
    const text = renderWorkflow(base);
    expect(text).toContain("branches: [staging]");
    expect(text).toContain('tags: ["v*"]');
    expect(text).toContain("environment: staging");
    expect(text).toContain("environment: production");
    expect(text).toContain("github.ref == 'refs/heads/staging'");
    expect(text).toContain("startsWith(github.ref, 'refs/tags/v')");
    expect(text).toContain("git merge-base --is-ancestor");
    expect(text).toContain("cancel-in-progress: false");
  });

  it("runs migrations inside each deploy job, before the deploy, never anywhere else", () => {
    const text = renderWorkflow(base);
    expect(text.match(/pnpm run db:migrate/g)).toHaveLength(2);
    const production = text.slice(text.indexOf("deploy-production:"));
    expect(production.indexOf("Migrate production")).toBeLessThan(production.indexOf("Deploy production"));
    expect(production).toContain("runs only after production approval");
  });

  it("leaves the migrate step out when the repo has no migrations", () => {
    const text = renderWorkflow({ ...base, migrations: false, migrateScript: undefined });
    expect(text).not.toContain("- name: Migrate");
  });

  it("holds no credentials: read-only token, no persisted checkout credentials, no repo secrets", () => {
    const text = renderWorkflow(base);
    expect(text).toContain("contents: read");
    expect(text).toContain("persist-credentials: false");
    expect(text).not.toContain("secrets.");
    expect(text).not.toContain("\t");
  });

  it("uses a per-environment script when the repo has one, a failing TODO when it has none", () => {
    expect(renderWorkflow({ ...base, deployScripts: ["deploy:staging", "deploy:production"] })).toContain(
      "pnpm run deploy:production",
    );
    const none = renderWorkflow({ ...base, node: false, deployScripts: [], migrations: false });
    expect(none).toContain('TODO - deploy to staging');
    expect(none).toContain("exit 1");
  });
});

describe("run", () => {
  it("writes nothing when the repo does not deploy", () => {
    const dir = repo({ "package.json": pkg({ test: "x" }) });
    const result = run(dir);
    expect(result.written).toBe(false);
    expect(readdirSync(dir)).toEqual(["package.json"]);
    expect(result.lines[0]).toContain("does not deploy");
  });

  it("writes cd.yml when the repo has no CD, cd.kit.yml when it has other workflows", () => {
    const bare = repo({ "Dockerfile": "FROM x\n" });
    run(bare);
    expect(readdirSync(join(bare, ".github", "workflows"))).toEqual(["cd.yml"]);

    const mine = "name: mine\n";
    const withCi = repo({ "Dockerfile": "FROM x\n", ".github/workflows/ci.yml": mine });
    run(withCi);
    expect(readdirSync(join(withCi, ".github", "workflows")).sort()).toEqual(["cd.kit.yml", "ci.yml"]);
    expect(readFileSync(join(withCi, ".github/workflows/ci.yml"), "utf8")).toBe(mine);
  });

  it("never overwrites a kit file that exists, and writes nothing on a dry run", () => {
    const dir = repo({ "fly.toml": "", ".github/workflows/cd.yml": "mine\n" });
    expect(run(dir).lines[0]).toContain("already exists");
    expect(readFileSync(join(dir, ".github/workflows/cd.yml"), "utf8")).toBe("mine\n");
    const dry = repo({ "fly.toml": "" });
    run(dry, { dryRun: true });
    expect(readdirSync(dry)).toEqual(["fly.toml"]);
  });
});
