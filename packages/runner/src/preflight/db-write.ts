/**
 * Until runs are sandboxed, a shared-database write is done only by the runner,
 * from its own environment, and listed in the run report (refit plan 4.1).
 * Agents never hold database credentials; this is the report's record of one write.
 */
export interface DbWriteLog {
  /** ISO time of the write. */
  at: string;
  /** Card the write belongs to. */
  cardId: string;
  /** Which database, by name only, never a connection string. */
  database: string;
  /** What was done, in a sentence (for example "applied migration 0042"). */
  summary: string;
  /** Always the runner: an agent's write is a violation, not a log line. */
  by: "runner";
}
