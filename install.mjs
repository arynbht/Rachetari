#!/usr/bin/env node
// Installs Rachetari on this machine from this checkout, or updates it. Safe to run twice.
//
//   node install.mjs            the `rachetari` command and the /setup kit
//   node install.mjs --shell    the same, and the desktop app
//   node install.mjs --update   fast-forward this checkout first, then the same steps
//
// It runs before anything is installed, so it uses Node's own modules only.
// A checkout where the desktop app was built once keeps it up to date without --shell.
// The kit goes to ~/.claude, or to RACHETARI_KIT_TARGET (kit/install.mjs).
// Exit: 0 done; 1 a step failed or the update was refused; 2 bad arguments.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const USAGE = "usage: node install.mjs [--shell] [--update]";
const DESKTOP = "@arynbht/rachetari-desktop";

/** The flags as booleans, or null when one is unknown. */
export function readFlags(argv) {
  const known = ["--shell", "--update", "--help"];
  if (argv.some((a) => !known.includes(a))) return null;
  const [shell, update, help] = known.map((f) => argv.includes(f));
  return { shell, update, help };
}

export const nodeIsTooOld = (version) => Number(version.split(".")[0]) < 22;

/**
 * How to spawn `bin args`. On Windows npm, pnpm and corepack are .cmd files, which
 * Node only starts through a shell (packages/runner/src/pipeline/process.ts has the
 * long story). The shell line is not quoted: pass it fixed words only, never a path.
 */
export function spawnPlan(bin, args, platform = process.platform) {
  const direct = bin === "git" || bin === process.execPath;
  if (platform !== "win32" || direct) return { file: bin, args, shell: false };
  return { file: [bin, ...args].join(" "), args: [], shell: true };
}

function run([bin, ...rest], cwd = ROOT) {
  const { file, args, shell } = spawnPlan(bin, rest);
  const r = spawnSync(file, args, {
    cwd,
    shell,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    env: {
      ...process.env,
      COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
      GIT_TERMINAL_PROMPT: "0",
    },
  });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}${r.error?.message ?? ""}`;
  return { ok: r.status === 0, output: output.trim() };
}

const answers = (...command) => run([...command, "--version"]).ok;

/** What stops the install (`problem`), what only limits it (`warnings`), and how to call pnpm. */
export function checkTools(nodeVersion, has) {
  const pnpm = [["pnpm"], ["corepack", "pnpm"]].find((c) => has(...c));
  let problem;
  if (nodeIsTooOld(nodeVersion))
    problem = `Node ${nodeVersion} is too old. Install Node 22 or newer from https://nodejs.org.`;
  else if (!has("git"))
    problem = "git is missing. Install it from https://git-scm.com.";
  else if (!pnpm)
    problem = "pnpm is missing. Install it with: npm install -g pnpm@10";
  const warnings = [];
  if (!has("claude"))
    warnings.push(
      "claude is missing. Nothing can be planned or built until it is installed and signed in: https://claude.com/claude-code",
    );
  if (!has("gh"))
    warnings.push(
      "gh is missing. Cards can't open pull requests until it is installed and signed in: https://cli.github.com",
    );
  return { problem, warnings, pnpm };
}

/** The commands to run in order: a name, the command, and what to do when it fails. */
export function installSteps(pnpm, shell) {
  // Without the desktop app, only the root's build tools and what the command needs.
  const only = shell
    ? []
    : ["--filter", "rachetari", "--filter", "@arynbht/rachetari..."];
  const desktop = [
    {
      name: "Downloading Electron",
      command: [...pnpm, "--filter", DESKTOP, "exec", "install-electron"],
      fix: "Check the internet connection.",
    },
    {
      name: "Building the desktop app",
      command: [...pnpm, "--filter", DESKTOP, "build"],
      fix: "Close the desktop app if it is open.",
    },
  ];
  return [
    {
      name: "Installing packages",
      command: [
        ...pnpm,
        "install",
        "--frozen-lockfile",
        // Otherwise pnpm stops to ask before it replaces an older node_modules.
        "--config.confirmModulesPurge=false",
        ...only,
      ],
      fix: "If that is about the network, check the connection. If a file is in use, close the desktop app.",
    },
    {
      name: "Building",
      // --force, so a run also repairs a build with files missing.
      command: [...pnpm, "build", "--force"],
      fix: "If you changed the code, undo that. If not, this version is broken: go back to an older one.",
      // npm makes the command executable only the first time it links it.
      after: () => chmodSync(join(ROOT, "packages/cli/dist/bin.js"), 0o755),
    },
    ...(shell ? desktop : []),
    {
      name: "Installing the rachetari command",
      command: ["npm", "install", "-g", "./packages/cli"],
      fix: "If it says EACCES, npm's global folder isn't yours to write to. Pick one that is, with: npm config set prefix ~/.npm-global",
    },
    {
      name: "Installing /setup and the commands for Claude",
      command: [process.execPath, join(ROOT, "kit", "install.mjs")],
      fix: "Check that you can write to the .claude folder in your home folder.",
      // Shown at the very end, where it isn't lost between the steps.
      warning: /^Warning: [^]*/m,
    },
  ];
}

const lastLines = (output) =>
  output
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(-15)
    .map((l) => `  ${l}`)
    .join("\n");

function fail(reason, fix) {
  console.error(`\n${reason}\n${fix}`);
  return 1;
}

/** Runs one step and adds what it warns about to `warnings`. */
function runStep({ name, command, fix, warning, after }, warnings) {
  process.stdout.write(`${name} ... `);
  const start = Date.now();
  const { ok, output } = run(command);
  console.log(
    ok ? `done (${Math.round((Date.now() - start) / 1000)} s)` : "failed",
  );
  if (!ok) {
    fail(lastLines(output), `${fix} Then run this again.`);
    return false;
  }
  after?.();
  const said = warning?.exec(output);
  if (said) warnings.push(said[0]);
  return true;
}

function checkCommand() {
  const { ok, output } = run(["rachetari", "--help"]);
  if (ok) return 0;
  const prefix = run(["npm", "prefix", "-g"]).output;
  const folder = process.platform === "win32" ? prefix : join(prefix, "bin");
  return fail(
    `The rachetari command is installed but doesn't answer:\n${lastLines(output)}`,
    `Add ${folder} to your PATH, open a new terminal and run this again.`,
  );
}

function installAll(wantsShell) {
  const { problem, warnings, pnpm } = checkTools(
    process.versions.node,
    answers,
  );
  if (problem) return fail(problem, "Then run this again.");
  for (const w of warnings) console.log(`Warning: ${w}`);

  const shell = wantsShell || existsSync(join(ROOT, "apps/desktop/out"));
  const late = [];
  for (const step of installSteps(pnpm, shell)) {
    if (!runStep(step, late)) return 1;
  }
  if (checkCommand() !== 0) return 1;

  console.log("\nReady. `rachetari --help` works in any folder.");
  if (shell)
    console.log(
      `Open the desktop app from this folder with: ${pnpm.join(" ")} --filter ${DESKTOP} preview`,
    );
  for (const w of late) console.log(`\n${w}`);
  return 0;
}

/**
 * Fast-forwards the checkout at `root` to its upstream. Returns `{ moved }`, one line
 * on where it stands, or `{ refused }`. It never discards, stashes or merges anything.
 */
export function fastForward(root) {
  const git = (...args) => run(["git", ...args], root);
  const status = git("status", "--porcelain", "--untracked-files=no");
  if (!status.ok)
    return { refused: `git can't read this checkout:\n${status.output}` };
  if (status.output)
    return {
      refused: `This checkout has local changes:\n${lastLines(status.output)}\nCommit or stash them, then run this again.`,
    };
  const branch = git("rev-parse", "--abbrev-ref", "HEAD").output;
  const upstream = git("rev-parse", "--abbrev-ref", "@{upstream}");
  if (!upstream.ok)
    return {
      refused: `${branch === "HEAD" ? "No branch is checked out" : `The branch ${branch} isn't on GitHub`}, so there is nothing to update from.\nSwitch with: git switch develop. Then run this again.`,
    };
  const before = git("rev-parse", "HEAD").output;
  const fetched = git("fetch");
  if (!fetched.ok)
    return { refused: `Can't fetch the new version:\n${fetched.output}` };
  const merged = git("merge", "--ff-only", "@{upstream}");
  if (!merged.ok)
    return {
      refused: `${branch} can't fast-forward to ${upstream.output}:\n${lastLines(merged.output)}\nNothing was changed. Sort that out with git, then run this again.`,
    };
  const after = git("rev-parse", "HEAD").output;
  const at = after.slice(0, 7);
  return {
    moved:
      before === after
        ? `${branch} is already up to date (${at})`
        : `${branch} moved from ${before.slice(0, 7)} to ${at}`,
  };
}

function update(shell) {
  const { moved, refused } = fastForward(ROOT);
  if (refused) {
    console.error(refused);
    return 1;
  }
  console.log(moved);
  // The new version's install.mjs does the rest, not this one.
  const args = [join(ROOT, "install.mjs"), ...(shell ? ["--shell"] : [])];
  return spawnSync(process.execPath, args, { stdio: "inherit" }).status ?? 1;
}

function main(argv) {
  const flags = readFlags(argv);
  if (!flags || flags.help) {
    console.log(USAGE);
    return flags ? 0 : 2;
  }
  return flags.update ? update(flags.shell) : installAll(flags.shell);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
  process.exitCode = main(process.argv.slice(2));
}
