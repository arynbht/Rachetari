import { randomBytes } from "node:crypto";

import { isOk, pieces } from "../answers.js";
import type { Answer, Send } from "../client.js";
import { fillIn, type RecordAddress } from "../config.js";
import type { Context } from "../context.js";
import { CantTry } from "../outcome.js";
import { requestOf, type Session } from "../session.js";

const ownChanges = new WeakMap<RecordAddress, Promise<void>>();

/**
 * Someone else's change being refused means nothing when the owner's is refused too, for a
 * wrong field say. Tried once per record; throws when it doesn't work.
 */
export function ownChangeWorks(
  ctx: Context,
  record: RecordAddress,
  owner: Session,
): Promise<void> {
  const known = ownChanges.get(record) ?? checkOwnChange(ctx, record, owner);
  ownChanges.set(record, known);
  return known;
}

async function checkOwnChange(
  ctx: Context,
  record: RecordAddress,
  owner: Session,
): Promise<void> {
  const { done, answer } = await tryChange(ctx, record, owner, (change) => ({
    ...change,
    as: owner,
  }));
  if (!done)
    throw new CantTry(
      `${owner.label}'s own change at ${record.read} did not work (${answer.status}), so someone else's proves nothing. Check the "change".`,
    );
}

/**
 * Sends a record's own change and reads the record back as its owner: the answer to a
 * change can say anything, the record can't. `alter` makes it someone else's request.
 */
export async function tryChange(
  ctx: Context,
  record: RecordAddress,
  owner: Session,
  alter: (change: Send) => Send,
): Promise<{ done: boolean; answer: Answer }> {
  if (!record.change) throw new CantTry(`${record.read} has no "change".`);
  const read = async () => {
    const answer = await ctx.client.open(ctx.at(record.read), owner);
    if (!isOk(answer))
      throw new CantTry(
        `${owner.label} could not open ${record.read} (${answer.status}); check the address.`,
      );
    return answer.body;
  };
  const before = await read();
  const unique = `stranger-${randomBytes(4).toString("hex")}`;
  const { json, form } = fillIn(record.change, ctx.env, unique);
  const added = [...pieces(JSON.stringify(json ?? form ?? {}))].filter(
    (word) => !before.includes(word),
  );
  if (added.length === 0)
    throw new CantTry(
      `the change to ${record.read} would look the same as before. Put "$UNIQUE" in one of its values.`,
    );
  const change = requestOf(record.change, ctx.base, ctx.env, unique);
  const answer = await ctx.client.send({ ...alter(change), changes: true });
  const after = await read();
  return { done: added.some((word) => after.includes(word)), answer };
}
