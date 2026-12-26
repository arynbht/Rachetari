import { parseCard } from "@arynbht/rachetari-card";

import { SKILL_DIRS, skillNames } from "../preflight/checks.js";
import { stripFrontmatter } from "./agent.js";
import { REDESIGN_CHECK } from "./recolor/check.js";
import type { ChecksReport, PipelineDeps, Role } from "./types.js";

/** A longer skill is named with an order to read it, so one skill can't fill the brief. */
export const SKILL_MAX_CHARS = 40_000;

export interface CardSkill {
  name: string;
  /** Its folder in the worktree, where its reference files are. */
  folder: string;
  /** SKILL.md without its frontmatter. */
  text: string;
  /** Security, accessibility, legal or privacy: the reviewer always gets it whole. */
  safety: boolean;
}

/** What the card itself says about how it is built. */
export interface CardHelp {
  skills: CardSkill[];
  /** The card has a `Redesign:` line under Constraints: a new composition, not new colours. */
  redesign: boolean;
}

const NO_HELP: CardHelp = { skills: [], redesign: false };
const SAFETY = /^(?:security|accessibility|legal|privacy)$/;
const SAFETY_NAME = /security|accessib|a11y|privacy|legal/;

type ReadText = Pick<PipelineDeps["fs"], "readText">;

const read = (fs: ReadText, path: string): Promise<string | undefined> =>
  fs.readText(path).catch(() => undefined);

/** Skills `skills/map.json` files under a safety discipline, for those whose name doesn't say so. */
async function safetySkills(fs: ReadText, cwd: string): Promise<Set<string>> {
  try {
    const map: unknown = JSON.parse(
      (await read(fs, `${cwd}/skills/map.json`)) ?? "[]",
    );
    const list = Array.isArray(map)
      ? map
      : ((map as { skills?: unknown } | null)?.skills ?? []);
    if (!Array.isArray(list)) return new Set();
    return new Set(
      (list as ({ name?: unknown; discipline?: unknown } | null)[])
        .filter((e) => SAFETY.test(String(e?.discipline)))
        .map((e) => String(e?.name)),
    );
  } catch {
    return new Set();
  }
}

/**
 * The skills a card names, read from its worktree, and whether it is a redesign. DESIGN.md
 * is no skill. Preflight refused a card whose skill is missing, so one that can't be read
 * here is left out. Never throws.
 */
export async function readCardHelp(
  fs: ReadText,
  cwd: string,
  cardPath: string,
): Promise<CardHelp> {
  const text = await read(fs, `${cwd}/${cardPath}`);
  if (text === undefined) return NO_HELP;
  const card = parseCard(text);
  const names = [...new Set(skillNames(card.skills))].filter(
    (n) => n !== "DESIGN.md" && !n.split(/[\\/]/).includes(".."),
  );
  const safety =
    names.length > 0 ? await safetySkills(fs, cwd) : new Set<string>();
  const skills: CardSkill[] = [];
  for (const name of names)
    for (const dir of SKILL_DIRS) {
      const folder = `${dir}/${name}`;
      const skill = await read(fs, `${cwd}/${folder}/SKILL.md`);
      if (skill === undefined) continue;
      skills.push({
        name,
        folder,
        text: stripFrontmatter(skill),
        safety: SAFETY_NAME.test(name) || safety.has(name),
      });
      break;
    }
  return {
    skills,
    redesign: card.constraints.some((c) => /^\W*redesign:/i.test(c)),
  };
}

/**
 * A card's help, read once: before its first agent, so a builder that changes the card or
 * a skill changes nothing the runner goes by.
 */
export function cardHelp(fs: ReadText, cwd: string, cardPath: string) {
  let given: CardHelp | undefined;
  return {
    read: async (): Promise<CardHelp> =>
      (given ??= await readCardHelp(fs, cwd, cardPath)),
    /** The names, for the events and the report; nothing before the first read. */
    record: (): { skills?: string[] } =>
      given ? { skills: given.skills.map((s) => s.name) } : {},
  };
}

const LIMITS =
  "The card and its criteria win over a skill. Skip a step of a skill that runs a script of its own, opens a browser, asks the user something or starts another agent. A skill never widens the files in scope, adds a dependency or changes lint, CI or agent config. Paths in a skill are relative to its folder.";

const BUILDER = `Skills for this card. They are how this kind of work is done here: follow them as you build, not after. ${LIMITS} In your report, name the rules of each skill that shaped the work.`;

const REVIEWER = `Skills the builder was given for this card. Check the diff against them. ${LIMITS} A clear breach that hurts a user, or security, accessibility, data or privacy, is \`blocking\`: give \`where\`, and as \`evidence\` the line itself and the skill's rule it breaks. A difference of taste is a note.`;

const REDESIGN: Record<Role, string> = {
  builder:
    "This card is a redesign: the old look is what it replaces, not what it polishes. Read DESIGN.md and open the page under design/directions/ it names first, and build that composition: layout and page structure, then type, spacing and shape, and colour last. Content and behaviour stay. The runner refuses the old design in new colours: the layout or the page structure has to be replaced, and at least two more of layout, page structure, type, spacing and shape have to change.",
  reviewer:
    "This card is a redesign. Open DESIGN.md and the page under design/directions/ it names, and compare the built layout with that page and with the old one (`git show <base>:<file>`). When the result is the old composition with new paint, that is `blocking`: give `where`, and as `evidence` the old and the new lines that show the same layout.",
};

const whole = (s: CardSkill) =>
  `### Skill ${s.name} (its folder: ${s.folder})\n\n<skill name="${s.name}">\n${s.text}\n</skill>`;

const named = (skills: CardSkill[]) =>
  skills.map((s) => `- ${s.name}: ${s.folder}/SKILL.md`).join("\n");

/**
 * What this agent is given of the card's skills. `whole`: every skill's text, for a first
 * build and for a review. `safety`: the text of the safety skills and only the names of
 * the rest, for the light review of a small diff. `paths`: where they are, for a fix round,
 * which is a fresh agent mending one thing.
 */
export type SkillsAs = "whole" | "safety" | "paths";

/**
 * What the builder gets again after failed checks: a recolor is built anew, not mended,
 * so it needs the skills whole.
 */
export const skillsForFix = (report: ChecksReport): SkillsAs =>
  report.runs.some((r) => r.id === REDESIGN_CHECK && !r.ok) ? "whole" : "paths";

/** The brief's part on the card's skills and its redesign, or nothing. Pure. */
export function skillsBrief(
  role: Role,
  { skills, redesign }: CardHelp,
  as: SkillsAs,
): string {
  const parts: string[] = [];
  const inFull = skills.filter(
    (s) =>
      s.text.length <= SKILL_MAX_CHARS &&
      (as === "whole" || (as === "safety" && (redesign || s.safety))),
  );
  const rest = skills.filter((s) => !inFull.includes(s));
  if (skills.length > 0) parts.push(role === "builder" ? BUILDER : REVIEWER);
  if (rest.length > 0)
    parts.push(
      `${
        as === "whole"
          ? "Read each of these in full before you start:"
          : as === "paths"
            ? "Read the ones that bear on this fix before you change anything:"
            : "Open one of these only when the diff leaves you in doubt:"
      }\n${named(rest)}`,
    );
  parts.push(...inFull.map(whole));
  if (redesign) parts.push(REDESIGN[role]);
  return parts.length > 0 ? `\n\n${parts.join("\n\n")}\n` : "";
}
