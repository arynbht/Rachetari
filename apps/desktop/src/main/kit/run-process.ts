// Whether a run is really going: run.json says "running" until the runner says
// otherwise, and a crash or a closed terminal never does. So the shell looks for
// the runner's own process. Electron-free.
import {
  createProcessRunner,
  createProcessTable,
  type ProcessTable,
} from "@arynbht/rachetari-runner";

/**
 * A command line that is a run: node, then the command or its script, then `run` or
 * `fast` with `--go`. It has to start that way, since an editor or an agent may have
 * the same words further along its own command line.
 */
const RUN_COMMAND = new RegExp(
  [
    /^(?:"[^"]*[\\/]node(?:\.exe)?"|(?:\S*[\\/])?node(?:\.exe)?)\s+/,
    /"?(?:(?! -)[^"])*?(?:\brachetari(?:\.js)?|[\\/]dist[\\/]bin\.js)"?/,
    /\s+(?:run|fast)\s(?:.*\s)?--go\b/,
  ]
    .map((part) => part.source)
    .join(""),
);

export const isRunCommand = (cmd: string): boolean => RUN_COMMAND.test(cmd);

/** A run that said something this recently is going: nothing to look up. */
const HEARD_MS = 60_000;
/** How long one look at the machine's processes counts, since each takes a while. */
const LOOK_MS = 60_000;

const sameCase = (s: string) =>
  process.platform === "win32" ? s.toLowerCase() : s;

/** The command names this folder as an argument, not one whose name starts with it. */
const names = (cmd: string, repo: string) =>
  [" ", '" '].some((end) => `${sameCase(cmd)} `.includes(sameCase(repo) + end));

export class RunProcesses {
  private seen: { at: number; going: boolean } | null = null;
  /** Repos whose run this shell stopped, and when. */
  private readonly stopped = new Map<string, number>();

  constructor(
    private readonly table: Pick<
      ProcessTable,
      "processes" | "killTree"
    > = createProcessTable(createProcessRunner()),
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Whether the run last heard at `heardAt` still has a process. One found on the
   * machine may be another repo's, and a look that finds nothing at all has failed:
   * both say yes, so a run is only called gone when it is.
   */
  async alive(repo: string, heardAt: string | null): Promise<boolean> {
    const heard = heardAt === null ? 0 : Date.parse(heardAt);
    const stopped = this.stopped.get(repo);
    if (stopped !== undefined) {
      if (heard <= stopped) return false;
      this.stopped.delete(repo);
    }
    const now = this.now();
    if (now - heard < HEARD_MS) return true;
    if (!this.seen || now - this.seen.at >= LOOK_MS)
      this.seen = { at: now, going: await this.look() };
    return this.seen.going;
  }

  private async look(): Promise<boolean> {
    const all = await this.table.processes();
    return all.length === 0 || all.some((p) => isRunCommand(p.cmd));
  }

  /** Whether a start in this repo would get in a run's way. Looks now. */
  async going(repo: string): Promise<boolean> {
    return !this.stopped.has(repo) && (await this.look());
  }

  /** A run was started here: what was known about the processes is out of date. */
  started(repo: string): void {
    this.stopped.delete(repo);
    this.seen = { at: this.now(), going: true };
  }

  /** Stops the run whose command names this repo; false when there is none. */
  async stop(repo: string): Promise<boolean> {
    const ours = (await this.table.processes()).filter(
      (p) => isRunCommand(p.cmd) && names(p.cmd, repo),
    );
    if (ours.length === 0) return false;
    for (const p of ours) await this.table.killTree(p.pid);
    this.stopped.set(repo, this.now());
    this.seen = null;
    return true;
  }
}
