import { isCatchAll, isOk } from "../answers.js";
import type { Context } from "../context.js";
import { attempt, brokeIn, held, notTried, type Outcome } from "../outcome.js";
import type { Check } from "./check.js";

const SQL =
  /CREATE TABLE|INSERT INTO|PostgreSQL database dump|^SQLite format 3/m;
const ARCHIVE = /^PK/;
const ENV_FILE = /^(?!\s*<)[A-Z][A-Z0-9_]*\s*=\s*\S/m;
const LOG = /\b(ERROR|WARN|INFO|npm ERR!|Exception)\b/;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;

/** A file, and what its real content looks like: a 200 alone proves nothing. */
const FILES: ReadonlyArray<[path: string, looksLike: RegExp]> = [
  ["/.env", ENV_FILE],
  ["/.env.local", ENV_FILE],
  ["/.env.production", ENV_FILE],
  ["/.env.backup", ENV_FILE],
  ["/.git/config", /^\[core\]/m],
  ["/.git/HEAD", /^ref: refs\//],
  ["/.npmrc", /_authToken|registry\s*=/],
  ["/.aws/credentials", /aws_access_key_id/i],
  ["/id_rsa", PRIVATE_KEY],
  ["/.DS_Store", /Bud1/],
  ["/docker-compose.yml", /^services:/m],
  ["/backup.sql", SQL],
  ["/dump.sql", SQL],
  ["/database.sqlite", SQL],
  ["/db.sqlite3", SQL],
  ["/backup.zip", ARCHIVE],
  ["/npm-debug.log", LOG],
  ["/error.log", LOG],
];

const isPage = (body: string): boolean => /^\s*<(!doctype|html)/i.test(body);

async function run(ctx: Context): Promise<Outcome[]> {
  return attempt(async () => {
    const open: Outcome[] = [];
    for (const [path, looksLike] of FILES) {
      const answer = await ctx.client.open(ctx.at(path));
      const real =
        isOk(answer) &&
        !isPage(answer.body) &&
        !isCatchAll(answer, ctx.nonsense) &&
        looksLike.test(answer.body);
      if (real)
        open.push(brokeIn(`Anyone can download ${path}.`, answer.repeat));
    }
    if (open.length > 0) return open;
    if (ctx.nonsense.every((n) => n.status >= 500))
      return notTried("the site answers every unknown address with an error.");
    return held(
      `None of ${FILES.length} files that should stay private (/.env, /.git, backups, logs) could be downloaded.`,
    );
  });
}

export const openFiles: Check = {
  id: "sec.exposed.files",
  title: "Private files left open",
  run,
};
