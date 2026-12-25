// The pictures the runner saved of a card (rachetari.json `commands.screenshots`):
// .rachetari/shots/<card>/*.png, on this machine only. `taken.json` beside them says
// when the last ones were taken; a picture older than that is left from before.
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import type { Shot } from "../../shared/ipc";

const MOST = 6;
const MAX_BYTES = 4 * 1024 * 1024;
/** File times can be coarser than the clock taken.json is written from. */
const SLACK_MS = 2000;

const Taken = z.object({ at: z.number() });

/** "2-new_screen.png" as a person would say it: "New screen". */
function nameOf(file: string): string {
  const said = file
    .replace(/\.png$/i, "")
    .replace(/^\d+[-_. ]+/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return said ? said.charAt(0).toUpperCase() + said.slice(1) : file;
}

async function takenAt(dir: string): Promise<number> {
  try {
    const text = await readFile(join(dir, "taken.json"), "utf8");
    return Taken.parse(JSON.parse(text)).at;
  } catch {
    return 0;
  }
}

export async function readShots(repo: string, cardId: string): Promise<Shot[]> {
  const dir = join(repo, ".rachetari", "shots", cardId);
  const files = await readdir(dir).catch(() => []);
  const since = (await takenAt(dir)) - SLACK_MS;
  const shots: Shot[] = [];
  for (const file of files.filter((f) => /\.png$/i.test(f)).sort()) {
    if (shots.length === MOST) break;
    const path = join(dir, file);
    // lstat: a link could point the shell at a file outside the folder.
    const info = await lstat(path).catch(() => null);
    if (!info?.isFile() || info.size > MAX_BYTES || info.mtimeMs < since)
      continue;
    const bytes = await readFile(path).catch(() => null);
    if (bytes)
      shots.push({
        name: nameOf(file),
        src: `data:image/png;base64,${bytes.toString("base64")}`,
      });
  }
  return shots;
}
