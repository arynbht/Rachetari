import type { GitRunner } from "../../preflight/types.js";
import { diffBase } from "../diff-base.js";
import { DESIGN_EXTENSIONS } from "./read-file.js";
import {
  filesOfPatch,
  redesignVerdict,
  type RedesignVerdict,
} from "./recolor.js";

/** The check's name in the events, the fix round and the report. */
export const REDESIGN_CHECK = "redesign";

/** More lines around each change than any file has, so the patch holds whole files. */
const WHOLE_FILES = "-U1000000";

const patchArgs = (from: string, files: string[]) => [
  "diff",
  "-M",
  "--no-color",
  "--no-ext-diff",
  "--src-prefix=a/",
  "--dst-prefix=b/",
  WHOLE_FILES,
  `${from}...HEAD`,
  "--",
  ...files,
];

/**
 * The commit the owner approved the card in, when it is part of `against`; else `against`.
 * An overhaul of several pages is several cards on one stylesheet. Once the first has
 * replaced it, the next has little of the old look left to change, and measured against
 * that it would be refused for the work already done.
 */
async function approvedIn(
  git: GitRunner,
  cwd: string,
  against: string,
  cardPath: string,
): Promise<string> {
  const log = await git.run(
    ["log", "--diff-filter=A", "--format=%H", against, "--", cardPath],
    cwd,
  );
  const first = log.stdout.trim().split(/\s+/).at(-1);
  return log.code === 0 && first ? first : against;
}

/**
 * Whether the files a card changed since `base` have a new design, against how they looked
 * when the card was approved. Never throws: a diff that can't be read is left to the
 * reviewer, who judges a redesign too.
 */
export async function checkRedesign(
  git: GitRunner,
  cwd: string,
  base: string,
  cardPath: string,
): Promise<RedesignVerdict> {
  try {
    const against = await diffBase(git, cwd, base);
    const own = await git.run(
      patchArgs(
        against,
        DESIGN_EXTENSIONS.map((e) => `*.${e}`),
      ),
      cwd,
    );
    if (own.code !== 0 || own.timedOut) return unread(own.stderr);
    const verdict = redesignVerdict(own.stdout);
    // A card that only paints is refused, whatever the cards before it did.
    if (!verdict.judged || verdict.ok || verdict.paintOnly) return verdict;
    const from = await approvedIn(git, cwd, against, cardPath);
    if (from === against) return verdict;
    const files = filesOfPatch(own.stdout).map((f) => f.path);
    const whole = await git.run(patchArgs(from, files), cwd);
    if (whole.code !== 0 || whole.timedOut) return unread(whole.stderr);
    const sinceApproved = redesignVerdict(whole.stdout);
    return sinceApproved.judged && sinceApproved.ok ? sinceApproved : verdict;
  } catch (e) {
    return { judged: false, why: (e as Error).message };
  }
}

const unread = (stderr: string): RedesignVerdict => ({
  judged: false,
  why: `git diff failed: ${stderr.trim().slice(0, 200)}`,
});
