import type { GitRunner } from "../../preflight/types.js";
import { diffBase } from "../diff-base.js";
import { DESIGN_EXTENSIONS } from "./read-file.js";
import { redesignVerdict, type RedesignVerdict } from "./recolor.js";

/** The check's name in the events, the fix round and the report. */
export const REDESIGN_CHECK = "redesign";

/** More lines around each change than any file has, so the patch holds whole files. */
const WHOLE_FILES = "-U1000000";

/**
 * Whether the card's diff since `base` is a new design. Never throws: a diff that can't be
 * read is left to the reviewer, who judges a redesign too.
 */
export async function checkRedesign(
  git: GitRunner,
  cwd: string,
  base: string,
): Promise<RedesignVerdict> {
  try {
    const against = await diffBase(git, cwd, base);
    const d = await git.run(
      [
        "diff",
        "-M",
        "--no-color",
        "--no-ext-diff",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        WHOLE_FILES,
        `${against}...HEAD`,
        "--",
        ...DESIGN_EXTENSIONS.map((e) => `*.${e}`),
      ],
      cwd,
    );
    if (d.code !== 0 || d.timedOut)
      return {
        judged: false,
        why: `git diff failed: ${d.stderr.trim().slice(0, 200)}`,
      };
    return redesignVerdict(d.stdout);
  } catch (e) {
    return { judged: false, why: (e as Error).message };
  }
}
