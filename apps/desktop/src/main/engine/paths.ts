// Path containment for the docs read path: a file the docs view reads must stay
// inside the repo, lexically and after following symlinks, so a link to a secret
// outside it reads as missing.

import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

/** True when `abs` is `root` itself or lexically nested under it. */
export function isInsideRepo(root: string, abs: string): boolean {
  const rel = relative(resolve(root), resolve(abs));
  if (rel === "") return true;
  // relative() yields `..` or `..<sep>…` for an escape; a contained sibling
  // like `..foo` is kept (it does not start with the `..` path segment).
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * Resolve a repo-relative path for **reading**, following symlinks, and return
 * its real location only if it stays inside the repo. Returns null when the path
 * is absolute, escapes lexically, resolves (via a symlink) outside the repo, or
 * does not exist. Callers treat null as "absent", the safe default for a secret
 * guard: a file symlinked to `~/.aws/credentials` reads as missing, not leaked.
 */
export async function containedReadPath(
  root: string,
  relPath: string,
): Promise<string | null> {
  if (isAbsolute(relPath)) return null;
  const abs = resolve(root, relPath);
  if (!isInsideRepo(root, abs)) return null;
  try {
    const realRoot = await realpath(resolve(root));
    const real = await realpath(abs); // follows symlinks; ENOENT if absent
    return isInsideRepo(realRoot, real) ? real : null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
