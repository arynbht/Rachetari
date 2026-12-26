import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  ALLOWANCE_USD,
  detectStack,
  estimateMinutes,
  renderWorkflow,
  run,
} from "./ci-template.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "ci-template-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    const file = join(dir, name);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, text);
  }
  return dir;
}

const pkg = (scripts: Record<string, string>) => JSON.stringify({ scripts });

describe("detectStack", () => {
  it("reads the package manager and only the scripts the repo has", () => {
    const dir = repo({
      "package.json": pkg({ lint: "x", test: "y", build: "z" }),
      "pnpm-lock.yaml": "",
      "pnpm-workspace.yaml": "",
    });
    expect(detectStack(dir)).toMatchObject({
      kind: "node",
      manager: "pnpm",
      workspace: true,
      scripts: ["lint", "test"],
    });
  });

  it("tells the other stacks apart, and says when it cannot", () => {
    expect(detectStack(repo({ "go.mod": "" })).kind).toBe("go");
    expect(detectStack(repo({ "Cargo.toml": "" })).kind).toBe("rust");
    expect(detectStack(repo({ "pyproject.toml": "" })).kind).toBe("python");
    expect(detectStack(repo({ "README.md": "" })).kind).toBe("unknown");
  });
});

describe("renderWorkflow", () => {
  const node = {
    kind: "node",
    manager: "pnpm",
    workspace: true,
    scripts: ["lint", "typecheck", "test"],
    e2e: false,
    nvmrc: true,
  };

  it("has the cheap-by-default parts", () => {
    const text = renderWorkflow(node);
    expect(text).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
    expect(text).toContain("github.event.pull_request.draft == false");
    expect(text).toContain("timeout-minutes: 10");
    expect(text).toContain("timeout-minutes: 8"); // install
    expect(text).toContain("cache: pnpm");
    expect(text).toContain("name: ci");
    expect(text).toContain('--filter "...[origin/$GITHUB_BASE_REF]"');
    expect(text).toContain("else\n            pnpm -r --if-present run test");
    expect(text).not.toContain("windows");
    expect(text).not.toContain("\t");
  });

  it("gates installs and checks on a docs-only PR, not the scan", () => {
    const text = renderWorkflow(node);
    const gate = "if: steps.scope.outputs.docs != 'true'";
    // Code scan, Set up pnpm, Set up Node, Install, Package scan, lint, typecheck, test.
    expect(text.split(gate).length - 1).toBe(8);
    expect(text.indexOf("Secret scan")).toBeLessThan(text.indexOf(gate));
  });

  it("adds an e2e job only when the repo has the script", () => {
    expect(renderWorkflow(node)).not.toContain("e2e:");
    const text = renderWorkflow({ ...node, e2e: true });
    expect(text).toContain("e2e:");
    expect(text).toContain("contains(github.event.pull_request.labels.*.name, 'e2e')");
  });

  it("renders every stack with one job named ci", () => {
    for (const stack of [{ kind: "python" }, { kind: "go" }, { kind: "rust" }]) {
      const text = renderWorkflow(stack);
      expect(text.match(/^ {2}ci:$/gm)).toHaveLength(1);
      expect(text).toContain("runs-on: ubuntu-latest");
    }
  });
});

describe("a Node repo with no lockfile", () => {
  const ci = (files: Record<string, string>) => renderWorkflow(detectStack(repo(files)));

  it("installs without one, and caches nothing", () => {
    const npm = ci({ "package.json": pkg({ test: "x" }) });
    expect(npm).toContain("run: npm install");
    expect(npm).not.toContain("cache: npm");
    const pnpm = ci({ "package.json": pkg({ test: "x" }), "pnpm-workspace.yaml": "" });
    expect(pnpm).toContain("run: pnpm install --no-frozen-lockfile");
    expect(pnpm).not.toContain("cache: pnpm");
  });

  it("goes by the lockfile once there is one", () => {
    const text = ci({ "package.json": pkg({ test: "x" }), "package-lock.json": "{}" });
    expect(text).toContain("run: npm ci");
    expect(text).toContain("cache: npm");
  });
});

describe("the scans of the safety floor", () => {
  const audit = (files: Record<string, string>) =>
    /name: Package scan[^]*?run: \|\n\s+(.*)/.exec(renderWorkflow(detectStack(repo(files))))?.[1];

  it("scans code and packages before the checks, on every stack", () => {
    for (const file of ["package.json", "pyproject.toml", "go.mod", "Cargo.toml"]) {
      const text = renderWorkflow(detectStack(repo({ [file]: file === "package.json" ? pkg({ test: "x" }) : "" })));
      const at = ["Secret scan", "Code scan", "Package scan", "name: test"].map((s) => text.indexOf(s));
      expect(at, file).toEqual([...at].sort((a, b) => a - b));
      expect(at, file).not.toContain(-1);
    }
  });

  it("uses the package manager's own audit, for the packages that ship", () => {
    expect(audit({ "package.json": pkg({}) })).toBe("npm audit --omit=dev --audit-level=high");
    expect(audit({ "package.json": pkg({}), "pnpm-lock.yaml": "" })).toContain("pnpm audit --prod");
    expect(audit({ "package.json": pkg({}), "yarn.lock": "" })).toContain("yarn audit --groups dependencies");
    expect(audit({ "package.json": JSON.stringify({ packageManager: "yarn@4.5.0" }), "yarn.lock": "" })).toContain("yarn npm audit");
  });

  it("writes the code scan's rules once and never over the repo's own", () => {
    const dir = repo({ "package.json": pkg({}) });
    const rules = join(dir, ".github/semgrep.yml");
    run(dir);
    expect(readFileSync(rules, "utf8")).toContain("id: sec.inject.sql");
    writeFileSync(rules, "mine\n");
    run(dir);
    expect(readFileSync(rules, "utf8")).toBe("mine\n");
  });

  it("has a scan for every attack that attacks.md says a scan looks for", () => {
    const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
    const listed = [...read("attacks.md").matchAll(/^\| `(sec\.[\w.]+)` \|.*\| ([^|]+) \|$/gm)]
      .filter((m) => m[2]?.includes("scan"))
      .map((m) => m[1]);
    const rules = [...read("templates/semgrep.yml").matchAll(/- id: (sec\.[\w.]+)/g)].map((m) => m[1]);
    // Two are other tools: gitleaks reads the repo, the package audit the versions.
    expect(new Set([...rules, "sec.secrets.repo", "sec.packages.known"])).toEqual(new Set(listed));
  });
});

describe("estimateMinutes", () => {
  it("is 720 Linux minutes a month at the defaults, 36% of the allowance", () => {
    const e = estimateMinutes();
    expect(e.minutes).toBe(720);
    expect(e.dollars).toBeCloseTo(4.32);
    expect(e.allowanceMinutes).toBe(2000);
    expect(e.percent).toBeCloseTo(36);
    expect(ALLOWANCE_USD).toBe(12);
  });
});

describe("run", () => {
  it("writes ci.yml when the repo has no workflow", () => {
    const dir = repo({ "package.json": pkg({ test: "x" }) });
    const result = run(dir);
    expect(readdirSync(join(dir, ".github", "workflows"))).toEqual(["ci.yml"]);
    expect(result.lines.join("\n")).toContain("Linux minutes a month");
  });

  it("writes ci.kit.yml beside an existing workflow and never over it", () => {
    const mine = "name: mine\n";
    const dir = repo({ "package.json": pkg({ test: "x" }), ".github/workflows/ci.yml": mine });
    run(dir);
    expect(readFileSync(join(dir, ".github/workflows/ci.yml"), "utf8")).toBe(mine);
    const kit = join(dir, ".github/workflows/ci.kit.yml");
    expect(readFileSync(kit, "utf8")).toContain("name: CI");
    // A second run leaves the kit copy as it is.
    writeFileSync(kit, "edited\n");
    expect(run(dir).lines[0]).toContain("already exists");
    expect(readFileSync(kit, "utf8")).toBe("edited\n");
  });

  it("writes nothing on a dry run or an unknown stack", () => {
    const dir = repo({ "package.json": pkg({ test: "x" }) });
    run(dir, { dryRun: true });
    expect(readdirSync(dir)).toEqual(["package.json"]);
    const empty = repo({ "README.md": "" });
    expect(run(empty).status).toBe("problems");
    expect(readdirSync(empty)).toEqual(["README.md"]);
  });
});

describe("renderWorkflow permissions and build (3.12)", () => {
  const node = { kind: "node", manager: "pnpm", workspace: false, scripts: ["test"], e2e: false, nvmrc: false };

  it("lets the secret scan list a PR's commits", () => {
    expect(renderWorkflow(node)).toContain("permissions:\n  contents: read\n  pull-requests: read\n");
  });

  it("runs the build after the checks when the repo has one, and not otherwise", () => {
    const text = renderWorkflow({ ...node, build: true });
    expect(text).toMatch(/name: build\n\s+if: [^\n]+\n\s+run: pnpm run build/);
    expect(text.indexOf("name: build")).toBeGreaterThan(text.indexOf("name: test"));
    expect(renderWorkflow(node)).not.toContain("name: build");
  });

  it("detects a build script without adding it to the checks", () => {
    const dir = repo({ "package.json": pkg({ test: "y", build: "z" }) });
    expect(detectStack(dir)).toMatchObject({ build: true, scripts: ["test"] });
  });
});
