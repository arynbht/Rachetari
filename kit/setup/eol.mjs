// Line endings for the files /setup writes (refit WP 3.12): use the repo's own
// convention so git has no LF-to-CRLF warnings to print. Used by rachetari-json.mjs,
// ci-template.mjs, cd-template.mjs and install.mjs --apply.
//
// The convention, first match wins:
//   1. a `*` line in .gitattributes with eol=lf or eol=crlf
//   2. git's core.autocrlf: true means CRLF, input means LF
//   3. the first of package.json, README.md, .gitignore, CLAUDE.md that exists
//   4. LF
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** "lf" or "crlf" for the repo at `dir`. */
export function detectEol(dir) {
  const attr = /^\*\s.*\beol=(lf|crlf)\b/m.exec(read(join(dir, ".gitattributes")));
  if (attr) return attr[1];
  try {
    const auto = execFileSync("git", ["config", "core.autocrlf"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (auto === "true") return "crlf";
    if (auto === "input") return "lf";
  } catch {
    // no git, or the key is not set: look at the files
  }
  for (const name of ["package.json", "README.md", ".gitignore", "CLAUDE.md"]) {
    if (existsSync(join(dir, name))) return read(join(dir, name)).includes("\r\n") ? "crlf" : "lf";
  }
  return "lf";
}

/** The text with every line ending set to `eol`. */
export const withEol = (text, eol) => {
  const lf = text.replace(/\r\n/g, "\n");
  return eol === "crlf" ? lf.replace(/\n/g, "\r\n") : lf;
};
