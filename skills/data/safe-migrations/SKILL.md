---
name: safe-migrations
description: Change a database schema, or move stored data, without losing any or breaking the running app. Use on a card that adds a migration, renames or drops a column, backfills, or adds a retention or deletion job.
---

# Safe migrations

Code can be rolled back in a minute. Deleted data can't. While a release goes out, the old
code and the new code both run against the same database, so each step has to work with both.

A migration the card names is approved with it. One it doesn't name is a stop: write the
question under "Questions for me". Never run a migration against a shared or live
database from a card; the owner does that.

## 1. Say what it does to rows that exist

Before writing SQL, write in the card:

- Which tables and columns change, and roughly how many rows they hold (or "unknown").
- What an existing row looks like afterwards. "Null" is an answer; "nothing" usually isn't.
- What the code that is live now does with the new schema.
- How it is undone, and what the undo can't bring back.

## 2. Grow, move, then shrink

| Change | Safe way |
| --- | --- |
| Add a column | Nullable or with a default. Make it required later, once every row has a value |
| Rename a column | Add the new one, write both, copy the old rows, read the new one, drop the old one in a later card |
| Change a type | The same as a rename |
| Drop a column or table | First ship code that no longer reads or writes it. Drop it in a later card |
| Add a unique rule | Look for duplicates first; decide what happens to them |
| Add an index to a big table | Without locking it where the database can (`CREATE INDEX CONCURRENTLY` in Postgres, outside a transaction) |

Never put "add the new column" and "drop the old one" in the same release. If the card
asks for both, do the first part and say so.

## 3. Write it

- Use the repo's own migration tool and naming. One new file; never edit a migration that
  has already been applied, because other databases won't run it again.
- Give it a way back. Where there is none (a drop, a merge of rows), say that in the file
  and in your report.
- Copy rows in batches with a stable order. Make the job safe to run twice: a second run
  changes nothing.
- Let the database hold the rule (`NOT NULL`, `UNIQUE`, `CHECK`, a foreign key), not only
  the code. Two requests at once get past a check in code.
- Name the columns in every `INSERT` and `UPDATE`. An `UPDATE` or `DELETE` with no `WHERE`
  needs a reason next to it.

## 4. Personal data

- Mark new columns that hold personal data where the repo keeps that list. If it has none,
  name them in your report.
- A new table with personal data needs an owner column, access rules (row-level where the
  database has them), a time after which it is deleted, and a place in the account export
  and the account deletion.
- Deleting means deleting: look for copies in files, search indexes, caches, logs and
  other services. Backups age out; say after how long.
- Test data is made up. Never copy live rows into a fixture or a seed.

## 5. Queries that go with it

- A new filter or sort on a large table needs an index that matches it.
- Lists have a limit. Loading related rows one at a time inside a loop is one query per
  row; load them together.
- Two writes that must both happen go in one transaction.

## Prove it

Use a throwaway database: the test one, SQLite in memory, or the container the repo's tests
start. Paste the results under "Evidence".

- **Up:** the migrations apply to an empty database, and to one with the old schema and a
  few old rows in it.
- **Rows kept:** a test puts rows in the old shape, migrates, and checks the count and the
  values, including a null, an empty string and the longest value.
- **Down:** the way back runs and the old rows are still readable; or the report says what
  can't come back.
- **Twice:** running the copy or cleanup job again changes nothing.
- **Old code:** the tests that existed before the change pass on the new schema.
- **Deletion:** after the account or retention job runs, a search of every table for that
  person's id finds nothing that should be gone.

No database to run against? Mark these `UNTESTED`. Don't call a migration tested because
the types compile.
