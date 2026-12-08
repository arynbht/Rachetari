import { readFileSync } from "node:fs";

import {
  type CheckResult,
  checkCard,
  type Issue,
  parseCard,
  validateCard,
} from "@arynbht/rachetari-card";

export interface CheckCardFlags {
  json?: boolean;
}

export interface CheckCardIo {
  readStdin(): string;
  out(text: string): void;
  err(text: string): void;
}

const realIo: CheckCardIo = {
  readStdin: () => readFileSync(0, "utf8"),
  out: (t) => process.stdout.write(t),
  err: (t) => process.stderr.write(t),
};

const where = (i: Issue): string => (i.line ? `line ${i.line}: ` : "");

/** The readable report: one line per error and warning, then a verdict. */
export function renderCheck(label: string, r: CheckResult): string {
  const lines = [
    ...r.errors.map((e) => `error   ${where(e)}${e.message} [${e.code}]`),
    ...r.warnings.map((w) => `warning ${where(w)}${w.message} [${w.code}]`),
  ];
  const verdict = r.ok
    ? `${label}: valid${r.approved ? ", approved (Status: ready)" : ", not approved"}`
    : `${label}: ${r.errors.length} error(s)`;
  return `${[...lines, verdict].join("\n")}\n`;
}

/**
 * `rachetari check-card <path|->`: the card package's `checkCard` on a file, or on stdin
 * for `-`. Exit 0 when there are no errors (warnings don't fail a card), 1 otherwise.
 */
export function runCheckCard(
  target: string,
  flags: CheckCardFlags,
  io: CheckCardIo = realIo,
): number {
  let result: CheckResult;
  let label = target;
  if (target === "-") {
    label = "stdin";
    // stdin is always text, never a path, whatever it contains.
    result = validateCard(parseCard(io.readStdin()));
  } else {
    // A path: checkCard reads it, and a missing file is one error. A path holding a
    // newline would be read as text by checkCard, so it is refused here.
    if (target.includes("\n")) {
      io.err("rachetari check-card: pass a file path or -, not card text.\n");
      return 1;
    }
    result = checkCard(target);
  }
  if (flags.json) {
    const { card, ...rest } = result;
    io.out(
      `${JSON.stringify({ target: label, ...rest, id: card.id, status: card.status, risk: card.risk }, null, 2)}\n`,
    );
  } else {
    io.out(renderCheck(label, result));
  }
  return result.ok ? 0 : 1;
}
