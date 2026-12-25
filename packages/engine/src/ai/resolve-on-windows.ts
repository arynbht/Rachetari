import { access, constants } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";

/**
 * Resolve a bare command name to a concrete file on Windows, honouring PATHEXT so
 * `.cmd`/`.bat` shims (e.g. `npm`) are found. `execFile` on Windows can't launch a
 * `.cmd` directly, so we resolve the real file here (to tell "missing" from
 * "failed" and to decide whether a `cmd.exe` wrapper is needed). Returns the
 * resolved path, or null if not found.
 */
export async function resolveOnWindows(binary: string): Promise<string | null> {
  const exts = (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
    .split(";")
    .filter(Boolean);
  const hasExt = exts.some((e) =>
    binary.toLowerCase().endsWith(e.toLowerCase()),
  );
  // On Windows only a file with an executable extension can be launched; a bare
  // name (e.g. an extensionless `npm` bash shim that coexists with `npm.cmd`) is
  // not runnable, so when the name has no extension we consider PATHEXT variants
  // only — mirroring how cmd.exe resolves a command.
  const candidates = hasExt ? [binary] : exts.map((e) => binary + e);

  // Resolve only from PATH (and PATHEXT), never the current working directory.
  // Tools run with `cwd = ctx.repoPath`, so including CWD would let a malicious
  // repo drop a `scorecard.cmd`/`npm.cmd` in its root and have it executed ahead
  // of the real tool — a CWD-search hijack. Modern `cmd.exe`/`where` do not search
  // CWD for this reason.
  const dirs = isAbsolute(binary)
    ? [""]
    : (process.env.PATH ?? "").split(delimiter).filter(Boolean);

  for (const dir of dirs) {
    for (const cand of candidates) {
      const full = dir ? join(dir, cand) : cand;
      try {
        await access(full, constants.F_OK);
        return full;
      } catch {
        // keep looking
      }
    }
  }
  return null;
}
